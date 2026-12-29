'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {isDeepStrictEqual}=require('node:util')
const protocol=require('../p25/review-protocol.json')
const clean=x=>String(x??'').normalize('NFKC').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim().toLowerCase()
function importReviews(batch,queue,knownKeys=[]){
 assert(batch&&batch.protocol?.scopeHash===protocol.scopeHash&&batch.protocol.method===protocol.method,'Review protocol is stale')
 assert(Array.isArray(batch.entries),'Review entries must be an array')
 const current=new Map(queue.map(q=>[q.key,q]))
 const seen=new Set(knownKeys),accepted=[],provenance={}
 for(const result of batch.entries){
  const item=current.get(result.key)
  assert(item&&item.input.id===result.id&&!seen.has(result.key),'Review key is stale or already present')
  assert(['human-review','supervised-ai-review'].includes(result.origin)&&Number.isFinite(Date.parse(result.reviewedAt)),'Review provenance missing')
  assert(Array.isArray(result.assessments)&&result.assessments.length===item.input.matches.length)
  const expected=new Set(item.input.matches.map(m=>m.hs))
  for(const r of result.assessments){
   assert(expected.delete(r.hs)&&[2,3].includes(r.tier),'Manual inbox accepts only matching WTO tiers 2/3')
   assert(['in-scope','conditional','out-of-scope','unknown'].includes(r.applicability)&&['tightening','easing','unchanged','unknown'].includes(r.direction))
   assert(!r.confirmedEffectiveDate&&!r.verifiedBan,'Effective bans require the separate strict-evidence process')
   if(r.tier===2){
    const quote=clean(r.excerpt)
    assert(quote.length>=8&&[item.input.title,item.input.description,item.input.product].some(t=>clean(t).includes(quote)),'Tier-two quote cannot be verified against current notice')
    assert(r.obligation&&r.conditions&&r.rationale&&['draft','proposed','adopted','active'].includes(r.stage)&&r.direction!=='unknown')
   }
  }
  accepted.push({id:result.id,key:result.key,assessments:result.assessments})
  provenance[result.id]={origin:result.origin,reviewedAt:result.reviewedAt}
  seen.add(result.key)
 }
 return {accepted,provenance}
}
function prepareReviews(work,runtime,queue){
 const file=path.join(runtime,'review-inbox.json')
 if(!fs.existsSync(file))return {provenance:{},inactive:0,invalid:0}
 let batch
 try{batch=JSON.parse(fs.readFileSync(file))}catch{return {provenance:{},inactive:0,invalid:1}}
 if(!Array.isArray(batch?.entries))return {provenance:{},inactive:0,invalid:1}
 const protocolCurrent=batch.protocol?.scopeHash===protocol.scopeHash&&batch.protocol.method===protocol.method
 const current=new Map(queue.map(x=>[x.key,x]))
 const entries=new Map(),conflicts=new Set(),accepted=[],provenance={}
 let inactive=0,invalid=0
 for(const entry of batch.entries){
  if(!entry||typeof entry.key!=='string'){invalid++;continue}
  if(!protocolCurrent||!current.has(entry.key)){inactive++;continue}
  const prior=entries.get(entry.key)
  if(prior&&!isDeepStrictEqual(prior,entry))conflicts.add(entry.key)
  if(!prior)entries.set(entry.key,entry)
 }
 for(const [key,entry] of entries){
  if(conflicts.has(key)){invalid++;continue}
  try{
   const checked=importReviews({protocol,entries:[entry]},[current.get(key)])
   accepted.push(...checked.accepted)
   Object.assign(provenance,checked.provenance)
  }catch{invalid++}
 }
 // This is an isolated working copy. Canonical assessments and strict evidence remain untouched.
 const replaced=new Set(accepted.map(x=>x.key))
 for(const name of ['semantic-a','semantic-b','semantic-c']){
  if(!replaced.size)break
  const staged=path.join(work,'p25',name+'.json')
  const prior=JSON.parse(fs.readFileSync(staged)).filter(x=>!replaced.has(x.key))
  fs.writeFileSync(staged,JSON.stringify(name==='semantic-c'?[...prior,...accepted]:prior))
 }
 return {provenance,inactive,invalid}
}
module.exports={prepareReviews,importReviews,protocol}
