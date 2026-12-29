'use strict'
const assert=require('node:assert/strict')
function status({mode,ban,lead,anomaly,fresh,scope,baseline,quality,screened,established}){
 assert(['select','monitor'].includes(mode))
 const gaps=Object.entries({fresh,scope,baseline,quality,screened}).filter(([,v])=>v!==true).map(([k])=>k)
 if(mode==='monitor'&&established!==true)gaps.push('established')
 if(ban===true)return {color:'red',reason:'confirmed-restriction',gaps}
 if(lead===true||anomaly===true)return {color:'amber',reason:lead?'review-notice':'activity-change',gaps}
 if(mode==='select')return {color:'gray',reason:'access-unverified',gaps}
 if(gaps.length||![ban,lead,anomaly].every(x=>x===false))return {color:'gray',reason:'incomplete',gaps}
 return {color:'green',reason:'no-new-signal-in-scope',gaps}
}
module.exports={status}
if(require.main===module){
 const db=require('../pipeline/snapshots/incremental-20261219-v2/database.json')
 const {products}=require('./output/model-config.json')
 const {classify}=require('../pipeline/exposure.cjs')
 const rows=require('./output/risk-scores.json')
 const markets=require('./output/markets.json')
 const latest=db.documents.filter(d=>d.date>'2026-11-30')
 const candidates=latest.flatMap(d=>products.filter(p=>classify(d,{...p,hs:[p.hs]}).grade!=='insufficient').map(p=>({id:d.id,symbol:d.symbol.trim(),product:p.hs,markets:db.marketMap[d.subject]})))
 const out={monthly:'2026-11',dailyThrough:db.sourceWindow[1],candidateDocuments:new Set(candidates.map(c=>c.id)).size,candidates,stress:[]}
 for(const threshold of [70,80,90])for(const mode of ['select','monitor'])for(const ready of [false,true]){
  const counts={red:0,amber:0,gray:0,green:0}
  for(const r of rows){
   const news=candidates.filter(c=>c.product===r.product&&c.markets.includes(r.iso))
   const lead=r.trade.candidateIds.length>0||news.length>0
   const {L,G}=r.scores
   const known=Number.isFinite(L)&&Number.isFinite(G)
   const anomaly=known?L>=threshold||G>=threshold:null
   const result=status({mode,ban:r.trade.bans.length>0,lead,anomaly,fresh:true,scope:ready,baseline:known,quality:r.signal.portIndicatorGroups===2,screened:ready,established:mode==='monitor'})
   counts[result.color]++
  }
  out.stress.push({threshold,mode,assumeValidatedScopeAndScreening:ready,...counts})
 }
 const history=require('./output/risk-history.json')
 out.series=markets.map(m=>({iso:m.iso,port:m.port,points:history.filter(r=>r.iso===m.iso&&r.product===products[0].hs).map(({signal:x})=>({month:x.month,gpr:x.gpr,gprBaseline:x.gprBaseline,callYoY:x.yoyCalls,callBaseline:x.portCallYoyBaseline,tonYoY:x.yoyTons,tonBaseline:x.portTonYoyBaseline,L:x.L,G:x.G,quality:x.logisticsQuality}))}))
 out.notes='Snapshot replay only. No approved thresholds. One sample port per market. Green requires verified scope and operational checks. Historical baselines are not absolute risk.'
 require('node:fs').writeFileSync(__dirname+'/monitor-replay.json',JSON.stringify(out,null,2))
 console.log(out.candidateDocuments);console.table(out.stress)
}
