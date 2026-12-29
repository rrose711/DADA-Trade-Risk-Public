'use strict'
const assert=require('node:assert/strict')
const DAY=86400000
const FREQUENCY=[0,25,45,60,75,85,100]
const round=n=>+n.toFixed(8)
const stamp=d=>Date.parse(d)
const shift=(d,n)=>new Date(stamp(d)+n*DAY).toISOString().slice(0,10)
function windows(asOf){
 assert(/^\d{4}-\d{2}-\d{2}$/.test(asOf)&&shift(asOf,0)===asOf)
 return Array.from({length:9},(_,i)=>{
   const to=shift(asOf,-90*i)
   return {from:shift(to,-89),to}
 })
}
function disposition(x,usage){
 if(x.parsed!==true||x.excerptVerified!==true)return 'unresolved'
 if(x.applicability==='out-of-scope'||x.reviewDisposition==='excluded'||x.reviewDisposition==='non-incremental')return 'excluded'
 if(![1,2].includes(x.tier)||x.scopeKey!==usage||!['in-scope','conditional'].includes(x.applicability))return 'unresolved'
 if(x.direction==='tightening'&&['draft','proposed','adopted','active'].includes(x.stage)&&x.eventId)return 'tightening'
 if(['easing','unchanged'].includes(x.direction))return 'non-tightening'
 return 'unresolved'
}
function observations(rows,asOf,usage){
 const events=new Map(), flags=[]
 for(const row of rows.filter(x=>x.date<=asOf).slice().sort((a,b)=>a.date.localeCompare(b.date)||String(a.id).localeCompare(String(b.id)))){
   const state=disposition(row,usage)
   flags.push({id:row.id,eventId:row.eventId,date:row.date,state,ref:row.rawRef??null})
   if(state!=='tightening')continue
   if(!events.has(row.eventId))events.set(row.eventId,{id:row.eventId,date:row.date,documents:[],stages:[],firstStage:row.stage})
   const e=events.get(row.eventId)
   if(!e.documents.includes(row.id))e.documents.push(row.id)
   if(!e.stages.includes(row.stage))e.stages.push(row.stage)
 }
 return {events:[...events.values()],flags}
}
function anomaly(history,count){
 const n=history.length
 if(!n||count===null)return {midrank:null,conservative:null,ties:null}
 const below=history.filter(x=>x<count).length,ties=history.filter(x=>x===count).length
 // Positive-tail measures. A true zero never becomes a positive anomaly.
 return {midrank:count===0?0:round(100*(below+ties/2)/n),
   conservative:count===0?0:round(100*below/(n+2)),ties}
}
function pressure(rows,asOf,usage,{covered=()=>false,currentEligible=true,minNonzero=3,absoluteWeight=.6,curve=FREQUENCY}={}){
 assert(curve.length===7&&curve.every((x,i)=>Number.isFinite(x)&&x>=0&&x<=100&&(i===0||x>=curve[i-1]))&&curve[0]===0)
 assert(Number.isInteger(minNonzero)&&minNonzero>=1&&minNonzero<=8&&Number.isFinite(absoluteWeight)&&absoluteWeight>=0&&absoluteWeight<=1)
 const {events,flags}=observations(rows,asOf,usage)
 const breakdown=windows(asOf).map(({from,to},i)=>{
   const entries=events.filter(e=>e.date>=from&&e.date<=to)
   const unresolved=flags.filter(x=>x.state==='unresolved'&&x.date>=from&&x.date<=to)
   const hasCollection=covered(from,to,i)===true
   // A candidate that is merely unseen cannot serve as evidence of completeness.
   const screened=hasCollection&&unresolved.length===0&&(i!==0||currentEligible===true)
   return {from,to,hasCollection,screened,count:screened?entries.length:null,observedCount:entries.length,
     stages:Object.fromEntries([...new Set(entries.map(e=>e.firstStage))].map(s=>[s,entries.filter(e=>e.firstStage===s).length])),
     ids:entries.map(e=>e.id),unresolved:unresolved.map(x=>x.id)}
 })
 const [recent,...prior]=breakdown,baseline=prior.map(x=>x.count), validHistory=baseline.every(x=>x!==null)
 const nonzero=baseline.filter(x=>x>0).length
 const empirical=validHistory?anomaly(baseline,recent.count):{midrank:null,conservative:null,ties:null}
 const A=recent.count===null?null:curve[Math.min(6,recent.count)]
 const sufficient=validHistory&&nonzero>=minNonzero&&new Set(baseline).size>=2
 const B=sufficient?empirical.midrank:null
 const C=A===null||B===null?null:round(absoluteWeight*A+(1-absoluteWeight)*B)
 const score=A===null||!validHistory?null:sufficient?C:A
 const basis=score===null?(!recent.screened?'current-evidence-incomplete':'history-incomplete'):sufficient?'mixed':'absolute-sparse'
 return {asOf,scope:usage,score,basis,A,B,C,empirical,nonzero,historyComplete:validHistory,
  auditScope:'covered-wto-screening-candidate-pool',events,windows:breakdown}
}
module.exports={pressure,windows,observations,disposition,anomaly,FREQUENCY}
