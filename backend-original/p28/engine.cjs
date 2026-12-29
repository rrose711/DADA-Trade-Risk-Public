'use strict'
const assert=require('node:assert/strict'),{createHash}=require('node:crypto')
const {extend}=require('../p25/update-monthly.cjs')
const DAY=86400000, start='2024-01-01'
const shift=(d,n)=>new Date(Date.parse(d)+n*DAY).toISOString().slice(0,10)
const hash=x=>createHash('sha256').update(typeof x==='string'?x:JSON.stringify(x)).digest('hex')
function normalize(x){
 if(Array.isArray(x))return x.map(normalize)
 if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).filter(k=>!['rawRef','rawContentHash'].includes(k)).sort().map(k=>[k,normalize(x[k])]))
 return x
}
const fingerprint=x=>x.rawContentHash??hash(normalize(x))
function index(rows){
 const entries=new Map()
 for(const r of rows){assert(r.id!=null&&!entries.has(String(r.id)),'Duplicate or absent WTO document ID');entries.set(String(r.id),r)}
 return entries
}
function diff(oldRows,newRows){
 const before=index(oldRows), after=index(newRows), changes=[]
 let added=0,revised=0,same=0,removed=0
 const existingEvents=new Set(oldRows.map(x=>x.eventId))
 const newEvents=new Set(), revisedEvents=new Set()
 for(const [id,row] of after){
  assert(row.eventId,'Missing event disposition')
  const old=before.get(id), fp=fingerprint(row)
  if(old&&fingerprint(old)===fp){same++;continue}
  const type=old?'revised':'added'
  if(old)revised++;else added++
  if(existingEvents.has(row.eventId))revisedEvents.add(row.eventId);else newEvents.add(row.eventId)
  changes.push({id,eventId:row.eventId,type,fingerprint:fp,previous:old?fingerprint(old):null,rawRef:row.rawRef??null})
 }
 for(const [id,row] of before)if(!after.has(id)){removed++;changes.push({id,eventId:row.eventId,type:'missing-on-recheck',previous:fingerprint(row),rawRef:row.rawRef??null})}
 return {added,revised,same,removed,addedEvents:newEvents.size,revisedEvents:revisedEvents.size,changes}
}
function windowFor(previous,to,repair){
 assert(/^\d{4}-\d{2}-\d{2}$/.test(to)&&shift(to,0)===to&&to>=previous)
 const overlap=to.slice(-2)==='01'?90:10
 return {from:repair?start:[start,shift(previous,-overlap)].sort().at(-1),to}
}
function overlay(data,sources,until){
 const revisions={portwatch:0,gpr:0}, ports=new Map(), gpr=new Map()
 if(sources.portwatch?.status==='ok')for(const r of sources.portwatch.rows){
  const month=r.year+'-'+String(r.month).padStart(2,'0')
  if(sources.portwatch.completeMonths.includes(month))ports.set(r.ISO3+'/'+month,r)
 }
 if(sources.gpr?.status==='ok')for(const r of sources.gpr.monthlyRows)gpr.set(r.month,r.values)
 const marketMonths=data.marketMonths.map(x=>{
  const p=ports.get(x.iso+'/'+x.month), value=gpr.get(x.month)?.[x.iso]
  const next={...x}
  if(p&&Number.isFinite(p.calls)&&Number.isFinite(p.tons)&&(x.portCalls!==p.calls||x.portTons!==p.tons)){
   next.portCalls=p.calls;next.portTons=p.tons;revisions.portwatch++
  }
  if(Number.isFinite(value)&&value!==x.gpr){next.gpr=value;revisions.gpr++}
  return next
 })
 const coverage=extend({...data,marketMonths},sources,until)
 return {coverage,revisions,inserted:coverage.marketMonths.length-marketMonths.length}
}
function candidates(queue,cache,compatible){
 const known=new Map(cache.map(x=>[x.key,x]))
 const pending=[],matched=[]
 for(const q of queue){
  const old=compatible?known.get(q.key):null
  const exact=old&&q.input.matches.every(m=>old.assessments.some(a=>a.hs===m.hs&&a.parsed))
  if(exact)matched.push(old)
  else pending.push({id:q.input.id,eventId:q.event,symbol:q.input.symbol,date:q.input.date,documentFingerprint:q.key,subjects:q.input.subject,
   products:q.input.matches.map(m=>m.hs),reason:compatible?'NEW_CHANGED_OR_UNPARSED':'PROTOCOL_CHANGED',status:'pending-analysis'})
 }
 return {pending,matched}
}
module.exports={diff,overlay,windowFor,candidates,fingerprint,hash}
