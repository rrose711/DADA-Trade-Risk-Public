'use strict'
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict')
const {publish,current,bytes}=require('./release.cjs')
const {prepare,codeHash}=require('./batch.cjs')
const W=require('../../p34/weekly/weekly.cjs')
const {release}=require('../../p34/replay.cjs')
const {atomic}=require('../../p28/store.cjs')
const file=path.resolve(__dirname,'../DADA-P351.html'),dir=path.join(__dirname,'private')
async function main(argv=process.argv.slice(2)){
 a(argv.length<=1&&argv.every(x=>['--scheduled','--check','--retry'].includes(x)))
 const now=new Date(),week=W.weekKey(now),id=now.toISOString().replace(/\D/g,'')+'-'+process.pid
 fs.mkdirSync(dir,{recursive:true})
 const log={id,week,trigger:argv[0]||'manual',started:now.toISOString(),networkCollections:0}
 if(argv.includes('--check')){
  const last=current(dir,file)
  return {state:last?'verified':'limited',after:bytes(file),manifest:last?.manifest??null}
 }
 const result=await publish({dir,file,build:async last=>{
  log.step='checkpoint'
  const observed=W.checkpoint(release(),now)
  log.source=observed.sourceRun
  if(last&&last.manifest.week===week&&!argv.includes('--retry'))return {skip:true}
  a.equal(W.plan(null,now,observed.checkedAt),'build','Awaiting current week collection')
  log.step='freeze'
  let frozen=await W.freeze(dir,log.started)
  if(frozen.eligible){
   log.step='recompute'
   frozen=await W.recompute(dir,frozen)
   log.offlineRecomputed=true
  }
  a.equal(W.weekKey(frozen.check.checkedAt),week)
  if(last?.manifest.batchId===frozen.pub.status.dataRunId&&last.manifest.code===codeHash()){
   a.equal(last.manifest.input,frozen.check.snapshotId)
   return {skip:true}
  }
  log.step='analysis'
  const analysis=await require('./policy.cjs').analyze({pub:frozen.pub,work:frozen.work,prior:last?.index??null,dir})
  log.analysis=analysis.summary
  a(analysis.ready,'Policy gate blocked')
  log.step='package'
  return prepare(frozen,analysis,last)
 }})
 Object.assign(log,{state:result.state,before:result.before,after:result.after,batch:result.manifest?.batchId??null,
  errorCode:result.error?.code??(result.error?'GATE_FAILED':null),finished:new Date().toISOString()})
 atomic(path.join(dir,'runs',id+'.json'),log)
 return result
}
if(require.main===module)main().then(r=>{
 console.log(JSON.stringify({state:r.state,before:r.before,after:r.after,manifest:r.manifest},null,2))
 if(r.error){
  if(!process.argv.includes('--scheduled'))console.error(r.error.name,r.error.message.slice(0,180),r.error.stack.split('\n').filter(x=>x.includes('.cjs:')).slice(0,3))
  process.exitCode=1
 }
}).catch(e=>{console.error('Local publication unavailable:',e.code||e.name);process.exitCode=1})
module.exports={main,dir,file}
