'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const S=require('../p28/stage.cjs'),store=require('../p28/store.cjs')
const runtime=path.resolve(__dirname,'../p28/runtime'),output=path.resolve(__dirname,'../p28/output')
function release(output=path.resolve(__dirname,'../p28/output')){
 const status=store.readManifest(output).status
 const summary=status.views['update-summary']
 assert(summary.status==='ok'&&summary.scoreEnvironmentMatchesMonthly===true,'Keep last export: degraded or inconsistent run')
 const [reg,monthly]=['regulatory','monthly'].map(k=>store.readVersion(output,k,status.versions[k]))
 assert.equal(reg.environmentVersion,status.versions.monthly.sha256)
 assert.equal(reg.environmentAsOf.slice(0,7),monthly.commonMonth)
 assert.equal(summary.regulatoryThrough,reg.through)
 return {status,summary,reg,monthly}
}
function replay({status,reg},{runtime=path.resolve(__dirname,'../p28/runtime'),output=path.resolve(__dirname,'../p28/output')}={}){
 const read=f=>JSON.parse(fs.readFileSync(path.join(runtime,f),'utf8'))
 const prepared=read('prepared-head.json')
 assert.equal(prepared.runId,status.dataRunId)
 const {windows,coverage,through}=prepared.head
 assert.equal(through,reg.through)
 const sources=Object.fromEntries(['portwatch','gpr'].map(k=>[k,read('sources/'+k+'.json')]))
 const w=S.stage(runtime)
 try{
  const db=S.getDocHash(w,S.build(w,'publication',windows,coverage))
  const queue=require('../p25/queue.cjs').pick(db)
  require('../p28/review.cjs').prepareReviews(w.dir,runtime,queue)
  const health=status.views['source-health']
  const clock=new Date(Math.max(...Object.values(health).map(h=>Date.parse(h.lastSuccessAt)),Date.parse(status.views['update-summary'].startedAt))).toISOString()
  const derived=S.derive(w,{sources,wtoOk:!health.wto.stale,clock})
  assert.deepEqual(derived.publicMap.history,store.readVersion(output,'monthly',status.versions.monthly).history)
  return {derived,db,queue}
 }finally{S.cleanup(w)}
}
module.exports={release,replay}

