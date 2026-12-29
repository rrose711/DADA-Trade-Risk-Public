'use strict'
const assert=require('node:assert/strict')
const {combine,WEIGHTS,TRADE_WEIGHTS}=require('../p2/scoring.cjs')
const {normalizeLines}=require('../p25/product.cjs')
const DAY=86400000
const round=x=>Number(x.toFixed(8))
const number=x=>Number.isFinite(x)&&x>=0&&x<=100
const gateReasons={sourceComplete:'WTO_SOURCE_WINDOW_INCOMPLETE',scopeKnown:'UNIDENTIFIED_PRODUCT_SCOPE',parsed:'UNPARSED_CANDIDATES',resolved:'UNRESOLVED_RELEVANT_EVIDENCE',fresh:'STALE_OR_FALLBACK_DATA'}
function regulatory(gates,signal){
 const gaps=Object.entries(gateReasons).filter(([k])=>gates[k]!==true).map(([,v])=>v)
 const components={S:signal.S??null,P:signal.P??null,U:signal.U??null}
 const major=[...new Set(signal.bans||[])]
 const favorable=[...new Set(signal.recentFavorable||[])]
 const positive=Boolean(signal.qualifiedEvents?.length)
 const zero=gaps.length===0&&!positive
 const raw=combine(components,TRADE_WEIGHTS)
 if(positive)for(const k of Object.keys(components))if(components[k]===null)gaps.push(k+'_INSUFFICIENT')
 const score=zero?0:positive&&gaps.length===0?raw.strict:null
 // A zero is a separate window-level observation. It does not impute any component.
 const scoreDetail=zero?{strict:0,available:0,known:0,coverage:1,interval:[0,0]}:{...raw,strict:score}
 return {score,zero,classification:zero?'zero-observed':score!==null?'scored-tightening':'insufficient',
   components,scoreDetail,gates,gaps,major,favorable,eventIds:[...new Set((signal.qualifiedEvents||[]).map(e=>e.eventId).filter(Boolean))]}
}
function covered(manifest,subjects,start,end){
 if(!subjects?.length)return false
 return subjects.every(id=>{
   const rows=manifest.filter(r=>r.id===id&&r.from<=end&&r.to>=start).sort((a,b)=>a.from.localeCompare(b.from)||a.to.localeCompare(b.to))
   let through=Date.parse(start)-DAY
   for(const r of rows){
     const from=Date.parse(r.from),to=Date.parse(r.to)
     if(from>through+DAY)return false
     through=Math.max(through,to)
   }
   return through>=Date.parse(end)
 })
}
function heat(L,G){
 return number(L)&&number(G)?round((.4*L+.2*G)/.6):null
}
function grades(value,previous,components,threshold=70){
 const severe=Object.keys(components).filter(k=>number(components[k])&&components[k]>=threshold)
 const sample=previous.filter(number)
 if(!number(value))return {A:null,B:null,C:null,severe,priorCount:sample.length}
 const A=value<25?'0–<25':value<50?'25–<50':value<75?'50–<75':'75–100'
 const p=sample.length>=6?(sample.filter(v=>v<value).length+sample.filter(v=>v===value).length/2)/sample.length:null
 const B=p===null?null:value===0?'zero':p<.5?'below-median':p<.75?'p50–<p75':p<.9?'p75–<p90':'p90+'
 const fixed=value>=threshold,relative=p===null?null:value>0&&p>=.9
 return {A,B,C:fixed||relative===true?'alert':relative===null?'history-insufficient':'no-alert',
   absolute:fixed,relative,percentile:p===null?null:round(p*100),severe,masked:severe.length>0&&!fixed,priorCount:sample.length}
}
function canUsePartial(reg){
 return Boolean(reg&&(!reg.gates||reg.gates.fresh===true&&reg.gates.scopeKnown===true&&reg.gates.sourceComplete===true))
}
function monitoring(dimensions,reg){
 const base=combine(dimensions,WEIGHTS)
 const partial=dimensions.T==null&&canUsePartial(reg)?reg.scoreDetail:null
 const subWeight=partial?.coverage||0
 const known=round(base.known+WEIGHTS.T*(partial?.known||0))
 const coverage=round(base.coverage+WEIGHTS.T*subWeight)
 return {score:base.strict,known:coverage?known:null,reference:coverage?round(known/coverage):null,
   coverage,interval:[known,round(known+100*(1-coverage))]}
}
function enterprise(lines,find,input='amount'){
 const byMarket={},byProduct={},byDimension=Object.fromEntries(Object.keys(WEIGHTS).map(k=>[k,{contribution:null,coveredShare:0}]))
 const events=new Map(),details=[]
 let totalKnown=0,totalCoverage=0,completeBusinessShare=0
 for(const line of normalizeLines(lines,input)){
   const cell=find(line)
   assert(cell,'Missing market and usage')
   const {dimensions,regulatory,candidateIds}=cell
   const result=monitoring(dimensions,regulatory)
   completeBusinessShare+=result.score==null?0:line.share
   totalKnown+=line.share*(result.known||0)
   totalCoverage+=line.share*result.coverage
   for(const [dict,key] of [[byMarket,line.iso],[byProduct,line.hs]]){
     const entry=dict[key]??={businessShare:0,contribution:null,coveredWeight:0}
     entry.businessShare=round(entry.businessShare+line.share)
     if(result.known!==null)entry.contribution=round((entry.contribution||0)+line.share*result.known)
     entry.coveredWeight=round(entry.coveredWeight+line.share*result.coverage)
   }
   for(const [k,v] of Object.entries(dimensions)){
     const partial=k==='T'&&v==null&&canUsePartial(regulatory)?regulatory.scoreDetail:null
     const c=number(v)?1:partial?.coverage||0
     if(!c)continue
     const b=byDimension[k]
     b.contribution=round((b.contribution||0)+line.share*WEIGHTS[k]*(number(v)?v:partial.known))
     b.coveredShare=round(b.coveredShare+line.share*c)
   }
   for(const id of new Set(candidateIds||[])){
     if(!events.has(id))events.set(id,new Map())
     events.get(id).set(line.id,line.share)
   }
   details.push({...line,dimensions,regulatory,result})
 }
 const candidateUnion=new Map([...events.values()].flatMap(m=>[...m]))
 return {score:details.every(x=>x.result.score!==null)?round(totalKnown):null,known:totalCoverage?round(totalKnown):null,
   reference:totalCoverage?round(totalKnown/totalCoverage):null,coverage:round(totalCoverage),
   interval:[round(totalKnown),round(totalKnown+100*(1-totalCoverage))],completeBusinessShare:round(completeBusinessShare),
   candidateBusinessShare:round([...candidateUnion.values()].reduce((sum,x)=>sum+x,0)),
   markets:byMarket,products:byProduct,dimensions:byDimension,details,
   events:[...events].map(([id,rows])=>({id,businessLineIds:[...rows.keys()],businessShare:round([...rows.values()].reduce((sum,x)=>sum+x,0))}))}
}
module.exports={regulatory,heat,grades,covered,monitoring,enterprise}

