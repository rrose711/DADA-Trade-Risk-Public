'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const path=require('node:path')
const {createHash,randomUUID}=require('node:crypto')
const {certifyPorts,certifyGpr}=require('../p25/update-sources.cjs')
const {scope}=require('../market-check/wto20-20261219/coverage.json')
const portList=require('../market-check/selected.json')
const FIRST_MONTH=scope.from.slice(0,7)
const PORTWATCH='https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Ports_Data/FeatureServer/0/query'
const GPR='https://www.matteoiacoviello.com/gpr_files/data_gpr_export.dta'
const cadence={portwatch:{checkDays:7,providerFrequency:'Weekly publication of daily observations'},gpr:{checkDays:7,providerFrequency:'Monthly country series'}}
const countries=scope.targets.split(' ')
const mapping=Object.fromEntries(countries.map(iso=>[iso,portList.find(r=>r.ISO3===iso).portid]))
const DAY=86400000
function shift(month,amount){
 const [year,m]=month.split('-').map(Number)
 return new Date(Date.UTC(year,m-1+amount,1)).toISOString().slice(0,7)
}
const keyForPort=r=>r.ISO3+'/'+r.year+'-'+String(r.month).padStart(2,'0')
async function load(file){
 try{return JSON.parse(await fs.readFile(file,'utf8'))}
 catch(e){if(e.code==='ENOENT')return null;throw e}
}
async function save(file,obj){
 await fs.mkdir(path.dirname(file),{recursive:true})
 const tmp=file+'.'+randomUUID()+'.tmp'
 await fs.writeFile(tmp,JSON.stringify(obj,null,2)+'\n')
 await fs.rename(tmp,file)
}
async function archive(dir,kind,raw,extension,url){
 const sha256=createHash('sha256').update(raw).digest('hex')
 const file=path.join('raw',kind,sha256+'.'+extension)
 const dest=path.join(dir,file)
 await fs.mkdir(path.dirname(dest),{recursive:true})
 const temp=dest+'.'+randomUUID()+'.tmp'
 await fs.writeFile(temp,raw,{flag:'wx'})
 try{await fs.link(temp,dest)}
 catch(e){
  if(e.code!=='EEXIST')throw e
  assert.equal(createHash('sha256').update(await fs.readFile(dest)).digest('hex'),sha256,'Raw archive hash mismatch')
 }finally{await fs.unlink(temp)}
 return {sha256,file:file.split(path.sep).join('/'),bytes:raw.length,url}
}
function compareValues(previous={},next={}){
 const addedKeys=[],revisedKeys=[],removedKeys=[]
 let unchanged=0
 for(const key of Object.keys(next).sort()){
  if(!Object.hasOwn(previous,key))addedKeys.push(key)
  else if(JSON.stringify(previous[key])!==JSON.stringify(next[key]))revisedKeys.push(key)
  else unchanged++
 }
 for(const key of Object.keys(previous).sort())if(!Object.hasOwn(next,key))removedKeys.push(key)
 return {added:addedKeys.length,revised:revisedKeys.length,unchanged,removed:removedKeys.length,addedKeys,revisedKeys,removedKeys}
}
const stats=[['count','ObjectId','days'],['sum','portcalls_container','calls'],['sum','import_container','tons'],['count','portcalls_container','callN'],['count','import_container','tonN']]
 .map(([statisticType,onStatisticField,outStatisticFieldName])=>({statisticType,onStatisticField,outStatisticFieldName}))
function annualQuery(year){
 const where='year='+year+" AND portid IN ("+Object.values(mapping).map(id=>"'"+id+"'").join(',')+")"
 return PORTWATCH+'?'+new URLSearchParams({where,groupByFieldsForStatistics:'ISO3,portid,year,month',outStatistics:JSON.stringify(stats),returnGeometry:false,f:'json'})
}
async function download(url,fetcher,pause,requests){
 for(let attempt=1;attempt<=4;attempt++){
  let res
  try{
   res=await fetcher(url,{signal:AbortSignal.timeout(35000),redirect:'follow'})
   if(res.ok){
    const raw=Buffer.from(await res.arrayBuffer())
    requests.push({status:res.status,attempt,bytes:raw.length})
    return raw
   }
   requests.push({status:res.status,attempt,bytes:0})
   if(res.status!==408&&res.status!==429&&res.status<500)throw Object.assign(Error('HTTP '+res.status),{permanent:true})
   throw Error('HTTP '+res.status)
  }catch(e){
   // Preserve classifications, never echo arbitrary endpoint body or exception text.
   if(!res)requests.push({status:e.name==='TimeoutError'?'timeout':'network',attempt,bytes:0})
   if(e.permanent||attempt===4)throw Error(res?'HTTP '+res.status:e.name==='TimeoutError'?'Request timed out':'Network request failed')
   const retryAfter=res?.headers.get('retry-after')
   const ms=retryAfter!=null?(/^[0-9]+$/.test(retryAfter)?Number(retryAfter)*1000:Date.parse(retryAfter)-Date.now()):null
   await pause(Number.isFinite(ms)?Math.max(500,Math.min(ms,30000)):500*2**(attempt-1))
  }
 }
}
function valueRows(kind,payload){
 if(kind==='gpr')return Object.fromEntries((payload.monthlyRows||[]).flatMap(r=>Object.entries(r.values).map(([iso,v])=>[iso+'/'+r.month,v])))
 return Object.fromEntries((payload.rows||[]).map(r=>[keyForPort(r),[r.calls,r.tons,r.days,r.callN,r.tonN]]))
}
function wholeGpr(raw,max){
 const ranges=[]
 for(let end=max;end>=FIRST_MONTH;end=shift(end,-36))ranges.push(certifyGpr(raw,countries,end))
 const dates=new Map(ranges.flatMap(r=>r.monthlyRows).filter(r=>r.month>=FIRST_MONTH).map(r=>[r.month,r]))
 const monthlyRows=[...dates.values()].sort((a,b)=>a.month.localeCompare(b.month))
 const completeMonths=monthlyRows.map(r=>r.month)
 const inspected=[]
 for(let month=FIRST_MONTH;month<=max;month=shift(month,1))inspected.push({month,complete:dates.has(month)})
 return {countries,completeMonths,latestComplete:completeMonths.at(-1)||null,monthlyRows,inspected}
}
function wholePorts(rows,max){
 const checked=certifyPorts(rows,mapping,max)
 const inspections=new Map(checked.inspected.map(x=>[x.month,x]))
 const inspected=[]
 for(let month=FIRST_MONTH;month<=max;month=shift(month,1))inspected.push(inspections.get(month)||{month,missing:countries})
 return {...checked,inspected}
}
function empty(kind){
 return {status:'unavailable',checkedAt:null,lastSuccessAt:null,latestComplete:null,completeMonths:[],coverage:null,
  provider:kind==='portwatch'?PORTWATCH:GPR,...cadence[kind]}
}
async function check(kind,{dir,now,max,selected,force,mode,fetcher,pause}){
 const file=path.join(dir,kind+'.json'),goodFile=path.join(dir,kind+'-last-good.json')
 let previous
 try{previous=await load(file)||await load(goodFile)||empty(kind)}
 catch{
  let backup
  try{backup=await load(goodFile)}catch{}
  previous={...(backup||empty(kind)),status:'failed',error:'Unreadable source state'}
 }
 if(mode==='offline'||!selected.includes(kind))return {...previous,runStatus:mode==='offline'?'offline':'not-selected',requests:[]}
 const checkedAt=now.toISOString()
 if(!force&&previous.status==='ok'&&now.getTime()-Date.parse(previous.checkedAt)<cadence[kind].checkDays*DAY){
  return {...previous,runStatus:'not-due',requests:[]}
 }
 const requests=[],rawRefs=[]
 try{
  let result
  if(kind==='gpr'){
   const raw=await download(GPR,fetcher,pause,requests)
   rawRefs.push(await archive(dir,kind,raw,'dta',GPR))
   result=wholeGpr(raw,max)
  }else{
   const rows=[]
   for(let year=Number(FIRST_MONTH.slice(0,4));year<=now.getUTCFullYear();year++){
    const url=annualQuery(year)
    const raw=await download(url,fetcher,pause,requests)
    rawRefs.push(await archive(dir,kind,raw,'json',url))
    const body=JSON.parse(raw.toString('utf8'))
    assert(!body.error&&!body.exceededTransferLimit&&Array.isArray(body.features),'PortWatch malformed or truncated result')
    for(const f of body.features){
     assert(f.attributes?.year===year,'PortWatch returned a different calendar year')
     rows.push(f.attributes)
    }
   }
   result=wholePorts(rows,max)
  }
  assert(result.latestComplete,'No complete all-market month')
  for(const row of result.inspected.filter(r=>r.month<=result.latestComplete)){
   assert(kind==='gpr'?row.complete:!row.missing.length,'Historical coverage gap '+row.month)
  }
  if(previous.latestComplete)assert(result.latestComplete>=previous.latestComplete,'Source observation watermark regressed')
  const changes=compareValues(valueRows(kind,previous),valueRows(kind,result))
  const state={...empty(kind),...result,status:'ok',runStatus:changes.added||changes.revised?'changed':'unchanged',
   checkedAt,lastSuccessAt:checkedAt,coverage:{first:result.completeMonths[0],through:result.latestComplete,markets:countries.length},
   pendingMonths:result.inspected.filter(r=>r.month>result.latestComplete).map(r=>r.month),rawRefs,requests,changes}
  await save(goodFile,state)
  await save(file,state)
  return state
 }catch(e){
  const error=e instanceof SyntaxError?'Upstream JSON could not be decoded':String(e.message).replace(/[\r\n]/g,' ').slice(0,240)
  const state={...previous,status:'failed',runStatus:'failed',checkedAt,error,
   lastSuccessAt:previous.lastSuccessAt,requests,attemptRawRefs:rawRefs}
  try{await save(file,state)}catch{state.persistenceFailed=true}
  return state
 }
}
async function checkSources({dir,now=new Date(),mode='live',selected=['portwatch','gpr'],force=false,fetcher=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms))}){
 const point=new Date(now)
 assert(dir&&Number.isFinite(point.getTime())&&['offline','live'].includes(mode)&&selected.every(k=>Object.hasOwn(cadence,k)))
 const max=shift(point.toISOString().slice(0,7),-1)
 return Object.fromEntries(await Promise.all(Object.keys(cadence).map(async kind=>
  [kind,await check(kind,{dir,now:point,max,selected,force,mode,fetcher,pause})])))
}
module.exports={checkSources,compareValues}
