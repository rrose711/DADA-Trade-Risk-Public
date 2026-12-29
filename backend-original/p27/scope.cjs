'use strict'
const assert=require('node:assert/strict')
function japan(a={}) {
 if(a.powerBank===false)return 'excluded'
 if(a.powerBank!==true||!Number.isFinite(a.cellVolumetricEnergyDensityWhL)||a.cellVolumetricEnergyDensityWhL<0)return 'unresolved'
 return a.cellVolumetricEnergyDensityWhL>=400?'applicable':'excluded'
}
function korea(a={}) {
 if(a.inScopeKC60335240===false||a.ecoRefrigerantOutdoorUnitRoom===false)return 'excluded'
 return a.inScopeKC60335240===true&&a.ecoRefrigerantOutdoorUnitRoom===true?'applicable':'unresolved'
}
function batteryRole(a={}){
 return a.producerImporterOnly===true?'non-incremental':'unresolved'
}
function applyReview(rows,profile,review){
 const notices=new Map((review.notices||[]).map(n=>[String(n.id),n]))
 const detail=[], out=[]
 for(const r of rows){
   const candidate=notices.get(r.id)
   const n=candidate?.fingerprint===r.queueKey?candidate:null
   const p=n?.products?.find(x=>x.hs===r.hs), answers=profile.answers||{}, answer={...answers,powerBank:answers["jp-is-power-bank"]??answers.powerBank,
     cellVolumetricEnergyDensityWhL:answers["jp-cell-energy-density-wh-l"]??answers.cellVolumetricEnergyDensityWhL,
     inScopeKC60335240:answers["kr-kc-60335-2-40"]??answers.inScopeKC60335240,
     ecoRefrigerantOutdoorUnitRoom:answers["kr-eco-refrigerant-outdoor-room"]??answers.ecoRefrigerantOutdoorUnitRoom,
     producerImporterOnly:answers["eu-producer-importer-only"]??answers.producerImporterOnly}
   let decision=null
   if(p&&r.id==='121572'&&r.hs==='850760'){
     decision=japan(answer)
     if(decision==='applicable'&&profile.usage!=='power-bank-high-energy-density')decision='unresolved'
   }
   if(p&&r.id==='121605'&&r.hs==='8415'){
     decision=korea(answer)
     if(decision==='applicable'&&profile.usage!=='air-conditioner-eco-refrigerant-outdoor-unit-room')decision='unresolved'
   }
   if(r.id==='120920'&&r.hs==='8507'&&p?.disposition==='non-incremental'&&profile.usage==='residential-bess'){
     decision=batteryRole(answer)
   }
   if(!decision&&p?.disposition==='excluded'&&(!p.scopeKey||p.scopeKey===profile.usage))decision='excluded'
   if(p&&r.id==='121597'&&answers['usa-fcc-optional-label-participation']===false)decision='excluded'
   if(decision==='excluded'&&p?.ifNo==='excluded-for-targeted-addition-only')decision='targeted-addition-excluded-other-changes-unresolved'
   // A dossier can narrow a candidate; actual underlying assessment and exact scope are retained.
   if(decision==='applicable'&&!(r.tier<=2&&r.scopeKey===profile.usage&&r.excerptVerified))decision='unresolved'
   if(decision)detail.push({id:r.id,decision,reference:n?.source??r.evidenceSource??null})
   if(decision==='excluded'||decision==='non-incremental'){
     assert(n&&p,'A scope override requires archived review evidence')
     out.push({...r,reviewDisposition:decision,applicability:'out-of-scope',preReviewApplicability:r.applicability})
   }else if(decision==='unresolved'||decision==='targeted-addition-excluded-other-changes-unresolved'){
     out.push({...r,applicability:'unknown'})
   }else out.push(r)
 }
 return {rows:out,detail}
}
module.exports={japan,korea,batteryRole,applyReview}


