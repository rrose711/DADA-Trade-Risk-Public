'use strict'
const a=require('node:assert/strict'),path=require('node:path')
const {atomic}=require('../p28/store.cjs')
const weekly={get main(){return require('../p35/weekly/publish.cjs').main},get dir(){return require('../p35/weekly/publish.cjs').dir}}
const io=require('./bundle.cjs')
async function follow({run=weekly.main,exportPage=io.publish,argv=['--scheduled']}={}){
 const result=await run(argv)
 a(!result.error&&['published','duplicate'].includes(result.state),'Keep current customer contract')
 const {manifest,state}=exportPage({official:true})
 a.equal(manifest.provenance,'P351-receipt')
 return {weekly:result.state,contract:state,batchId:manifest.batchId,sha256:manifest.sha256,previousHash:manifest.previousHash,through:manifest.through}
}
// The scheduler and manual retry share this handoff. A duplicate week can
// repair a missed UI build without collecting or approving new data.
function refreshApp(receipt,{root=io.rootDir,file=path.resolve(__dirname,'../app/DADA.html')}={}){
 const fs=require('node:fs'),{createHash}=require('node:crypto')
 const {release,verify}=require('../src/release.cjs')
 const {adapt}=require('../src/core/adapter.cjs')
 const digest=()=>createHash('sha256').update(fs.readFileSync(file)).digest('hex')
 const unlock=require('../p28/store.cjs').lock(root)
 try{
  const pair=io.current(root),m=pair.manifest
  a.equal(m.provenance,'P351-receipt')
  for(const key of ['batchId','sha256','previousHash','through'])a.deepEqual(m[key],receipt[key])
  const before=fs.existsSync(file)?digest():null
  release(file,()=>adapt(pair,{rootDir:root}))
  verify(fs.readFileSync(file,'utf8'),m)
  const after=digest()
  return {state:before===after?'unchanged':'published',batchId:m.batchId,before,after}
 }finally{unlock()}
}
module.exports={follow,refreshApp}
if(require.main===module){
 const args=process.argv.slice(2)
 a(args.length<=1&&args.every(v=>['--scheduled','--retry'].includes(v)))
 const start=new Date().toISOString()
 const save=record=>atomic(path.join(weekly.dir,'downstream',start.replace(/\D/g,'')+'-'+process.pid+'.json'),{start,...record})
 let receipt
 follow({argv:args}).then(r=>{
  receipt=r
  const result={...r,app:refreshApp(r)}
  save(result);console.log(JSON.stringify(result,null,2))
 }).catch(e=>{
  save({...receipt,state:'stopped',step:receipt?'app':'upstream',code:e.code||e.name})
  console.error('DADA local chain stopped',receipt?'app':'upstream',e.code||e.name)
  process.exitCode=1
 })
}
