'use strict'
// All readers pin one atomic pointer, then open an immutable content-addressed document.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict')
const bjDay=t=>new Date(+new Date(t)+8*3600000).toISOString().slice(0,10)
const DAY=86400000
function weekKey(t){
 const day=new Date(bjDay(t)+'T00:00:00Z')
 day.setUTCDate(day.getUTCDate()-(day.getUTCDay()+6)%7)
 return day.toISOString().slice(0,10)
}
const W={weekKey,parsePage:(...args)=>require('../p34/weekly/weekly.cjs').parsePage(...args)}
const {atomic,lock,scanPublic}=require('../p28/store.cjs')
const {digest,validateMatrix,bytes,current:receipt}=require('../p35/weekly/release.cjs')
const production={get file(){return require('../p35/weekly/publish.cjs').file},get dir(){return require('../p35/weekly/publish.cjs').dir}}
const rootDir=path.join(__dirname,'public')
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const fileName=id=>'bundles/'+id+'/data.json'
const validHash=v=>a(typeof v==='string'&&/^[a-f0-9]{64}$/.test(v),'Invalid digest')
const day=t=>new Date(t).toISOString().slice(0,10)
const hash=x=>digest(JSON.stringify(x))
function screen(data){
 scanPublic({...data,world:null})
 const privateKeys=['inbox','reviewInbox','queue','awaiting','analysisQueue','analysisDraft','drafts','apiKey','token','rationale','privateNote','reviewer','reviewerId','documentFingerprint','rawRef','workbench','rawContentHash','pending','__proto__','constructor','prototype']
 const restricted=new Set(privateKeys.map(x=>x.toLowerCase()))
 function safeObject(o){
  if(o&&typeof o==='object')for(const [key,value] of Object.entries(o)){
   a(!restricted.has(key.toLowerCase()),'Internal field')
   safeObject(value)
  }
 }
 safeObject({...data,world:null})
 validateMatrix(data)
 const meta=data.sourceMetadata
 a.deepEqual(Object.keys(data).sort(),'source through markets notices standard extended questions maxAlert world sourceMetadata news events'.split(' ').sort())
 a.equal(meta.batchId,meta.runId)
 a.equal(meta.recentStart,day(Date.parse(data.through.wto)-(meta.windowDays-1)*86400000))
 a(data.markets.every(m=>m.months[0].month===meta.archiveStart.slice(0,7)))
 for(const n of data.notices){
  a(!n.note&&!n.initialNote&&n.matches.length)
  a(n.matches.every(x=>[1,2].includes(x.tier)&&x.applicability==='in-scope'&&['tightening','easing','unchanged'].includes(x.direction)))
 }
 a(/^\d{17}-\d+$/.test(meta.batchId))
 a.equal(meta.week,W.weekKey(meta.checkedAt))
 a(Date.parse(meta.checkedAt)<=Date.parse(meta.generatedAt))
 validHash(meta.rawMonthlyVersion);validHash(meta.rawRegulatoryVersion)
 const {monthly,wto}=data.through
 const h=meta.sources
 a.equal(day(Date.parse(wto+'T00:00:00Z')),wto)
 a.equal(wto,h.wto.through)
 a.equal(h.wto.checkedAt,meta.checkedAt)
 for(const lane of ['portwatch','gpr']){
  a(/^\d{4}-(0[1-9]|1[0-2])$/.test(h[lane].through))
  a(h[lane].through>=monthly)
  a(Number.isFinite(Date.parse(h[lane].checkedAt)))
 }
 a.equal(meta.complete,data.standard.filter(r=>r.monitoring.score!==null).length)
 for(const row of [...data.standard,...data.extended]){
  a.equal(row.unresolved.length,0)
  const {coverage,score,known,reference}=row.monitoring
  a(coverage===null||Number.isFinite(coverage)&&coverage>=0&&coverage<=1,'Invalid dimension coverage')
  if(coverage===null)a([known,reference,score].every(v=>v===null))
  if(coverage>0){
   const [low,high]=row.monitoring.interval
   a(Math.abs(low-known)<1e-5&&Math.abs(high-low-(1-coverage)*100)<1e-5)

   a(Number.isFinite(known)&&known>=0&&known<=100*coverage+1e-5)
   a(Number.isFinite(reference)&&Math.abs(known-coverage*reference)<1e-5)
  }
  if(score!==null){
   a(Object.values(row.regulatory.gates).every(x=>x===true))
   a.equal(coverage,1)
   a(Math.abs(score-known)<1e-5)
  }
  if(coverage!==1)a.equal(score,null)
  a.equal(row.dimensions.T,row.regulatory.score)
  if(!row.regulatory.gates.resolved||row.regulatory.score===null){
   a.equal(row.monitoring.score,null);a.equal(row.regulatory.zero,false)
  }
  if(row.monitoring.score!=null){
   const {T,L,G}=row.dimensions
   a([T,L,G].every(Number.isFinite))
   a(Math.abs(row.monitoring.score-(.4*T+.4*L+.2*G))<1e-5)
  }
 }
 const start=day(Date.parse(wto)-29*86400000)
 const ids=new Set()
 for(const n of data.news){
  a(!ids.has(n.id));ids.add(n.id)
  a.deepEqual(Object.keys(n).sort(),'id event date markets symbol subject title source scope officialHs matches'.split(' ').sort())
  a(n.id&&n.event&&n.symbol&&n.scope&&n.title&&n.markets.length&&n.matches.length)
  for(const match of n.matches){
   a.deepEqual(Object.keys(match).sort(),['applicability','direction','hs','tier'])
   a(match.applicability==='out-of-scope'&&[1,2,3].includes(match.tier)||
     match.applicability==='in-scope'&&[1,2].includes(match.tier)&&['tightening','easing','unchanged'].includes(match.direction))
  }
  a.equal(day(Date.parse(n.date)),n.date)
  a(n.date>=start&&n.date<=wto)
  a(/^https:\/\/(?:[\w-]+\.)*wto\.org\//i.test(n.source))
  a(!/待解析|待核查|待签|待人工|未确认|待复核/.test(JSON.stringify(n)))
 }
 a.equal(new Set(data.events.map(e=>e.id)).size,data.events.length)
 for(const e of data.events){
  a(e.links.length&&e.documents.length)
  a(e.documents.every(id=>data.notices.some(n=>n.id===id&&n.event===e.id)))
  for(const link of e.links)a([...data.standard,...data.extended].some(r=>r.iso===link.iso&&r.hs===link.hs&&r.usage===link.usage&&r.regulatory.classification==='scored-tightening'&&r.regulatory.eventIds.includes(e.id)))
 }
}
function controlled(data,m,sha){
 a(m&&m.sha256===sha,'Unregistered HTML')
 a.equal(m.batchId,data.sourceMetadata.batchId)
 a.deepEqual(m.through,data.through);a.deepEqual(m.sources,data.sourceMetadata.sources)
 a.equal(m.lanes.monthly,data.sourceMetadata.rawMonthlyVersion)
 a.equal(m.lanes.regulatory,data.sourceMetadata.rawRegulatoryVersion)
 for(const [name,k] of Object.entries({scores:'standard',history:'markets',news:'news',events:'events'}))a.equal(m.hashes[name],hash(data[k]))
 const p=m.policy
 const counted=p.counts.archived+p.counts.signed
 a.equal(p.candidates,counted+p.counts.unresolvedScope)
 a.equal(m.counts.publicFiles,data.notices.length)
 a.equal(m.counts.news,data.news.length)
 a.equal(m.counts.events,data.events.length)
 return {collected:p.documents,candidates:p.candidates,parsed:counted,archived:p.counts.archived,
  signed:p.counts.signed,unsigned:p.counts.unresolvedScope,excluded:p.candidates-data.notices.length,
  outOfProductPool:p.documents-p.candidates,unsynced:p.blocked.length,aiCalls:p.calls,
  status:p.counts.unresolvedScope?'partial-scope':'complete'}
}
function verify(root,manifest){
 const {sha256,file,batchId,sources,through,previousHash}=manifest
 validHash(sha256);a.equal(file,fileName(sha256))
 if(previousHash!==null){validHash(previousHash);a.notEqual(previousHash,sha256)}
 const buf=fs.readFileSync(path.join(root,file))
 a.equal(digest(buf),sha256,'Corrupt complete bundle')
 const data=JSON.parse(buf.toString('utf8'))
 screen(data)
 a.equal(data.sourceMetadata.batchId,batchId)
 a.deepEqual(data.sourceMetadata.sources,sources)
 a.deepEqual(data.through,through)
 a.equal(data.sourceMetadata.week,manifest.week)
 a.equal(manifest.pageScores,hash(data.standard))
 a.equal(manifest.pageHistory,hash(data.markets))
 a.equal(manifest.complete,data.sourceMetadata.complete)
 a.equal(manifest.news,data.news.length)
 a.equal(manifest.events,data.events.length)
 a.equal(manifest.notices,data.notices.length)
 a.deepEqual(read(path.join(root,path.dirname(file),'manifest.json')),manifest)
 return {manifest,data}
}
function current(root=rootDir){return verify(root,read(path.join(root,'manifest.json')))}
function transaction(root,execute){
 fs.mkdirSync(root,{recursive:true})
 const unlock=lock(root)
 try{return execute()}finally{unlock()}
}
function publish({root=rootDir,file=production.file,official=false,beforeCommit}={}){
 return transaction(root,()=>{
  const pointer=path.join(root,'manifest.json')
  if(path.resolve(root)===rootDir){
   a.equal(path.resolve(file),production.file)
   official=true
  }
  const prev=fs.existsSync(pointer)?current(root).manifest:null
  const src=fs.readFileSync(file),htmlHash=digest(src)
  const data=W.parsePage(src.toString('utf8'))
  screen(data)
  const m=data.sourceMetadata
  const counts=official?controlled(data,receipt(production.dir,file)?.manifest,htmlHash):null
  const body=JSON.stringify(data),sha256=digest(body)
  if(prev?.batchId===m.batchId)a.equal(prev.sha256,sha256,'Changed data under same batch')
  if(prev?.week===m.week)return {...current(root),state:'duplicate'}
  if(prev)a(prev.week<m.week&&prev.through.wto<=data.through.wto&&prev.through.monthly<=data.through.monthly,'Received older data')
  const manifest={schema:'DADA-P351.1',batchId:m.batchId,week:m.week,sha256,previousHash:prev?.sha256??null,
   file:fileName(sha256),sources:m.sources,through:data.through,generatedAt:m.generatedAt,sourceHtml:htmlHash,
   pageScores:hash(data.standard),pageHistory:hash(data.markets),counts,complete:m.complete,news:data.news.length,
   events:data.events.length,notices:data.notices.length,provenance:official?'P351-receipt':'isolated-test'}
  const folder=path.join(root,path.dirname(manifest.file))
  if(!fs.existsSync(folder)){
   const stage=fs.mkdtempSync(path.join(root,'partial-'))
   try{
    fs.writeFileSync(path.join(stage,'data.json'),body,{flag:'wx',flush:true})
    atomic(path.join(stage,'manifest.json'),manifest)
    fs.mkdirSync(path.dirname(folder),{recursive:true})
    fs.renameSync(stage,folder)
   }finally{if(fs.existsSync(stage))fs.rmSync(stage,{recursive:true,force:true})}
  }
  const checked=verify(root,manifest)
  beforeCommit?.(checked)
  a.equal(bytes(file),htmlHash,'Upstream advanced')
  verify(root,manifest)
  atomic(pointer,manifest)
  return {...checked,state:'published'}
 })
}
function rollback(root=rootDir){
 return transaction(root,()=>{
  const pointer=path.join(root,'manifest.json'),p=read(pointer)
  // Use the independent receipt when the live pointer itself was accidentally edited.
  validHash(p.sha256)
  const head=read(path.join(root,'bundles',p.sha256,'manifest.json'))
  a.equal(head.sha256,p.sha256)
  a(head.previousHash,'No earlier validated local bundle')
  validHash(head.previousHash)
  const m=read(path.join(root,'bundles',head.previousHash,'manifest.json'))
  a.equal(m.sha256,head.previousHash)
  const prior=verify(root,m)
  atomic(pointer,m)
  return {...prior,state:'rolled-back'}
 })
}
module.exports={publish,current,rollback,screen,rootDir}
if(require.main===module){
 try{
  const cmd=process.argv[2]??'check'
  a(process.argv.length<=3)
  const r=cmd==='publish'?publish({official:true}):cmd==='rollback'?rollback():cmd==='check'?current():null
  a(r)
  console.log(JSON.stringify({state:r.state||'verified',manifest:r.manifest},null,2))
 }catch(e){console.error('Publication rejected:',e.code??e.name,e.stack.split('\n').filter(x=>x.includes('bundle.cjs:')).slice(0,2));process.exitCode=1}
}
