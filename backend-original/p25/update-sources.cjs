'use strict'
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {scope}=require('../market-check/wto20-20261219/coverage.json')
const selected=require('../market-check/selected.json')
const endpoint='https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Ports_Data/FeatureServer/0/query'
const gprSource='https://www.matteoiacoviello.com/gpr_files/data_gpr_export.dta'
const cacheDir=path.join(__dirname,'daily','sources')
const markets=scope.targets.split(' ')
const ports=Object.fromEntries(markets.map(iso=>[iso,selected.find(r=>r.ISO3===iso).portid]))
const completeMonth=(now,count=1)=>new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-count,1)).toISOString().slice(0,7)
const word=y=>String(y).padStart(2,'0')
function certifyPorts(input,mapping,max){
 const rows=new Map()
 for(const r of input){
  assert.equal(mapping[r.ISO3],r.portid,'Unexpected country or port')
  assert(Number.isInteger(r.year)&&Number.isInteger(r.month)&&r.month>=1&&r.month<=12,'Invalid month')
  const month=r.year+'-'+word(r.month)
  const key=r.ISO3+'/'+month
  assert(!rows.has(key),'Duplicate port month')
  rows.set(key,r)
 }
 const completeMonths=[], inspected=[]
 for(const month of [...new Set([...rows.keys()].map(k=>k.split('/')[1]))].filter(m=>m<=max).sort()){
  const [y,m]=month.split('-').map(Number), days=new Date(Date.UTC(y,m,0)).getUTCDate()
  const missing=Object.keys(mapping).filter(iso=>{
   const r=rows.get(iso+'/'+month)
   return !r||r.days!==days||r.callN!==days||r.tonN!==days||!Number.isFinite(r.calls)||r.calls<0||!Number.isFinite(r.tons)||r.tons<0
  })
  inspected.push({month,missing})
  if(!missing.length)completeMonths.push(month)
 }
 return {portMapping:mapping,completeMonths,latestComplete:completeMonths.at(-1)||null,inspected,rows:[...rows.values()].filter(r=>completeMonths.includes(r.year+'-'+word(r.month)))}
}
function certifyGpr(raw,countryList,max){
 function section(name){
  const tag='<'+name+'>', loc=raw.indexOf(tag)
  assert(loc>=0,'Missing Stata section '+name)
  const start=loc+tag.length,end=raw.indexOf('</'+name+'>',start)
  assert(end>=start,'Invalid Stata section '+name)
  return raw.subarray(start,end)
 }
 assert.match(raw.subarray(0,100).toString('ascii'),/<release>118<\/release><byteorder>LSF<\/byteorder>/)
 const types=section('variable_types'), names=section('varnames'), data=section('data'), count=types.length/2
 assert(Number.isInteger(count)&&count>1&&types.every((b,i)=>b===(i%2?255:247)))
 assert.equal(names.length,count*129)
 assert.equal(data.length%(count*4),0)
 const column=Array.from({length:count},(_,i)=>names.subarray(i*129,(i+1)*129).toString('utf8').split('\0')[0])
 assert.equal(column[0],'month')
 const codes=countryList.map(iso=>{
  const key='GPRC_'+iso
  assert(column.indexOf(key)>0,'Missing '+key)
  return [iso,column.indexOf(key)]
 })
 const completeMonths=[], monthlyRows=[]
 let previous=null
 for(let offset=0;offset<data.length;offset+=count*4){
  const serial=data.readFloatLE(offset)
  assert(Number.isInteger(serial)&&(previous===null||serial===previous+1),'Invalid GPR month index')
  previous=serial
  const month=new Date(Date.UTC(1960,serial,1)).toISOString().slice(0,7)
  if(month>max)continue
  const values=Object.fromEntries(codes.map(([iso,col])=>[iso,data.readFloatLE(offset+4*col)]))
  if(Object.values(values).every(value=>value>=0&&value<=100)){completeMonths.push(month);monthlyRows.push({month,values})}
 }
 return {countries:countryList,completeMonths,latestComplete:completeMonths.at(-1)||null,monthlyRows:monthlyRows.slice(-36)}
}
async function download(url){
 for(let n=1;;n++){
  try{
   const res=await fetch(url,{signal:AbortSignal.timeout(25000)})
   if(!res.ok)throw Error('HTTP '+res.status)
   return Buffer.from(await res.arrayBuffer())
  }catch(e){
   if(n===3)throw e
   await new Promise(r=>setTimeout(r,500*n))
  }
 }
}
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const fingerprint=bytes=>createHash('sha256').update(bytes).digest('hex')
function save(file,payload){
 const temp=file+'.'+process.pid+'.tmp'
 fs.writeFileSync(temp,payload)
 fs.renameSync(temp,file)
}
async function check(kind,now,max){
 const file=path.join(cacheDir,kind+'.json'), checkedAt=now.toISOString()
 const previous=fs.existsSync(file)?read(file):null
 try{
  let url=gprSource
  if(kind==='portwatch'){
   const [y,m]=completeMonth(now,3).split('-'), where="portid IN ("+Object.values(ports).map(x=>"'"+x+"'").join(',')+") AND year >= "+y+" AND (year > "+y+" OR month >= "+Number(m)+")"
   const list=[['count','ObjectId','days'],['sum','portcalls_container','calls'],['sum','import_container','tons'],['count','portcalls_container','callN'],['count','import_container','tonN']]
   const outStatistics=list.map(([statisticType,onStatisticField,outStatisticFieldName])=>({statisticType,onStatisticField,outStatisticFieldName}))
   url=endpoint+'?'+new URLSearchParams({where,groupByFieldsForStatistics:'ISO3,portid,year,month',outStatistics:JSON.stringify(outStatistics),returnGeometry:false,f:'json'})
  }
  const bytes=await download(url)
  let result
  if(kind==='gpr')result=certifyGpr(bytes,markets,max)
  else{
   const value=JSON.parse(bytes)
   assert(!value.error&&!value.exceededTransferLimit&&Array.isArray(value.features),'PortWatch returned an invalid or truncated result')
   result=certifyPorts(value.features.map(x=>x.attributes),ports,max)
  }
  assert(result.latestComplete,'No common month completed in response')
  const sha256=fingerprint(bytes), rawFile=kind+'-'+sha256+'.'+(kind==='gpr'?'dta':'json')
  if(!fs.existsSync(path.join(cacheDir,rawFile)))save(path.join(cacheDir,rawFile),bytes)
  const inspected=kind==='gpr'?{...result,completeMonths:result.completeMonths.slice(-36)}:result
  const next={status:'ok',...inspected,checkedAt,lastSuccessAt:checkedAt,provider:url,sha256,rawFile}
  save(file,JSON.stringify(next,null,2))
  return next
 }catch(error){
  const next={...previous,status:'failed',checkedAt,error:error.message,lastSuccessAt:previous?.lastSuccessAt??null}
  save(file,JSON.stringify(next,null,2))
  return next
 }
}
async function run(now=new Date(),args=process.argv.slice(2)){
 fs.mkdirSync(cacheDir,{recursive:true})
 const max=completeMonth(now)
 const choices=[['portwatch',7],['gpr',28]]
 return Object.fromEntries(await Promise.all(choices.map(async ([kind,days])=>{
  const file=path.join(cacheDir,kind+'.json'), previous=fs.existsSync(file)?read(file):null
  const selected=args.includes('--'+kind)
  const due=previous?.status!=='ok'||(kind==='portwatch'?now-Date.parse(previous.checkedAt)>=days*86400000:previous.checkedAt.slice(0,7)!==now.toISOString().slice(0,7)||previous.latestComplete<max&&now.getUTCDate()>=5&&now-Date.parse(previous.checkedAt)>=86400000)
  if(args.includes('--all')||selected||args.includes('--due')&&due)return [kind,await check(kind,now,max)]
  return [kind,previous]
 })))
}
if(require.main===module)run().then(r=>{
 console.log(JSON.stringify(r))
 if(Object.values(r).some(x=>x?.status==='failed'))process.exitCode=1
}).catch(e=>{console.error(e.message);process.exitCode=1})
module.exports={certifyPorts,certifyGpr,run}

