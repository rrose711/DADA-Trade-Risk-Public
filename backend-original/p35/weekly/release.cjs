'use strict'
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict')
const {createHash,randomUUID}=require('node:crypto')
const {atomic,lock}=require('../../p28/store.cjs')
const digest=x=>createHash('sha256').update(x).digest('hex')
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const bytes=f=>fs.existsSync(f)?digest(fs.readFileSync(f)):null
const markets='USA BRA VNM THA JPN KOR IND SAU DEU FRA ITA ESP NLD DNK EGY ZAF AUS MEX IDN GBR'.split(' ')
const products=['8415','8418','8507','850760']
function validateMatrix(d){
 a.deepEqual(d.markets.map(x=>x.iso).sort(),markets.slice().sort())
 const cells=markets.flatMap(iso=>products.map(hs=>iso+'/'+hs)).sort()
 a.deepEqual(d.standard.map(x=>x.iso+'/'+x.hs).sort(),cells)
 const score=v=>a(v===null||Number.isFinite(v)&&v>=0&&v<=100,'Invalid risk value')
 for(const row of d.standard){
  for(const n of [row.monitoring.score,row.regulatory.score,row.strict.strict,...Object.values(row.dimensions)])score(n)
  if(row.monitoring.score!==null)a(Object.values(row.dimensions).every(Number.isFinite))
 }
 for(const m of d.markets){
  a.equal(m.months.at(-1).month,d.through.monthly)
  for(const [i,r] of m.months.entries()){
   a(/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month))
   if(i)a.equal(nextMonth(m.months[i-1].month),r.month)
   for(const field of ['L','G','environment'])score(r[field])
  }
 }
}
function nextMonth(month){
 const d=new Date(month+'-01T00:00:00Z')
 d.setUTCMonth(d.getUTCMonth()+1)
 return d.toISOString().slice(0,7)
}
// The sole commit point is the self-contained page. Its digest locates its exact receipt.
function verifyStages(manifest,index){
 if(manifest.input||manifest.stages){
  a.deepEqual(Object.keys(manifest.stages).sort(),['analysis','collection','dashboard','report','reviewGate','scores'])
  a.equal(manifest.policy.candidates,Object.keys(index).length)
  a.equal(manifest.sources.wto.through,manifest.through.wto)
  for(const k of ['gpr','portwatch'])a(manifest.sources[k].through>=manifest.through.monthly)
  for(const v of Object.values({...manifest.lanes,...manifest.hashes}))a(/^[0-9a-f]{64}$/.test(v))
  a.equal(Object.keys(manifest.stages).length,6)
  a(Object.values(manifest.stages).every(id=>id===manifest.batchId))
  a.equal(manifest.policy.runId,manifest.batchId)
  a.equal(manifest.policy.through,manifest.through.wto)
  a.deepEqual(manifest.policy.blocked,[])
  a.equal(manifest.hashes.analysis,digest(JSON.stringify(index)))
 }
}
function current(dir,file){
 const hash=bytes(file)
 if(!hash)return null
 const bundle=path.join(dir,'bundles',hash)
 const manifestFile=path.join(bundle,'manifest.json')
 if(!fs.existsSync(manifestFile))return null
 const manifest=read(manifestFile)
 verifyStages(manifest,read(path.join(bundle,'index.json')))
 a.equal(manifest.sha256,hash)
 a.equal(bytes(path.join(bundle,'page.html')),hash)
 a.equal(bytes(path.join(bundle,'index.json')),manifest.indexHash)
 return {manifest,index:read(path.join(bundle,'index.json'))}
}
async function publish({dir,file,build,guard,beforeCheck}){
 const unlock=lock(dir)
 const before=bytes(file)
 const stage=path.join(dir,'candidate-'+randomUUID())
 let last
 try{
  last=current(dir,file)
  const result=await build(last)
  if(result.skip){a(last);return {state:'duplicate',before,after:before,manifest:last.manifest}}
  const {html,manifest,index,validate}=result
  const hash=digest(html)
  fs.mkdirSync(stage)
  const staged=path.join(stage,'page.html')
  fs.writeFileSync(staged,html,{flag:'wx',flush:true})
  atomic(path.join(stage,'index.json'),index)
  const receipt={...manifest,sha256:hash,previous:before,indexHash:bytes(path.join(stage,'index.json'))}
  atomic(path.join(stage,'manifest.json'),receipt)
  beforeCheck?.(staged)
  a.equal(bytes(staged),hash)
  a.deepEqual(read(path.join(stage,'manifest.json')),receipt)
  a.deepEqual(read(path.join(stage,'index.json')),index)
  verifyStages(receipt,index)
  validate(fs.readFileSync(staged,'utf8'))
  if(last?.manifest.batchId===manifest.batchId&&last.manifest.code===manifest.code){
   a.equal(before,hash,'Conflicting bytes for same batch')
   if(result.commit)result.commit(()=>a.equal(bytes(file),before))
   else guard()
   return {state:'duplicate',before,after:before,manifest:last.manifest}
  }
  const dest=path.join(dir,'bundles',hash)
  fs.mkdirSync(path.dirname(dest),{recursive:true})
  if(!fs.existsSync(dest))fs.renameSync(stage,dest)
  a.equal(bytes(path.join(dest,'page.html')),hash)
  a.deepEqual(read(path.join(dest,'manifest.json')),receipt)
  a.equal(bytes(path.join(dest,'index.json')),receipt.indexHash)
  const switchPage=()=>{
   a.equal(bytes(file),before,'Concurrent page modification')
   const tmp=file+'.'+randomUUID()+'.tmp'
   try{
    fs.copyFileSync(path.join(dest,'page.html'),tmp,fs.constants.COPYFILE_EXCL)
    a.equal(bytes(tmp),hash)
    fs.renameSync(tmp,file)
   }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
  }
  if(result.commit)result.commit(switchPage)
  else{guard();switchPage()}
  return {state:'published',before,after:hash,manifest:receipt}
 }catch(err){
  if(!before){
   const gap='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>达达 · 数据范围</title><h1>暂无完整周包</h1><p>可用范围：数据来源与指标说明。市场分析、企业评分和报告仅随完整数据包开放。</p><p>贸易监管 · WTO ePing 通报。海运 · PortWatch 代表港活动。地缘 · GPR 新闻报道占比。</p><p>暂无共同覆盖日期，缺少的分值不按零计算。</p></html>'
   fs.writeFileSync(file,gap,{flag:'wx'})
  }
  return {state:last?'retained':before?'invalid-prior':'limited',before,after:bytes(file),manifest:last?.manifest??null,error:err}
 }finally{
  try{if(fs.existsSync(stage))fs.rmSync(stage,{recursive:true})}finally{unlock()}
 }
}
module.exports={publish,digest,validateMatrix,current,bytes,markets,products}
