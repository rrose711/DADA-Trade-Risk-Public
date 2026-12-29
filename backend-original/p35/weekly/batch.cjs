'use strict'
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const W=require('../../p34/weekly/weekly.cjs')
const {snapshot}=require('../../p34/build.cjs')
const {digest,validateMatrix,bytes}=require('./release.cjs')
const {lock,lockPublication}=require('../../p28/store.cjs')
const hashObject=o=>digest(JSON.stringify(o))
function codeHash(){
 const files=['batch.cjs','policy.cjs','report.cjs','news.cjs','release.cjs','publish.cjs','../../p34/weekly/weekly.cjs','../../p34/build.cjs',
  ...fs.readdirSync(path.resolve(__dirname,'../../p33-globe/src')).sort().map(f=>'../../p33-globe/src/'+f)]
 return hashObject(files.map(f=>[f,bytes(path.join(__dirname,f))]))
}
function verifyThrough(pub,source){
 a.equal(source.sourceRun,pub.status.dataRunId)
 a.equal(source.snapshotId,W.checkRelease(pub))
 const health=pub.status.views['source-health']
 for(const [key,cutoff] of Object.entries({wto:pub.reg.through,gpr:pub.monthly.commonMonth,portwatch:pub.monthly.commonMonth})){
  const h=health[key]
  a.equal(h.state,'ok');a.equal(h.stale,false)
  a(key==='wto'?h.latestCovered===cutoff:h.latestCovered>=cutoff,'Incomplete coverage '+key)
 }
 return Object.fromEntries(Object.entries(health).map(([k,h])=>[k,{through:h.latestCovered,checkedAt:h.lastSuccessAt}]))
}
// Execute the same report renderer that is embedded in the offline dashboard.
function reportProof(html,d){
 const {riskDocument}=require('./report.cjs')
 a(html.includes(riskDocument.toString()))
 const row=d.standard.find(x=>Number.isFinite(x.monitoring.score))??d.standard[0]
 const part={row,iso:row.iso,hs:row.hs,weight:1,model:row.monitoring}
 const doc=riskDocument({current:{parts:[part],score:row.monitoring.score,coverage:row.monitoring.coverage}},d,{})
 a.equal(doc.split('<section>').length-1,6)
 for(const title of [d.sourceMetadata.batchId,d.through.monthly,d.through.wto])a(doc.includes(title))
 const value=row.monitoring.score
 a(doc.includes('<b>'+(value===null?'资料不足':value.toFixed(2))+'</b>'))
 return digest(doc)
}
function prepare(frozen,analysis,prior){
 const {pub,work,check}=frozen,runId=check.sourceRun
 const sources=verifyThrough(pub,check)
 const raw=snapshot(pub,work)
 validateMatrix(raw)
 a.equal(raw.sourceMetadata.runId,runId)
 a.equal(raw.through.wto,pub.reg.through)
 a.equal(raw.through.monthly,pub.monthly.commonMonth)
 a.equal(raw.standard.filter(x=>x.monitoring.score!==null).length,pub.summary.monitoringScores)
 a(analysis.ready,'Incomplete analysis')
 a.equal(analysis.summary.runId,runId)
 a.equal(analysis.summary.through,pub.reg.through)
 a.equal(analysis.summary.documents,work.db.documents.length)
 a.equal(analysis.summary.candidates,work.queue.length)
 a.deepEqual(analysis.summary.blocked,[])
 a.equal(Object.keys(analysis.index).length,work.queue.length)
 for(const q of work.queue){
  const item=analysis.index[q.input.id]
  a.equal(item.key,q.key)
  a.equal(item.event,q.event)
  a(['archived','signed','scope-unknown'].includes(item.state),'Unsigned analysis')
 }
 if(prior){
  a(prior.manifest.through.wto<=raw.through.wto&&prior.manifest.through.monthly<=raw.through.monthly,'Coverage moved backwards')
  if(prior.manifest.batchId===runId)a.equal(prior.manifest.input,check.snapshotId,'Source identity collision')
 }
 const {separate,attach}=require('./news.cjs')
 const {news,events}=separate(raw,work.queue)
 const buildHash=codeHash()
 a.equal(analysis.summary.candidates,raw.notices.length)
 const dates=Object.entries(sources).map(([k,h])=>k.toUpperCase()+' '+h.through).join(' · ')
 const batchId=runId
 const meta={version:'P3.5.1 / '+pub.reg.model,batchId,week:W.weekKey(new Date()),
  checkedAt:check.checkedAt,generatedAt:new Date().toISOString(),sources,
  rawMonthlyVersion:pub.status.versions.monthly.sha256,rawRegulatoryVersion:pub.status.versions.regulatory.sha256}
 if(prior?.manifest.batchId===batchId&&prior.manifest.code===buildHash)meta.generatedAt=prior.manifest.generatedAt
 const base=W.buildHtml({...raw,news,events},meta)
 const label='<span id="batch-id">批次 '+batchId+' · WTO '+raw.through.wto+' · 月度 '+raw.through.monthly+'</span>'
 const tagged=base.replace('</body>',()=>'<script>document.getElementById("map-meta").insertAdjacentHTML("beforeend",'+JSON.stringify(label)+')</script></body>')
 const annotated=tagged.replace("line.id='weekly-dates'",()=> "line.id='weekly-dates';line.dataset.coverage="+JSON.stringify(dates))
  .replace("body.prepend(line)","line.textContent+=' 各源覆盖 · '+line.dataset.coverage;body.prepend(line)")
 const html=attach(require('./report.cjs').attach(annotated))
 const expected=W.parsePage(base)
 const proof=reportProof(html,expected)
 const validate=copy=>{
  const d=W.verifyPage(copy,pub,meta)
  validateMatrix(d)
  a.deepEqual(d,expected)
  a.equal(reportProof(copy,d),proof)
  for(const id of ['batch-id','report-batch','data-full-report','news-hs'])a(copy.includes(id),'Missing '+id)
  for(const script of copy.matchAll(/<script>([\s\S]*?)<\/script>/gi))new Function(script[1])
  a.equal(copy,html)
 }
 const manifest={batchId,week:meta.week,through:raw.through,sources,generatedAt:meta.generatedAt,
  input:check.snapshotId,code:buildHash,model:pub.reg.model,
  lanes:{monthly:meta.rawMonthlyVersion,regulatory:meta.rawRegulatoryVersion},
  stages:Object.fromEntries(['collection','analysis','reviewGate','scores','dashboard','report'].map(k=>[k,batchId])),
  hashes:{sampleReport:proof,documents:hashObject(work.db.documents.map(d=>[d.id,d.rawContentHash])),analysis:hashObject(analysis.index),
   scores:hashObject(expected.standard),history:hashObject(expected.markets),news:hashObject(news),events:hashObject(events),report:bytes(path.join(__dirname,'report.cjs'))},
  counts:{markets:raw.markets.length,combinations:raw.standard.length,complete:pub.summary.monitoringScores,publicFiles:expected.notices.length,news:news.length,events:events.length},
  policy:analysis.summary}
 function commit(swap){
  const unlock=lock(path.resolve(__dirname,'../../p28/runtime'))
  let output
  try{
   output=lockPublication(path.resolve(__dirname,'../../p28/output'))
   W.stillCurrent(frozen)
   a.equal(W.weekKey(new Date()),manifest.week)
   a.equal(codeHash(),buildHash)
   swap()
  }finally{try{output?.()}finally{unlock()}}
 }
 return {html,manifest,index:analysis.index,validate,commit}
}
module.exports={reportProof,prepare,verifyThrough,codeHash}
