'use strict'
const {read,diff,pick}=require('./queue.cjs')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const write=(file,obj)=>{
 const temp=file+'.'+process.pid+'.tmp'
 fs.writeFileSync(temp,JSON.stringify(obj,null,2))
 fs.renameSync(temp,file)
}
const readJson=file=>JSON.parse(fs.readFileSync(file,'utf8'))
function plan(index){
 const protectedVersions=new Set(),months=new Set()
 for(const x of index){
  if(!/^refresh-\d{17}$/.test(x.version)){protectedVersions.add(x.version);continue}
  const month=x.version.slice(8,14)
  if(!months.has(month)){months.add(month);protectedVersions.add(x.version)}
 }
 for(const x of index.filter(x=>/^refresh-\d{17}$/.test(x.version)).slice(0,7))protectedVersions.add(x.version)
 return {keep:[...protectedVersions],reviewBeforeRemoval:index.map(x=>x.version).filter(v=>!protectedVersions.has(v)),rawDeletion:false}
}
function cacheProgress(items,cache,pilot){
 const byKey=new Map((cache?.records||[]).filter(r=>Array.isArray(r.assessments)&&r.assessments.length).map(r=>[r.key,r]))
 const pilotKeys=new Set(pilot.map(x=>x.key))
 const pending=items.filter(x=>{
  const row=byKey.get(x.key)
  return !row||x.input.matches?.some(m=>!row.assessments.some(a=>a.hs===m.hs))
 }).map(x=>x.key)
 return {pending,parsed:items.length-pending.length,legacyPilot:items.filter(x=>pilotKeys.has(x.key)).length}
}
function choose(index,reader=read){
 for(const x of index){
  try{return reader(x.version)}catch(e){console.warn('Snapshot unavailable',x.version)}
 }
 throw Error('No validated WTO snapshot')
}
function modelMonths(db,sources){
 const months=new Map()
 for(const row of db.monthly||[]){
  if(!months.has(row.month))months.set(row.month,[])
  months.get(row.month).push(row)
 }
 const actualSeriesThrough=[...months.entries()].filter(([,rs])=>rs.length===20&&rs.every(r=>r.wtoCompleteMonth&&Number.isFinite(r.gprPct)&&Number.isFinite(r.containerCalls)&&Number.isFinite(r.containerImportTons))).map(([m])=>m).sort().at(-1)||null
 const wtoComplete=[...months.entries()].filter(([,rs])=>rs.length===20&&rs.every(r=>r.wtoCompleteMonth)).map(([m])=>m)
 const eligibleUpstreamMonth=sources.portwatch?.status==='ok'&&sources.gpr?.status==='ok'?
  wtoComplete.filter(m=>sources.portwatch.completeMonths.includes(m)&&sources.gpr.completeMonths.includes(m)).sort().at(-1)||null:null
 return {actualSeriesThrough,eligibleUpstreamMonth,hasUnbuiltMonth:!!eligibleUpstreamMonth&&(!actualSeriesThrough||eligibleUpstreamMonth>actualSeriesThrough)}
}
function main(){
 const index=readJson(path.join(__dirname,'../pipeline/snapshots/current.json'))
 const current=choose(index),items=pick(current)
 const position=index.findIndex(x=>x.version===current.version)
 let before
 if(current.version==='incremental-20261219-v2')before=read('baseline-20261219-v2')
 else if(position+1<index.length){
  try{before=choose(index.slice(position+1))}catch{}
 }
 const delta=diff(before?pick(before):[],items)
 const pilot=require('./sample.json')
 const cacheFile=path.join(__dirname,'output','semantic-cache.json')
 const progress=cacheProgress(items,fs.existsSync(cacheFile)?readJson(cacheFile):null,pilot)
 const root=path.join(__dirname,'daily')
 fs.mkdirSync(root,{recursive:true})
 const sources=Object.fromEntries(['portwatch','gpr'].map(kind=>{
  const file=path.join(root,'sources',kind+'.json')
  return [kind,fs.existsSync(file)?readJson(file):null]
 }))
 const failedSource=Object.values(sources).some(x=>x?.status==='failed')
 const wtoFallback=process.argv.includes('--update-failed')||index[0].version!==current.version
 const health={status:wtoFallback?'fallback':failedSource?'degraded':'ok',
  checkedAt:new Date().toISOString(),mode:process.argv.includes('--offline')?'offline-replay':'update-run',
  version:current.version,through:current.sourceWindow[1],lastSuccessAt:current.manifest?.map(x=>x.utc).filter(Boolean).sort().at(-1)||null,
  previous:before?.version??null,newOrChanged:delta.map(x=>x.key),unprocessed:progress.pending,
  parsed:progress.parsed,legacyPilot:progress.legacyPilot,sources,monthly:modelMonths(current,sources),retentionPlan:plan(index)}
 write(path.join(root,current.version+'.json'),health)
 write(path.join(root,'health.json'),health)
 console.log(JSON.stringify({status:health.status,version:health.version,newOrChanged:delta.length,unprocessed:progress.pending.length,...health.monthly}))
}
if(require.main===module)main()
module.exports={plan,cacheProgress,choose,modelMonths}


