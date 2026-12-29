'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {release,replay}=require('./replay.cjs')
const {scanPublic}=require('../p28/store.cjs')
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8')
const id=r=>r.iso+'/'+r.hs
function snapshot(pub,{derived,db,queue}){
 const {reg,monthly,status,summary}=pub
 const base=JSON.parse(read('p32/data/snapshot.json'))
 const pending=new Set(reg.pendingReview.map(x=>x.eventId))
 const docs=new Map(queue.map(x=>[x.input.id,x.input]))
 const history=new Map(base.notices.map(x=>[x.id,x]))
 const notices=reg.regulatoryEvents.flatMap(e=>e.versions.map(v=>{
  const input=docs.get(v.id),old=history.get(v.id)
  assert(input&&input.date===v.date)
  const waiting=v.phase==='pending-analysis'
  const matches=v.products.map(hs=>{
   const a=v.evidence.find(x=>x.hs===hs)
   return {hs,tier:a?.tier??null,applicability:a?.applicability??'unknown',direction:a?.direction??'unknown'}
  })
  return {symbol:v.symbol.trim(),date:v.date,id:v.id,event:e.eventId,subject:v.subject,markets:db.marketMap[v.subject],
   title:input.title||v.symbol,matches,officialHs:input.hs,source:v.source||'https://eping.wto.org/en/Search',
   initialNote:waiting?'新通报 · 待解析':old?.title===input.title?old.initialNote:null,
   note:waiting?'尚未确认适用范围。相关经营评分暂缺。':null}
 })).sort((a,b)=>b.date.localeCompare(a.date))
 assert.equal(notices.length,queue.length)
 const compact=s=>{
  const {iso,hs,usage,label,answers,alert,dimensions,regulatory,monitoring,strict,pressure}=s
  const candidateIds=[...new Set([...s.candidateIds,...regulatory.eventIds])]
  const hold=candidateIds.some(x=>pending.has(x))
  const gaps=[...new Set([...regulatory.gaps,...(hold?['PENDING_ANALYSIS']:[])])]
  return {iso,hs,usage,label,answers,candidateIds,alert,
   strict:{strict:hold?null:strict.strict},dimensions:{...dimensions,T:hold?null:dimensions.T},
   regulatory:{score:hold?null:regulatory.score,gates:regulatory.gates,classification:hold?'insufficient':regulatory.classification,
    gaps,eventIds:hold?[]:regulatory.eventIds,zero:!hold&&regulatory.zero},
   monitoring:hold?{known:null,score:null,coverage:null,reference:null}:monitoring,
   pressure:{score:pressure.score,basis:pressure.basis},unresolved:s.unresolved.map(({id,eventId})=>({id,eventId}))}
 }
 const standard=derived.score.map(compact),extended=derived.extended.map(compact)
 assert.equal(standard.length,80)
 assert.equal(new Set(standard.map(id)).size,80)
 assert.equal(reg.marketLatest.length,80)
 for(const x of reg.marketLatest){
  const r=standard.find(a=>id(a)===id(x))
  assert.deepEqual([r.usage,r.monitoring.score,r.monitoring.coverage,r.monitoring.known,r.regulatory.score,r.dimensions,r.candidateIds],
    [x.usage,x.monitoringScore,x.coverage,x.known,x.regulatoryScore,x.dimensions,x.eventIds],id(x))
 }
 assert.equal(standard.filter(x=>x.monitoring.score!=null).length,summary.monitoringScores)
 const markets=base.markets.map(({name,english,iso,mapId,port,coordinate,portCoordinate})=>{
  const x=monthly.latest.find(r=>r.iso===iso)
  const months=monthly.history.filter(r=>r.iso===iso).sort((a,b)=>a.month.localeCompare(b.month))
   .map(({month,gpr,gprBaseline,callYoY,callBaseline,tonYoY,tonBaseline,L,G,logisticsQuality,environment,portCalls,portTons})=>
    ({month,gpr,gprBaseline,callYoY,callBaseline,tonYoY,tonBaseline,L,G,quality:logisticsQuality,environment,portCalls,portTons}))
  assert.equal(months.at(-1).month,monthly.commonMonth)
  return {name,english,iso,mapId,port,coordinate,portCoordinate,months,environment:{value:x.environment,
    quality:x.causes,L:x.components.L,G:x.components.G,grade:x.grades[70]}}
 })
 const recentStart=new Date(Date.parse(reg.through)-(base.sourceMetadata.windowDays-1)*86400000).toISOString().slice(0,10)
 const sourceMetadata={...base.sourceMetadata,version:'P3.4 / '+reg.model,mode:'offline',recentStart,
   archive:{documents:db.documents.length,families:db.events.length},checkedAt:summary.checkedAt,
   complete:summary.monitoringScores,pending:reg.pendingReview.length,runId:status.dataRunId}
 const result={...base,markets,notices,standard,extended,sourceMetadata,through:{monthly:monthly.commonMonth,wto:reg.through}}
 scanPublic(JSON.parse(JSON.stringify({...result,world:undefined})))
 return result
}
function render(d){
 const src=f=>read('p33-globe/src/'+f)
 const code=['model.js','data.js','map.js','portfolio.js','watch.js','app.js'].map(src).join('\n;\n')
  .replaceAll('冻结快照','本地发布快照')
  .replace("data.sourceMetadata.version+' · 本地发布快照", "data.sourceMetadata.version+' · 数据检查 '+new Date(data.sourceMetadata.checkedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})+'（北京时间） · 可评分 '+data.sourceMetadata.complete+'/80 · 本地发布快照")
 new Function(code)
 const html=src('view.html').replace('@@STYLE@@',()=>['styles.css','p32.css','watch.css','globe.css'].map(src).join('\n'))
  .replace('@@DATA@@',()=>JSON.stringify(d).replace(/</g,'\\u003c'))
  .replace('@@VENDOR@@',()=>['d3.min.js','topojson-client.min.js'].map(x=>read('p32/vendor/'+x)).join('\n;\n'))
  .replace('@@CODE@@',()=>code)
 return html
}
function build(){
 const pub=release(),d=snapshot(pub,replay(pub)),html=render(d)
 const dest=path.join(__dirname,'DADA-P34.html'),tmp=dest+'.'+process.pid+'.tmp'
 assert.deepEqual(release().status,pub.status)
 fs.writeFileSync(tmp,html,{flag:'wx'})
 fs.renameSync(tmp,dest)
 console.log(d.through,d.sourceMetadata,d.notices.length)
}
if(require.main===module)build()
module.exports={snapshot,render}
