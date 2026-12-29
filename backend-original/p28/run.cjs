'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {checkSources}=require('./sources.cjs')
const {atomic,discardInterruptedWrites,lock,lockPublication,publish,load,readManifest,payloadHash,scanPublic}=require('./store.cjs')
const {diff,overlay,candidates,windowFor}=require('./engine.cjs')
const S=require('./stage.cjs')
const {pick}=require('../p25/queue.cjs')
const {prepareReviews}=require('./review.cjs')
const DAY=86400000
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const maybe=(f,otherwise=null)=>fs.existsSync(f)?read(f):otherwise
const legacy=kind=>maybe(path.join(S.root,'p25','daily','sources',kind+'.json'))
const all=['wto','portwatch','gpr']
function lastScheduledRun(runtime){
 const dir=path.join(runtime,'runs')
 if(!fs.existsSync(dir))return null
 for(const name of fs.readdirSync(dir).filter(x=>/^\d+-\d+\.json$/.test(x)).sort().reverse()){
  try{
   const run=read(path.join(dir,name))
   if(run.trigger==='scheduled'&&run.mode==='live'&&Number.isFinite(Date.parse(run.startedAt)))return run.startedAt
  }catch{}
 }
 return null
}
function safeUrl(value){
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!/[?&](?:key|token|sig|secret|authorization|password)=/i.test(u.search)?u.toString():null}catch{return null}
}
const latestMonth=coverage=>coverage.marketMonths.map(r=>r.month).sort().at(-1)
const within=(value,days,now)=>{
 const t=Date.parse(value)
 return Number.isFinite(t)&&t<=+now&&+now-t<=days*DAY
}
function upstreamPayload(kind,s,now){
 const days=kind==='wto'?2:kind==='portwatch'?14:45
 return {state:s?.status??'unavailable',check:s?.runStatus??null,checkedAt:s?.checkedAt??null,
  lastSuccessAt:s?.lastSuccessAt??null,latestCovered:s?.latestComplete??s?.through??null,
  stale:s?.status!=='ok'||!within(s?.lastSuccessAt,days,now),
  failureCode:s?.status==='failed'?s.failureCode??'COLLECTION_FAILED':null,inspection:kind==='wto'?'daily':'weekly',
  providerRelease:{wto:'daily publication metadata',portwatch:'daily observations, weekly releases',gpr:'monthly national workbook'}[kind],
  source:{wto:'https://data.wto.org/dataset/ext_eping',portwatch:'https://portwatch.imf.org/pages/data-and-methodology',
    gpr:'https://www.matteoiacoviello.com/gpr.htm'}[kind]}
}
function validate(lane,p){
 scanPublic(p)
 if(lane==='monthly'){
  assert.equal(p.latest.length,20)
  assert.equal(new Set(p.latest.map(x=>x.iso)).size,20)
  assert(p.latest.every(x=>x.month===p.commonMonth&&Number.isFinite(x.components.L)&&Number.isFinite(x.components.G)&&Number.isFinite(x.environment)),'Monthly candidate does not qualify')
  assert(p.history.every(x=>x.month<=p.commonMonth))
  const groups=new Map()
  for(const row of p.history){
   const codes=groups.get(row.month)||new Set()
   assert(!codes.has(row.iso),'Duplicate monthly observation')
   codes.add(row.iso);groups.set(row.month,codes)
  }
  assert([...groups.values()].every(x=>x.size===20),'Incomplete market grid')
 }else{
  assert.equal(p.marketLatest.length,80)
  assert.equal(new Set(p.marketLatest.map(x=>x.iso+'/'+x.hs)).size,80)
  const unresolved=new Set(p.pendingReview.map(x=>x.eventId))
  for(const cell of p.marketLatest)if(cell.eventIds.some(x=>unresolved.has(x)))assert(cell.monitoringScore===null,'Pending analysis cannot publish a score')
  assert.equal(new Set(p.regulatoryEvents.map(x=>x.eventId)).size,p.regulatoryEvents.length)
 }
}
function regulatoryBundle(db,derived,pending,reviewOrigins,environmentVersion){
 const rows=new Map()
 const docs=new Map(db.documents.map(x=>[x.id,x]))
 const allPending=new Set(pending.map(x=>x.id))
 for(const record of pick(db)){
  const d=docs.get(record.input.id)
  const links=db.marketMap[d.subject]
  if(!rows.has(d.eventId))rows.set(d.eventId,{eventId:d.eventId,markets:new Set(),versions:[]})
  const e=rows.get(d.eventId)
  for(const iso of links)e.markets.add(iso)
  const semantic=derived.cache.records.find(x=>x.id===d.id)
  const evidence=!allPending.has(d.id)?(semantic?.assessments||[]).map(x=>({hs:x.hs,tier:x.tier??null,direction:x.direction??null,
    status:x.stage??null,applicability:x.applicability??null,obligation:x.obligation??null,excerpt:x.excerptVerified?x.excerpt??null:null,
    scope:x.scopeKey??null,source:safeUrl(x.evidenceSource)})):[]
  e.versions.push({id:d.id,symbol:d.symbol,date:d.date,type:d.type,subject:d.subject,source:safeUrl(d.link),
    phase:allPending.has(d.id)?'pending-analysis':'archived-analysis',...(reviewOrigins[d.id]?{review:reviewOrigins[d.id]}:{}),products:record.input.matches.map(x=>x.hs),evidence})
 }
 const pendingIds=new Set(pending.map(x=>x.eventId))
 const p27=derived.score.map(s=>{
  const eventIds=[...new Set([...s.candidateIds,...s.regulatory.eventIds])]
  const hold=eventIds.some(x=>pendingIds.has(x))
  return {iso:s.iso,hs:s.hs,usage:s.usage,strict:s.strict.strict,monitoringScore:hold?null:s.monitoring.score,
    regulatoryScore:hold?null:s.regulatory.score,reference:hold?null:s.monitoring.reference,coverage:hold?null:s.monitoring.coverage,
    known:hold?null:s.monitoring.known,dimensions:{...s.dimensions,T:hold?null:s.dimensions.T},zero:!hold&&s.regulatory.zero,
    reasons:[...s.regulatory.gaps,...(hold?['PENDING_ANALYSIS']:[])],pressure:{score:hold?null:s.pressure.score,basis:s.pressure.basis},
    eventIds,alert:{threshold:s.alert.threshold,dimensions:s.alert.dimensions.filter(x=>!hold||x!=='T')},major:s.regulatory.major,favorable:s.regulatory.favorable}
 })
 return {schema:'P28-regulatory-v1',through:db.sourceWindow[1],environmentAsOf:derived.contract.environmentMonth,environmentVersion,
  model:derived.contract.schema,regulatoryEvents:[...rows.values()].map(x=>({...x,markets:[...x.markets].sort()})),
  pendingReview:pending,marketLatest:p27}
}
function monthlyBundle(derived){
 return {schema:'P28-monthly-v1',model:derived.contract.schema,commonMonth:derived.publicMap.asOf.slice(0,7),
  latest:derived.publicMap.latest,history:derived.publicMap.history,alerts:derived.alerts.latestEffective}
}
function requestEvidence(dir){
 const rec=[]
 if(!dir||!fs.existsSync(dir))return rec
 for(const d of fs.readdirSync(dir,{withFileTypes:true})){
  if(!d.isDirectory())continue
  const p=path.join(dir,d.name)
  for(const f of fs.readdirSync(p)){
   if(!/^page-\d+\.json$/.test(f))continue
   try{
    const row=read(path.join(p,f))
    rec.push({member:d.name,url:row.url,utc:row.utc,status:200,page:row.data.currentPage,records:row.data.items.length,total:row.data.totalCount})
   }catch{rec.push({member:d.name,diagnostic:'UNREADABLE_CACHED_PAGE'})}
  }
 }
 const log=path.join(dir,'log.ndjson')
 if(fs.existsSync(log))for(const line of fs.readFileSync(log,'utf8').split(/\r?\n/).filter(Boolean)){
  try{rec.push({log:JSON.parse(line)})}catch{rec.push({diagnostic:'UNREADABLE_LOG_LINE'})}
 }
 return rec
}
function mirrorStatus(output,status,report){
 for(const [file,value] of Object.entries(status.views)){
  try{atomic(path.join(output,file+'.json'),value)}
  catch{(report.mirrorFailures??=[]).push(file)}
 }
}
function publicState(dir){
 try{return readManifest(dir)}catch{return null}
}
async function run(args=process.argv.slice(2),{now=new Date()}={}){
 const live=args.includes('--live'),offline=args.includes('--offline')||!live
 assert(!(live&&args.includes('--offline')))
 const readArg=k=>args.find(x=>x.startsWith('--'+k+'='))?.split('=').slice(1).join('=')
 const target=readArg('source')||'all'
 assert(['all',...all].includes(target))
 const requestedTrigger=readArg('trigger')||'manual'
 assert(['manual','scheduled','repair'].includes(requestedTrigger))
 const scheduleTask=readArg('schedule-task')??null
 assert(!scheduleTask||(requestedTrigger==='scheduled'&&/^DADA-P28-(?:Daily|Scheduled-Validation|Recovery-Validation)$/.test(scheduleTask)))
 const selected=target==='all'?all:[target]
 const runtime=path.resolve(readArg('state')||path.join(__dirname,'runtime')),output=path.resolve(readArg('output')||path.join(__dirname,'output'))
 fs.mkdirSync(runtime,{recursive:true})
 const id=now.toISOString().replace(/\D/g,'')+'-'+process.pid
 const report={runId:id,trigger:offline?'offline-replay':requestedTrigger,scheduleTask,startedAt:now.toISOString(),mode:offline?'offline':'live',selected,failed:[],requests:[]}
 let release,releasePublication,w,oldMonthly,oldReg,lastAutomaticCheckAt,priorStatus
 try{
  release=lock(runtime)
  releasePublication=lockPublication(output)
  report.reclaimedLock=release.reclaimed||releasePublication.reclaimed
  report.discardedInterruptedWrites=discardInterruptedWrites(output).length
  priorStatus=publicState(output)?.status
  let oldStatus=priorStatus?.views['update-status']
  if(!oldStatus)try{oldStatus=maybe(path.join(output,'update-status.json'))}catch{}
  lastAutomaticCheckAt=report.trigger==='scheduled'?report.startedAt:
   oldStatus?.lastAutomaticCheckAt??lastScheduledRun(runtime)
  function prior(lane){try{return load(output,lane)}catch{return null}}
  oldMonthly=prior('monthly');oldReg=prior('regulatory')
  const p=f=>path.join(runtime,f)
  const prepared=maybe(p('prepared-head.json'))
  if(prepared&&prepared.runId===priorStatus?.dataRunId)atomic(p('head.json'),prepared.head)
  const state=maybe(p('head.json'),{windows:S.seeds,through:S.seed.sourceWindow[1],wto:{status:'ok',through:S.seed.sourceWindow[1],
    lastSuccessAt:S.seed.manifest.map(r=>r.utc).sort().at(-1)}})
  const oldCoverage=state.coverage??maybe(p('coverage.json'),S.base)
  const knownSources=await checkSources({dir:p('sources'),now,mode:offline?'offline':'live',selected:selected.filter(k=>k!=='wto'),force:args.includes('--force')||args.includes('--repair')})
  const sources=Object.fromEntries(['portwatch','gpr'].map(k=>[k,knownSources[k]?.lastSuccessAt?knownSources[k]:legacy(k)||knownSources[k]]))
  for(const k of ['portwatch','gpr'])if(knownSources[k].status==='failed'&&selected.includes(k)&&live){
   report.failed.push(k)
   if(!knownSources[k].lastSuccessAt&&legacy(k))sources[k]={...legacy(k),status:'failed',checkedAt:knownSources[k].checkedAt}
  }
  const to=readArg('through')||new Date(+now-DAY).toISOString().slice(0,10)
  assert(to<now.toISOString().slice(0,10),'Only completed UTC days can be collected')
  w=S.stage(runtime)
  const previous=S.getDocHash(w,S.build(w,'previous',state.windows,oldCoverage))
  let accepted=previous,nextWindows=state.windows,wto={...state.wto,runStatus:offline?'offline':'not-selected'}
  let pathAttempt
  if(live&&selected.includes('wto')){
   try{
    const {from}=windowFor(state.through,to,args.includes('--repair'))
    const last=maybe(p('attempt.json'))
    const resume=!report.reclaimedLock&&last?.state==='pending'&&last.from===from&&last.to===to&&last.base===state.through
    const attempt=resume?last:{state:'pending',from,to,base:state.through,version:'refresh-'+id}
    pathAttempt=path.join(runtime,'raw',attempt.version,from+'_'+to)
    const rel='raw/'+attempt.version+'/'+from+'_'+to
    atomic(p('attempt.json'),attempt)
    if(!process.env.WTO_API_KEY)throw Error('WTO credentials unavailable')
    S.attachAttempt(w,attempt.version)
    S.invoke(w,'pipeline/collect.cjs',[from,to,attempt.version])
    const plan=args.includes('--repair')?[rel]:[...state.windows,rel]
    const reviewed=S.getDocHash(w,S.build(w,'candidate',plan,oldCoverage))
    const delta=diff(previous.documents,reviewed.documents)
    if(delta.removed){atomic(p('quarantine-'+id+'.json'),delta);throw Error('Previously observed WTO IDs disappeared. Candidate quarantined.')}
    nextWindows=delta.added||delta.revised||to!==state.through||args.includes('--repair')?plan:state.windows
    accepted=reviewed
    wto={status:'ok',runStatus:delta.added||delta.revised?'changed':'unchanged',checkedAt:now.toISOString(),lastSuccessAt:new Date().toISOString(),through:to}
    atomic(p('attempt.json'),{...attempt,state:'complete'})
   }catch(error){
    report.failed.push('wto')
    const text=String(error.message)
    wto={...state.wto,status:'failed',runStatus:'failed',checkedAt:now.toISOString(),failureCode:/401|403/.test(text)?'AUTHORIZATION':/quarantined/.test(text)?'SOURCE_REMOVAL':'COLLECTION_FAILED'}
    report.failureDetail=text
    if(/Source changed during resume|Source changed while paging|Page changed or incomplete/.test(text))atomic(p('attempt.json'),{state:'invalidated'})
   }
  }
  report.requests=requestEvidence(pathAttempt)
  if(pathAttempt&&wto.status==='failed'&&report.requests.some(x=>x.diagnostic==='UNREADABLE_CACHED_PAGE')){
   atomic(p('attempt.json'),{state:'invalidated'})
  }
  const delta=diff(previous.documents,accepted.documents)
  const clock=new Date(Math.max(+now,Date.parse(wto.lastSuccessAt)||0,Date.parse(sources.portwatch?.lastSuccessAt)||0,Date.parse(sources.gpr?.lastSuccessAt)||0)).toISOString()
  const health=Object.fromEntries([['wto',wto],['portwatch',sources.portwatch],['gpr',sources.gpr]].map(([k,v])=>[k,upstreamPayload(k,v,new Date(clock))]))
  const stale=all.filter(k=>health[k].stale)
  const canPublishMonthly=['portwatch','gpr'].every(k=>!health[k].stale&&health[k].latestCovered>=latestMonth(oldCoverage))
  const {coverage,revisions,inserted}=canPublishMonthly?overlay(oldCoverage,sources,accepted.sourceWindow[1]):
   {coverage:oldCoverage,revisions:{portwatch:0,gpr:0},inserted:0}
  const rebuilt=S.getDocHash(w,S.build(w,'publication',nextWindows,coverage))
  assert.equal(rebuilt.documents.length,accepted.documents.length)
  const {provenance:reviewOrigins,inactive,invalid}=prepareReviews(w.dir,runtime,pick(rebuilt))
  report.inactiveReviews=inactive
  report.invalidReviews=invalid
  const derived=S.derive(w,{sources,wtoOk:!health.wto.stale,clock})
  const next=candidates(pick(rebuilt),derived.cache.records,derived.qualification.sources.protocolOK===true)
  const payloads={}
  if(canPublishMonthly)payloads.monthly=monthlyBundle(derived)
  if(!oldMonthly&&!payloads.monthly)throw Error('No valid monthly payload to fall back to')
  const environmentVersion=payloads.monthly?payloadHash(payloads.monthly):oldMonthly.entry.sha256
  if(wto.status==='ok'||!oldReg)payloads.regulatory=regulatoryBundle(rebuilt,derived,next.pending,reviewOrigins,environmentVersion)
  report.sources={wto:{...health.wto,records:rebuilt.documents.length,added:delta.added,revised:delta.revised,unchanged:delta.same,
    duplicatesRejected:report.requests.filter(r=>/Duplicate/.test(r.log?.message??'')).length,checkedRows:report.requests.filter(r=>r.status===200).reduce((n,r)=>n+r.records,0)},
    ...Object.fromEntries(['portwatch','gpr'].map(k=>[k,{...health[k],coverage:sources[k].coverage??null,records:k==='gpr'?sources[k].monthlyRows?.length??0:sources[k].rows?.length??0,requests:knownSources[k].requests??[],changes:knownSources[k].changes??null}]))}
  const manifest=publish(output,payloads,{now:new Date(clock),validate,prepareStatus(effective){
  const {regulatory:lastReg,monthly:lastMonth}=effective
  const changed={monthly:oldMonthly?.entry.sha256!==lastMonth.entry.sha256,regulatory:oldReg?.entry.sha256!==lastReg.entry.sha256}
  const effectiveScores=lastReg.payload.marketLatest.filter(x=>x.monitoringScore!==null).length
  const fallback={regulatory:wto.status==='failed'||stale.includes('wto')||lastReg.fallback,monthly:!canPublishMonthly||lastMonth.fallback}
  const summary={runId:id,trigger:report.trigger,scheduleTask,startedAt:report.startedAt,checkedAt:new Date().toISOString(),lastAutomaticCheckAt,
    status:report.failed.length||stale.length||invalid?'degraded':'ok',scoreEnvironmentMatchesMonthly:lastReg.payload.environmentVersion===lastMonth.entry.sha256,
    changed,fallback,failures:report.failed,newDocuments:delta.added,revisedDocuments:delta.revised,unchangedDocuments:delta.same,
    newEvents:delta.addedEvents,revisedEvents:delta.revisedEvents,pendingAnalysis:lastReg.payload.pendingReview.length,invalidReviews:invalid,
    pendingHumanReview:lastReg.payload.regulatoryEvents.flatMap(x=>x.versions).filter(x=>x.phase==='archived-analysis'&&x.review?.origin!=='human-review'&&x.evidence.some(a=>a.applicability!=='out-of-scope')).length,
    unresolvedCells:lastReg.payload.marketLatest.filter(x=>x.regulatoryScore===null).length,
    commonMonth:lastMonth.payload.commonMonth,regulatoryThrough:lastReg.payload.through,monitoringScores:effectiveScores,
    monthlyInserted:inserted,revisionCounts:revisions,latestGood:{monthly:lastMonth.entry.publishedAt,regulatory:lastReg.entry.publishedAt},
    models:{regulatory:lastReg.payload.model,monthly:lastMonth.payload.model}}
  const status={dataRunId:id,
   views:{'update-status':{runId:id,trigger:report.trigger,scheduleTask,state:summary.status,checkedAt:summary.checkedAt,lastAutomaticCheckAt,
    fallback,stale,failures:report.failed,lastUpdate:summary.latestGood},
    'source-health':health,'update-summary':summary,'data-quality':{markets:lastMonth.payload.latest.length,marketMonths:lastMonth.payload.history.length,
     monitoringAvailable:effectiveScores,pendingAnalysis:summary.pendingAnalysis,experimentalModel:lastReg.payload.model}}}
  atomic(p('prepared-head.json'),{runId:id,head:{windows:nextWindows,through:rebuilt.sourceWindow[1],wto,coverage}})
  atomic(p('model-adapter.json'),{version:lastReg.payload.model,sourceVersion:rebuilt.version,updatedAt:clock})
  atomic(p('deltas/'+id+'.json'),delta)
  return status
  }})
  mirrorStatus(output,manifest.status,report)
  const summary=manifest.status.views['update-summary']
  report.summary={summary,health}
  if(report.mirrorFailures)console.warn('P28 compatibility views could not be refreshed; read the manifest status.')
  console.log(JSON.stringify(summary))
  return summary
 }catch(error){
  report.failed.push(releasePublication?'pipeline':'concurrency');report.error=String(error.message)
  if(releasePublication&&oldReg&&oldMonthly){
   const status={...priorStatus,views:{...priorStatus?.views,'update-status':{
    runId:id,trigger:report.trigger,scheduleTask,state:'failed',checkedAt:new Date().toISOString(),lastAutomaticCheckAt:lastAutomaticCheckAt??null,
    failures:report.failed,fallback:{regulatory:true,monthly:true},lastUpdate:{regulatory:oldReg.entry.publishedAt,monthly:oldMonthly.entry.publishedAt}}}}
   try{
    const manifest=publish(output,{},{prepareStatus:()=>status})
    mirrorStatus(output,manifest.status,report)
   }catch{report.statusWriteFailed=true}
  }
  throw error
 }finally{
  report.finishedAt=new Date().toISOString();report.durationMs=Date.parse(report.finishedAt)-Date.parse(report.startedAt)
  const secrets=process.env.WTO_API_KEY
  const encoded=JSON.stringify(report)
  const sanitized=JSON.parse(secrets?encoded.split(secrets).join('[redacted]'):encoded)
  try{atomic(path.join(runtime,'runs',id+'.json'),sanitized)}
  finally{try{if(w)S.cleanup(w)}finally{try{releasePublication?.()}finally{release?.()}}}
 }
}
if(require.main===module)run().then(r=>{if(r.failures.length)process.exitCode=1}).catch(e=>{
 const message=String(e.message),secret=process.env.WTO_API_KEY
 console.error(secret?message.split(secret).join('[redacted]'):message);process.exitCode=1
})
module.exports={run,validate}




