'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto')
const {classify}=require('../pipeline/exposure.cjs')
const {products}=require('../p2/output/model-config.json')
const dir=path.join(__dirname,'../pipeline/snapshots')
const hash=x=>createHash('sha256').update(x).digest('hex')
function read(v){
 const p=JSON.parse(fs.readFileSync(path.join(dir,'current.json'))),entry=v?p.find(i=>i.version===v):p[0]
 const bytes=fs.readFileSync(path.join(dir,entry.version,'database.json'))
 assert.equal(hash(bytes),entry.hash)
 return JSON.parse(bytes)
}
function pick(db){
 return db.documents.flatMap(d=>{
 const matches=products.map(p=>({hs:p.hs,grade:classify(d,{...p,hs:[p.hs]}).grade})).filter(x=>x.grade!=='insufficient')
 if(!matches.length)return []
 const input={id:d.id,symbol:d.symbol.trim(),date:d.date,type:d.type,subject:d.subject,hs:d.hs,ics:d.ics,title:d.title,product:d.product,description:d.description,proposed:d.entryDate,matches}
 const serialized=JSON.stringify(input)
 return [{key:hash('dada-v1/'+serialized),chars:serialized.length,input,event:d.eventId,source:d.rawRef}]
 })
}
function diff(a,b){
 const prior=new Map(a.map(x=>[x.input.id,x.key]))
 return b.filter(x=>prior.get(x.input.id)!==x.key)
}
function stats(a){
 const n=a.map(x=>x.chars).sort((a,b)=>a-b)
 const days={},months={}
 for(const x of a){const d=x.input.date,m=d.slice(0,7);days[d]=(days[d]||0)+1;months[m]=(months[m]||0)+1}
 return {documents:a.length,relations:a.reduce((s,x)=>s+x.input.matches.length,0),events:new Set(a.map(x=>x.event)).size,chars:n.reduce((x,y)=>x+y,0),median:n[Math.floor(n.length/2)],p95:n[Math.ceil(n.length*.95)-1],max:n.at(-1),activeDays:Object.keys(days).length,maxDay:Math.max(0,...Object.values(days)),maxMonth:Math.max(0,...Object.values(months)),last90:a.filter(x=>x.input.date>='2026-09-02'&&x.input.date<='2026-11-30').length}
}
if(require.main===module){
 const a=pick(read('baseline-20261219-v2')),db=read(),b=pick(db),delta=diff(a,b)
 const report={version:db.version,through:db.sourceWindow[1],baseline:stats(a),current:stats(b),delta:stats(delta)}
 assert.equal(new Set(b.map(x=>x.key)).size,b.length)
 const file=path.join(__dirname,'queue.json')
 fs.writeFileSync(file+'.tmp',JSON.stringify({report,items:b},null,2))
 fs.renameSync(file+'.tmp',file)
 console.log(JSON.stringify(report));console.log(delta.map(x=>[x.input.symbol,x.chars,x.input.title?.slice(0,90)]))
}
module.exports={pick,diff,read,stats}
