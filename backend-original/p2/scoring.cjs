'use strict'
const assert=require('node:assert/strict')
const {urgency}=require('../model-lab/urgency.cjs')
const {percentile,robust}=require('../model-lab/metrics.cjs')
const WEIGHTS={T:.4,L:.4,G:.2}
const TRADE_WEIGHTS={S:.5,P:.3,U:.2}
const LEVELS={A:100,B:85,C:70,D:45,E:20,F:10,G:0}
const TYPES=['tightening','easing','unchanged','unknown']
const round=n=>Math.round(n*1e10)/1e10
const valid=x=>Number.isFinite(x)&&x>=0&&x<=100
const DAY=86400000
function day(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null
  const n=Date.parse(s)
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s?n/DAY:null
}
function validateWeights(weights,keys){
  assert.deepEqual(Object.keys(weights).sort(),[...keys].sort())
  assert(Object.values(weights).every(w=>Number.isFinite(w)&&w>=0))
  assert(Math.abs(Object.values(weights).reduce((a,b)=>a+b,0)-1)<1e-9)
}
function combine(scores,weights=WEIGHTS){
  const keys=Object.keys(weights)
  validateWeights(weights,keys)
  const available=keys.filter(k=>scores[k]!=null)
  assert(available.every(k=>valid(scores[k])))
  const coverage=round(available.reduce((n,k)=>n+weights[k],0))
  const known=round(available.reduce((n,k)=>n+weights[k]*scores[k],0))
  return {strict:available.length===keys.length?known:null,available:coverage?round(known/coverage):null,
    coverage,known,interval:[known,round(known+100*(1-coverage))]}
}
function severity(scores,factor=.4){
  assert(Number.isFinite(factor)&&factor>=0&&factor<=1&&scores.every(valid))
  if(!scores.length)return null
  const [top,...rest]=[...scores].sort((a,b)=>b-a)
  return round(top+factor*(100-top)*(1-rest.reduce((p,s)=>p*(1-s/100),1)))
}
function auditCovers(audit,start,end,asOf){
  const first=day(audit?.from), last=day(audit?.to), known=day(audit?.knownSince)
  return first!=null&&last!=null&&known!=null&&first<=start&&last>=end&&known<=asOf&&known>=last
}
function pressure(events,asOf,audit,{method='percentile',minimum=4,cap=8}={}){
  const end=day(asOf)
  assert(end!=null&&Number.isInteger(minimum)&&minimum>=2&&minimum<=8&&cap>0&&['percentile','robust'].includes(method))
  const eligible=events.filter(e=>e.confirmed===true&&e.independent===true&&e.applicable===true&&e.direction==='tightening'&&
    ['adopted','active'].includes(e.status)&&day(e.documentDate)!=null&&e.documentDate<=asOf&&day(e.knownSince)!=null&&e.knownSince<=asOf&&e.policyId)
  const first=new Map()
  let undated=0
  for(const e of eligible){
    const d=day(e.newRequirementDate)
    if(d==null||d>end){undated++;continue}
    const observable=Math.max(d,day(e.knownSince),day(e.documentDate))
    if(!first.has(e.policyId)||observable<first.get(e.policyId))first.set(e.policyId,observable)
  }
  const windows=Array.from({length:9},(_,i)=>{
    const until=end-90*i, start=until-89
    const observed=[...first.values()].filter(d=>d>=start&&d<=until).length
    return {from:new Date(start*DAY).toISOString().slice(0,10),to:new Date(until*DAY).toISOString().slice(0,10),observed,
      qualified:!undated&&auditCovers(audit,start,until,end)}
  })
  const [current,...previous]=windows, baseline=previous.filter(x=>x.qualified).map(x=>x.observed)
  const [a,b,c]=windows.slice(0,3).map(x=>x.observed)
  const rawH=method==='robust'?robust(baseline,a):percentile(baseline,a)
  const H=current.qualified&&baseline.length>=minimum?(a===0?0:rawH==null?null:round(method==='percentile'?Math.max(0,2*(rawH-50)):rawH)):null
  const N=current.qualified?round(100*Math.min(1,Math.log1p(a)/Math.log1p(cap))):null
  const trend=(now,prev)=>now>prev?(now-prev)/(now+prev+2):0
  const D=windows.slice(0,3).every(x=>x.qualified)?round(a===0?0:100*(.5*[a,b,c].filter(x=>x>0).length/3+.25*trend(a,b)+.25*trend(b,c))):null
  return {H,N,D,P:combine({H,N,D},{H:.5,N:.3,D:.2}).strict,baselineWindows:baseline.length,undated,windows,
    confidence:!current.qualified?'unreviewed':baseline.length<minimum?'insufficient-history':baseline.length<8?'limited':'reviewed'}
}
function trade(events,asOf,{audit,factor=.4,method='percentile',tradeWeights=TRADE_WEIGHTS}={}){
  const end=day(asOf)
  assert(end!=null)
  validateWeights(tradeWeights,['S','P','U'])
  const visible=events.filter(e=>day(e.documentDate)!=null&&e.documentDate<=asOf&&(!e.knownSince||day(e.knownSince)!=null&&e.knownSince<=asOf))
  const verified=visible.filter(e=>e.confirmed===true&&e.applicable===true&&e.independent===true&&e.policyId&&day(e.knownSince)!=null&&TYPES.includes(e.direction))
  const latest=new Map()
  for(const e of verified){
    const prior=latest.get(e.policyId)
    if(!prior||e.knownSince>prior.knownSince||e.knownSince===prior.knownSince&&e.documentDate>=prior.documentDate)latest.set(e.policyId,e)
  }
  const included=[...latest.values()].map(e=>({e,u:urgency(e,asOf)}))
  const active=included.filter(({e,u})=>e.direction==='tightening'&&!['standing','excluded','active-date-unknown'].includes(u.status)&&e.actualNew!==false)
  const scores=active.map(({e,u})=>e.severity===100&&!u.banAlert?null:e.severity)
  const observed={S:severity(scores.filter(valid),factor),U:active.some(x=>valid(x.u.U))?Math.max(...active.map(x=>x.u.U).filter(valid)):null}
  const pending=visible.filter(e=>e.applicable!==false&&!verified.includes(e)).length
  const unlocated=included.some(({e,u})=>e.direction==="tightening"&&u.status==="active-date-unknown")
  const reviewed=pending===0&&!unlocated&&auditCovers(audit,end-89,end,end)
  const S=reviewed&&scores.every(valid)?observed.S??0:null
  const U=reviewed&&active.every(x=>valid(x.u.U))?observed.U??0:null
  const p=pressure(verified,asOf,audit,{method})
  return {S,P:p.P,U,observed,pressure:p,T:combine({S,P:p.P,U},tradeWeights),pending,reviewed,
    favorable:included.filter(x=>x.u.status==='favorable').map(x=>x.e.policyId),
    access:included.filter(x=>x.u.access).map(x=>x.e.policyId),
    bans:included.filter(x=>x.u.banAlert&&x.e.verifiedBan===true).map(x=>x.e.policyId),
    signals:included.map(({e,u})=>({policyId:e.policyId,id:e.documentId,direction:e.direction,status:u.status,U:u.U}))}
}
function portfolio(marketScores,amounts,weights=WEIGHTS){
  validateWeights(weights,['T','L','G'])
  assert(Object.entries(amounts).every(([iso,amount])=>Object.hasOwn(marketScores,iso)&&Number.isFinite(amount)&&amount>=0))
  const total=Object.values(amounts).reduce((a,b)=>a+b,0)
  assert(Number.isFinite(total)&&total>0)
  const markets={}, dimensions=Object.fromEntries(Object.keys(weights).map(k=>[k,{contribution:0,coveredShare:0}]))
  let coverage=0,known=0,completeMarketShare=0,complete=true
  for(const [iso,amount] of Object.entries(amounts)){
    if(!amount)continue
    const share=amount/total, scores=marketScores[iso], result=combine(scores,weights)
    coverage+=share*result.coverage
    known+=share*result.known
    if(result.strict!=null)completeMarketShare+=share
    else complete=false
    const contributions={}
    for(const k of Object.keys(weights)){
      contributions[k]=scores[k]==null?null:round(share*weights[k]*scores[k])
      if(contributions[k]!=null){
        dimensions[k].contribution+=contributions[k]
        dimensions[k].coveredShare+=share
      }
    }
    markets[iso]={share,score:result.strict,contributions,coverage:result.coverage}
  }
  return {strict:complete?round(known):null,available:coverage?round(known/coverage):null,known:round(known),coverage:round(coverage),
    interval:[round(known),round(known+100*(1-coverage))],completeMarketShare:round(completeMarketShare),markets,dimensions}
}
function flags(score,historyThreshold,absolute=70,bans=[]){
  const a=valid(score)?score>=absolute:null, h=valid(score)&&valid(historyThreshold)?score>=historyThreshold:null
  return {absolute:a,historical:h,dual:a==null||h==null?null:a||h,major:bans.length>0}
}
module.exports={severity,pressure,trade,combine,portfolio,flags,WEIGHTS,TRADE_WEIGHTS,LEVELS}

