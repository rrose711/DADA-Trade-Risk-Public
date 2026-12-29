'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {createHash,randomUUID}=require('node:crypto')
const {Script}=require('node:vm')
const adapter=require('./core/adapter.cjs')
const bundle=require('../p351-contract/bundle.cjs')
const {build}=require('./build.cjs')

function verify(html,manifest){
  const scripts=Array.from(html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi))
  if(scripts.length!==3) throw Error('Unexpected scripts')
  const data=JSON.parse(scripts[0][2])
  const meta=JSON.parse(scripts[1][2])
  const hash=createHash('sha256').update(JSON.stringify(data)).digest('hex')
  if(meta.previousHash!==manifest.previousHash || hash!==manifest.sha256 || hash!==meta.sha256 || data.sourceMetadata.batchId!==manifest.batchId ||
    meta.batchId!==manifest.batchId) throw Error('Invalid embedded batch')
  bundle.screen(data)
  if(meta.obligations!==null) throw Error('Public overlay requires separate disclosure review')
  if(meta.previousHash!==null && !/^[a-f0-9]{64}$/.test(meta.previousHash)) throw Error('Invalid previous hash')
  if(meta.previous){
    const summary=meta.previous
    if(typeof summary.batchId!=='string'||typeof summary.through.monthly!=='string'||
      typeof summary.through.wto!=='string'||!summary.markets.every(m=>typeof m.iso==='string' &&
        [m.L,m.G,m.E].every(v=>v===null || Number.isFinite(v)))) throw Error('Invalid summary values')
    const {sha256,batchId,through,markets}=meta.previous
    if(sha256!==meta.previousHash || JSON.stringify(meta.previous)!==JSON.stringify({
      sha256,batchId,through:{monthly:through.monthly,wto:through.wto},markets:markets.map(({iso,L,G,E})=>({iso,L,G,E}))
    })) throw Error('Unexpected summary')
  }
  new Script(scripts[2][2])
  return data
}
function release(file=path.resolve(__dirname,'../app/DADA.html'),read=adapter.current){
  const snapshot=read()
  const html=build(snapshot)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  const temp=file+'.'+randomUUID()+'.tmp'
  try{
    fs.writeFileSync(temp,html,{flag:'wx'})
    const staged=fs.readFileSync(temp,'utf8')
    if(staged!==html) throw Error('Staged HTML changed')
    verify(staged,snapshot)
    if(fs.existsSync(file)&&fs.readFileSync(file,'utf8')===html)return snapshot.batchId
    fs.renameSync(temp,file)
  }finally{fs.rmSync(temp,{force:true})}
  return snapshot.batchId
}
module.exports={release,verify}
if(require.main===module) console.log(release())
