'use strict'
const assert=require('node:assert/strict')
const {severity,pressure,combine,portfolio,WEIGHTS,TRADE_WEIGHTS}=require('../p2/scoring.cjs')
const {status}=require('../p2/monitor-mode.cjs')
const {urgency}=require('../model-lab/urgency.cjs')
const DAY=86400000
const shift=(date,n)=>new Date(Date.parse(date)+n*DAY).toISOString().slice(0,10)
const known=Number.isFinite
const modes={
 '8415':{label:'家用空调',defaultUsage:'domestic-ac',usages:['domestic-ac','air-conditioner-eco-refrigerant-outdoor-unit-room','central-ac','central-ac-test-cac','room-ac','air-conditioner-hfc-legacy-stock','vrf-large-units']},
 '8418':{label:'家用冰箱及制冷设备',defaultUsage:'household-refrigeration',usages:['household-refrigeration','domestic-refrigeration','misc-refrigeration']},
 '8507':{label:'住宅储能相关产品',defaultUsage:'residential-bess',usages:['residential-bess','residential-bess-lithium','residential-smart-bess']},
 '850760':{label:'普通锂离子蓄电池及充电宝',defaultUsage:'portable-li-ion',usages:['portable-li-ion','power-bank','power-bank-high-energy-density']}
}
function windows(items,asOf){
 return Array.from({length:9},(_,i)=>{
   const to=shift(asOf,-90*i),from=shift(to,-89), inside=items.filter(x=>x.date>=from&&x.date<=to&&!x.withdrawn)
   return {from,to,candidateDocuments:new Set(inside.map(x=>x.id)).size,
     parsedDocuments:new Set(inside.filter(x=>x.parsed).map(x=>x.id)).size,
     unresolvedDocuments:new Set(inside.filter(x=>!x.parsed||x.applicability==='unknown'||x.applicability==='conditional'||x.direction==='unknown'&&x.applicability!=='out-of-scope').map(x=>x.id)).size,
     officialScreeningCoverageVerified:false}
 })
}
function matches(row,usage){
 return row.tier<=2&&row.scopeKey===usage&&['in-scope','conditional'].includes(row.applicability)
}
function signal(items,asOf,usage){
 const visible=items.filter(x=>x.date<=asOf)
 const matched=visible.filter(x=>matches(x,usage))
 const audits=windows(visible,asOf)
 const latest=new Map()
 for(const x of matched.slice().sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id))){
   if(['tightening','easing','unchanged'].includes(x.direction))latest.set(x.eventId,x)
 }
 const recent=[...latest.values()].filter(x=>x.date>=shift(asOf,-89))
 const scored=recent.filter(x=>x.direction==='tightening'&&known(x.severity)&&(x.severity<100||x.tier===1&&x.stage==='active'&&x.verifiedBan===true))
 const urgencyResults=scored.map(x=>({x,u:urgency({direction:x.direction,applicable:true,status:x.stage==='proposed'?'draft':x.stage,
   confirmedEffectiveDate:x.tier===1?x.confirmedEffectiveDate:null,ban:x.tier===1&&x.verifiedBan===true},asOf)}))
 const dynamic=urgencyResults.filter(x=>x.u.status!=='standing')
 const s=severity(dynamic.map(x=>x.x.severity))
 const u=dynamic.length&&dynamic.every(x=>known(x.u.U))?Math.max(...dynamic.map(x=>x.u.U)):null
 const legalDated=matched.filter(x=>x.direction==='tightening'&&['adopted','active'].includes(x.stage)&&x.requirementDate&&
   ['regulatory-publication-confirmed-in-wto-notice','official-final-publication'].includes(x.requirementDateBasis))
 const p=pressure(legalDated.map(x=>({policyId:x.eventId,direction:x.direction,status:x.stage,applicable:true,confirmed:true,
   independent:true,documentDate:x.date,knownSince:x.date,newRequirementDate:x.requirementDate})),asOf)
 const n=p.windows[0].observed
 return {S:s,P:p.P,U:u,trade:combine({S:s,P:p.P,U:u},TRADE_WEIGHTS),pressure:{...p,candidateAudit:audits,datedNoticeEvents:new Set(legalDated.map(x=>x.eventId)).size,
    observedScaleOnly:n?Math.min(100,100*Math.log1p(n)/Math.log(9)):null},
   qualifiedEvents:dynamic.map(({x,u})=>({eventId:x.eventId,id:x.id,stage:x.stage,tier:x.tier,severity:x.severity,U:u.U})),
   recentFavorable:recent.filter(x=>x.direction==='easing').map(x=>x.eventId),
   access:[...latest.values()].filter(x=>x.tier===1&&x.stage==='active').map(x=>x.eventId),
   bans:[...latest.values()].filter(x=>x.tier===1&&x.stage==='active'&&x.verifiedBan===true).map(x=>x.eventId),
   pending:audits[0].unresolvedDocuments,insufficientOfficialScreening:true}
}
function normalizeLines(lines,input='amount'){
 assert(Array.isArray(lines)&&lines.length&&['amount','share'].includes(input))
 const ids=new Set(),perMarket=new Map()
 let total=0
 for(const x of lines){
   assert(x.id&&typeof x.id==='string'&&!ids.has(x.id),'Business transaction ID must be unique')
   assert(/^[A-Z]{3}$/.test(x.iso)&&modes[x.hs]?.usages.includes(x.usage)&&known(x.value)&&x.value>0&&typeof x.established==='boolean','Invalid business line')
   const existing=perMarket.get(x.iso)||[]
   for(const y of existing)if(y.hs.startsWith(x.hs)||x.hs.startsWith(y.hs)){
     assert(x.revenueScope==='exclusive'&&y.revenueScope==='exclusive','Overlapping HS totals require explicitly disjoint transaction rows')
   }
   existing.push(x);perMarket.set(x.iso,existing);ids.add(x.id);total+=x.value
 }
 assert(Number.isFinite(total)&&total>0)
 if(input==='share')assert(Math.abs(total-1)<1e-9,'Shares must add to one')
 return lines.map(x=>({...x,share:x.value/total}))
}
function evaluateBusiness(lines,marketScores,items,asOf,{input='amount',fresh=false,threshold=null}={}){
 const normalized=normalizeLines(lines,input), scores={}, amounts={}, unique=new Map(), details=[]
 let observedContribution=0, knownWeight=0, matchedShare=0
 for(const line of normalized){
   const m=marketScores[line.iso]
   assert(m,'Unsupported market')
   const reg=signal(items.filter(x=>x.hs===line.hs&&x.markets.includes(line.iso)),asOf,line.usage)
   const strict=m.strictByProduct?.[line.hs]??null
   scores[line.id]={T:strict,L:m.L,G:m.G};amounts[line.id]=line.value
   const hasSignal=reg.trade.coverage>0
   if(hasSignal){
     matchedShare+=line.share
     observedContribution+=line.share*WEIGHTS.T*reg.trade.known
     knownWeight+=line.share*WEIGHTS.T*reg.trade.coverage
   }
   for(const eventId of new Set(reg.qualifiedEvents.map(e=>e.eventId))){
     if(!unique.has(eventId))unique.set(eventId,new Map())
     unique.get(eventId).set(line.id,line.share)
   }
   const sensitive=known(threshold)&&[m.L,m.G].some(x=>known(x)&&x>=threshold)
   details.push({...line,trade:reg,strict:combine(scores[line.id]),state:state({established:line.established,fresh,scope:true,quality:m.portIndicatorGroups===2,
     baseline:known(m.L)&&known(m.G),screened:false,ban:reg.bans.length?true:null,lead:hasSignal,anomaly:sensitive?true:threshold==null?null:false})})
 }
 return {asOf,strict:portfolio(scores,amounts),tradeContribution:knownWeight?+observedContribution.toFixed(8):null,
   contributionWeight:knownWeight,signalBusinessShare:matchedShare,businessLines:details,
   events:[...unique].map(([id,rows])=>({id,businessLineIds:[...rows.keys()],relatedBusinessShare:[...rows.values()].reduce((a,b)=>a+b,0)}))}
}
function state(options){
 const mode=options.established===true?'monitor':'select'
 if(options.ban!==true&&options.fresh!==true)return {mode,color:'gray',reason:'stale-or-unverified',gaps:['fresh']}
 if(options.ban!==true&&options.scope!==true)return {mode,color:'gray',reason:'uncertain-product-scope',gaps:['scope']}
 return {mode,...status({...options,mode})}
}
function segments(rows){
 const out=[]
 for(const x of rows){
   const key=[known(x.L)?'L':'',known(x.G)?'G':''].join('')
   if(!key)continue
   const prev=out.at(-1), last=prev?.points.at(-1)?.month
   const m=Number(x.month.slice(0,4))*12+Number(x.month.slice(5))
   const prevM=last?Number(last.slice(0,4))*12+Number(last.slice(5)):null
   const series=prev?.key===key&&m===prevM+1?prev:{key,points:[]}
   if(series!==prev)out.push(series)
   series.points.push(x)
 }
 return out
}
module.exports={signal,normalizeLines,evaluateBusiness,state,segments,modes,windows}

