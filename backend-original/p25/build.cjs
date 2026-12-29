'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto')
const {pick,read}=require('./queue.cjs')
const {evaluateBusiness,state,signal,segments,modes}=require('./product.cjs')
const archivedHistory=require('../p2/output/risk-history.json')
const {buildSignals}=require('../p2/signals.cjs')
const {combine}=require('../p2/scoring.cjs')

const p2Markets=require('../p2/output/markets.json')
const coords=require('./coordinates.json')
const selectedPorts=require('../market-check/selected.json')
const out=path.join(__dirname,'output')
const localRead=f=>JSON.parse(fs.readFileSync(path.join(__dirname,f),'utf8'))
const write=(name,value)=>{
 const file=path.join(out,name+'.json'),tmp=file+'.'+process.pid+'.tmp'
 fs.writeFileSync(tmp,JSON.stringify(value,null,2))
 fs.renameSync(tmp,file)
}
const hash=x=>createHash('sha256').update(x).digest('hex')
const context={productScope:'dada-p25-scope-v1',method:'codex-semantic-notice-review-v1',reviewedAt:'2026-12-19',origin:'AI semantic analysis of official WTO notice fields',humanReviewed:false}
const originalQueue=localRead('queue.json')
const protocol=localRead('review-protocol.json')
const protocolMatches=protocol.productScope===context.productScope&&protocol.method===context.method&&protocol.scopeHash===hash(JSON.stringify(modes))
const explicitVersion=process.argv.slice(2).find(a=>!a.startsWith('--'))
const pointer=require('../pipeline/snapshots/current.json')
const db=explicitVersion?read(explicitVersion):require('./daily.cjs').choose(pointer,read)
const freshness=!process.argv.includes('--update-failed')&&!explicitVersion&&pointer[0].version===db.version
const items=pick(db)
const complete=new Map()
for(const r of db.monthly||[]){
 if(!complete.has(r.month))complete.set(r.month,[])
 complete.get(r.month).push(r)
}
const commonRows=[...complete.values()].filter(rs=>rs.length===20&&rs.every(r=>r.wtoCompleteMonth&&[r.gprPct,r.containerCalls,r.containerImportTons].every(Number.isFinite))).flat()
const signalRows=buildSignals(commonRows.map(r=>({iso:r.iso,month:r.month,portCalls:r.containerCalls,portTons:r.containerImportTons,gpr:r.gprPct}))).rows
const archivedByCell=new Map(archivedHistory.map(r=>[[r.iso,r.product,r.month].join('/'),r]))
const p2History=signalRows.flatMap(s=>Object.keys(modes).map(hs=>{
 const p=archivedByCell.get([s.iso,hs,s.month].join('/'))
 const scores={T:p?.scores.T??null,L:s.L,G:s.G}
 const [year,month]=s.month.split('-').map(Number)
 return {iso:s.iso,product:hs,month:s.month,asOf:new Date(Date.UTC(year,month,0)).toISOString().slice(0,10),signal:s,scores,risk:combine(scores)}
}))
const lastModelMonth=p2History.map(r=>r.month).sort().at(-1)
const p2Scores=p2History.filter(r=>r.month===lastModelMonth)
const annotations=['semantic-a.json','semantic-b.json','semantic-c.json'].flatMap(localRead)
assert.equal(new Set(annotations.map(x=>x.key)).size,annotations.length)
const reviews=new Map(annotations.map(x=>[x.key,x]))
const sourceDocs=new Map(db.documents.map(x=>[x.id,x]))
const ordinal=new Map(originalQueue.items.slice().sort((a,b)=>b.input.date.localeCompare(a.input.date)||a.input.id.localeCompare(b.input.id)).map((x,i)=>[x.key,i]))
const clean=s=>String(s??'').normalize('NFKC').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim().toLowerCase()
const cache=[],assessments=[],pending=[]
const stageSet=['draft','proposed','adopted','active','unknown']
const legalCheckPattern=/^https:\/\/(www\.)?(federalregister\.gov|govinfo\.gov)\//i
for(const item of items){
 const {input,event,source,key}=item, review=reviews.get(key), sourceDoc=sourceDocs.get(input.id)
 const matched=review?.assessments||[]
 const complete=Boolean(protocolMatches&&review&&review.id===input.id&&matched.length===input.matches.length&&input.matches.every(m=>matched.some(x=>x.hs===m.hs)))
 if(!complete)pending.push({id:input.id,key,date:input.date,symbol:input.symbol,priority:input.date>=new Date(Date.parse(db.sourceWindow[1])-89*86400000).toISOString().slice(0,10)?'recent-90d':'history'})
 const records=input.matches.map(({hs,grade})=>{
   const a=complete?matched.find(x=>x.hs===hs):null
   const excerpt=clean(a?.excerpt)
   const exact=excerpt.length>=8&&[input.title,input.description,input.product].some(text=>clean(text).includes(excerpt))
   const eligible=a?.tier===2&&exact&&a.obligation&&a.conditions&&['tightening','easing','unchanged'].includes(a.direction)&&
     ['conditional','in-scope'].includes(a.applicability)&&stageSet.includes(a.stage)&&a.stage!=='unknown'&&
     (a.direction!=='tightening'||[85,70,45,20,10].includes(a.severity))
   const originalLink=typeof a?.primaryEvidence==='string'?a.primaryEvidence:a?.primaryEvidence?.url??a?.legalSource
   const primary=originalLink&&legalCheckPattern.test(originalLink)?originalLink:null
   const officialEvidence=eligible?2:3
   return {...a,hs,grade,tier:officialEvidence,assessedTier:a?.tier??null,parsed:complete,excerptVerified:!!exact,
     evidenceIssue:a?.tier===2&&!eligible?'tier-2-evidence-incomplete-or-untraceable':null,
     applicability:a?.applicability??'unknown',direction:a?.direction??'unknown',stage:a?.stage??'unknown',
     confidence:a?.confidence??(eligible?'medium':'low'),severity:eligible?a.severity??null:null,
     obligation:a?.obligation??null,conditions:a?.conditions??null,rationale:a?.rationale??null,excerpt:a?.excerpt??null,
     proposedEffectiveDate:input.proposed??null,noticeReportedEffectiveDate:a?.notifiedEffectiveDate??null,
     confirmedEffectiveDate:null,requirementDate:primary?a.requirementPublicationDate??null:a?.requirementDateBasis==='regulatory-publication-confirmed-in-wto-notice'?a.requirementDate:null,
     requirementDateBasis:primary&&a.requirementPublicationDate?'official-final-publication':a?.requirementDateBasis??null,primaryDateCrosscheck:primary?a?.confirmedEffectiveDate??null:null,
     evidenceSource:sourceDoc.link??null,primarySource:primary,rawRef:source,documentId:input.id,id:input.id,eventId:event,
     date:input.date,knownSince:input.date,subject:input.subject,symbol:input.symbol,actualUseScenario:modes[hs]?.label??null,
     markets:db.marketMap[input.subject],reviewStatus:complete?'ai-semantic':'pending',
     followUp:eligible?'Verify binding text, product design and operative date':'Verify scope or actual regulatory change before scoring'}
 })
 if(complete)cache.push({key,contextKey:hash(key+'|'+context.productScope+'|'+context.method),id:input.id,official:input.symbol,eventId:event,subject:input.subject,
   date:input.date,codes:{hs:input.hs,ics:input.ics},rawRef:source,source:sourceDoc.link??null,
   plannedBatch:ordinal.get(key)<76?'recent-first':ordinal.get(key)<153?'middle':'early-history',assessments:records})
 assessments.push(...records)
}
const monitorMonth=p2Scores[0].month
const marketScores=Object.fromEntries(p2Markets.map(m=>{
 const r=p2Scores.find(x=>x.iso===m.iso)
 const strictByProduct=Object.fromEntries(p2Scores.filter(x=>x.iso===m.iso).map(x=>[x.product,x.scores.T]))
 return [m.iso,{...r.signal,L:r.scores.L,G:r.scores.G,strictByProduct}]
}))
const monthlyAsOf=p2Scores[0].asOf,dailyAsOf=db.sourceWindow[1]
function joinGeo(m){
 const c=coords.countries.value.features.find(f=>f.attributes.ISO3===m.iso)
 const p=selectedPorts.find(r=>r.ISO3===m.iso)
 const g=coords.ports.value.features.find(f=>f.attributes.ISO3===m.iso&&f.attributes.portid===p?.portid)
 assert(c&&g&&p,m.iso)
 return {...m,coordinate:[c.geometry.x,c.geometry.y],coordinateType:'portwatch-country-point',
   representativePort:{id:p.portid,name:p.portname,coordinate:[g.geometry.x,g.geometry.y],representativeness:'one sample port'}}
}
const marketData=p2Markets.map(joinGeo)
const resultRows=[]
for(const m of marketData)for(const [hs,p] of Object.entries(modes)){
 const candidates=assessments.filter(x=>x.hs===hs&&x.markets.includes(m.iso))
 const byUsage=p.usages.map(usage=>{
   const monthly=signal(candidates,monthlyAsOf,usage),daily=signal(candidates,dailyAsOf,usage)
   const base={fresh:freshness,scope:true,baseline:false,quality:false,screened:false,lead:daily.trade.coverage>0,ban:daily.bans.length?true:null,anomaly:null}
   return {usage,monthly,daily,selection:state({...base,established:false}),monitoringPreview:state({...base,established:true})}
 })
 const baseline=p2Scores.find(x=>x.iso===m.iso&&x.product===hs)
 resultRows.push({iso:m.iso,hs,defaultUsage:p.defaultUsage,strict:baseline.risk,strictScores:baseline.scores,byUsage,
   access:{status:'unverified',meaning:'No verified market access conclusion',confirmedRestrictions:[]}})
}
const mk=(id,iso,hs,usage,value=50,established=true)=>({id,iso,hs,usage,value,established})
const cases=[
 {id:'same-markets-8507',description:'Same markets, residential BESS',lines:[mk('a','DEU','8507','residential-bess'),mk('b','KOR','8507','residential-bess')]},
 {id:'same-markets-850760',description:'Same markets, ordinary lithium-ion',lines:[mk('a','DEU','850760','portable-li-ion'),mk('b','KOR','850760','portable-li-ion')]},
 {id:'same-product-europe-heavy',description:'Same BESS, DEU 80%',lines:[mk('a','DEU','8507','residential-bess',80),mk('b','KOR','8507','residential-bess',20)]},
 {id:'same-product-korea-heavy',description:'Same BESS, KOR 80%',lines:[mk('a','DEU','8507','residential-bess',20),mk('b','KOR','8507','residential-bess',80)]},
 {id:'destination-swap-a',description:'AC KOR, residential BESS DEU',lines:[mk('a','KOR','8415','air-conditioner-eco-refrigerant-outdoor-unit-room'),mk('b','DEU','8507','residential-bess',50,false)]},
 {id:'destination-swap-b',description:'AC DEU, residential BESS KOR',lines:[mk('a','DEU','8415','air-conditioner-eco-refrigerant-outdoor-unit-room'),mk('b','KOR','8507','residential-bess',50,false)]},
 {id:'japan-power-bank',description:'Japanese high-energy-density power bank case',lines:[mk('a','JPN','850760','power-bank-high-energy-density',100,false)]},
 {id:'eu-shared-event',description:'One EU event, two business lines',lines:[mk('a','DEU','8507','residential-bess',35),mk('b','FRA','8507','residential-bess',45),mk('c','GBR','8507','residential-bess',20,false)]}
]
const tests=cases.map(c=>({...c,result:evaluateBusiness(c.lines,marketScores,assessments,dailyAsOf,{fresh:freshness})}))
const both=tests.find(x=>x.id==='eu-shared-event').result.events
assert(both.some(x=>x.businessLineIds.length===2&&Math.abs(x.relatedBusinessShare-.8)<1e-9))
const frames=marketData.map(m=>{
 const series=p2History.filter(x=>x.iso===m.iso&&x.product==='8415').map(x=>({month:x.month,L:x.scores.L,G:x.scores.G,
   portCalls:x.signal.portCalls,portTons:x.signal.portTons,callYoY:x.signal.yoyCalls,tonYoY:x.signal.yoyTons,gpr:x.signal.gpr,
   gprBaseline:x.signal.gprBaseline,callBaseline:x.signal.portCallYoyBaseline,tonBaseline:x.signal.portTonYoyBaseline,
   logisticsQuality:x.signal.logisticsQuality,independentPortGroups:x.signal.portIndicatorGroups}))
 return {iso:m.iso,port:m.representativePort,monthlyThrough:monitorMonth,segments:segments(series)}
})
const stress=[]
for(const threshold of [70,80,90])for(const established of [true,false]){
 const byState={}
 for(const m of marketData)for(const [hs,p] of Object.entries(modes)){
   const s=marketScores[m.iso],data=resultRows.find(x=>x.iso===m.iso&&x.hs===hs).byUsage.find(x=>x.usage===p.defaultUsage).daily
   const anomaly=Number.isFinite(s.G)&&s.G>=threshold||s.portIndicatorGroups===2&&Number.isFinite(s.L)&&s.L>=threshold
   const out=state({fresh:freshness,scope:true,baseline:true,quality:s.portIndicatorGroups===2,screened:false,established,lead:data.trade.coverage>0,ban:null,anomaly})
   byState[out.color]=(byState[out.color]||0)+1
 }
 stress.push({threshold,established,counts:byState})
}
const allTier2=assessments.filter(x=>x.tier===2)
const mismatches=cache.filter(x=>x.assessments.every(r=>r.applicability==='out-of-scope'))
const unique=rows=>new Set(rows.map(x=>x.id)).size
const relation=(filter)=>assessments.filter(filter).length
const byMarket=marketData.map(m=>{
 const candidate=assessments.filter(x=>x.markets.includes(m.iso))
 const qualifying=candidate.filter(x=>x.tier===2)
 const qualifiedResults=resultRows.filter(x=>x.iso===m.iso).flatMap(x=>x.byUsage)
 const recent=qualifiedResults.filter(x=>x.daily.trade.coverage>0)
 return {iso:m.iso,candidates:unique(candidate),parsed:unique(candidate.filter(x=>x.parsed)),tier2Documents:unique(qualifying),
   recentSignalUsages:recent.length,recentSignalEvents:new Set(recent.flatMap(x=>x.daily.qualifiedEvents.map(e=>e.eventId))).size,
   datedPressureInputs:new Set(qualifiedResults.flatMap(x=>x.daily.pressure.datedNoticeEvents?[x.usage]:[])).size,strictCoverage:false}
})
const recentStart=new Date(Date.parse(dailyAsOf)-89*86400000).toISOString().slice(0,10)
const comparisonRows=resultRows.map(x=>{
 const candidates=assessments.filter(a=>a.hs===x.hs&&a.markets.includes(x.iso)&&a.date>=recentStart&&a.date<=dailyAsOf)
 return {iso:x.iso,hs:x.hs,keywordLead:candidates.length>0,onlyExcluded:candidates.length>0&&candidates.every(a=>a.applicability==='out-of-scope'),
    scopeConfirmedSignal:x.byUsage.some(u=>u.daily.trade.coverage>0)}
})
const matchComparison={window:[recentStart,dailyAsOf],cells:comparisonRows.length,keywordLeadCells:comparisonRows.filter(x=>x.keywordLead).length,
 explicitExcludedCells:comparisonRows.filter(x=>x.onlyExcluded).length,conditionalSignalCells:comparisonRows.filter(x=>x.scopeConfirmedSignal).length}
const quotas={candidates:items.length,relations:assessments.length,parsed:cache.length,pending:pending.length,tier2Documents:unique(allTier2),
   tier2Relations:allTier2.length,tier2TighteningDocuments:unique(allTier2.filter(x=>x.direction==='tightening')),
   tier2EasingDocuments:unique(allTier2.filter(x=>x.direction==='easing')),
   downgradedEvidenceRelations:relation(x=>x.evidenceIssue),tier1Documents:0,
   fullDocumentMismatches:mismatches.length,outOfScopeRelations:relation(x=>x.parsed&&x.applicability==='out-of-scope'),
   unknownRelations:relation(x=>x.applicability==='unknown'),recentSignalMarkets:byMarket.filter(x=>x.recentSignalEvents>0).length,
   everTier2Markets:byMarket.filter(x=>x.tier2Documents>0).length,strictScoredMarkets:0}
const sampling={}
for(const [label,criteria] of Object.entries({
 tightening:x=>x.tier===2&&x.direction==='tightening',easing:x=>x.tier===2&&x.direction==='easing',
 unknown:x=>x.applicability==='unknown',irrelevant:x=>x.applicability==='out-of-scope',
 downgrade:x=>x.evidenceIssue
})){
 const seen=new Set()
 sampling[label]=assessments.filter(x=>criteria(x)&&!seen.has(x.id)&&seen.add(x.id)).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,7)
}
const history=[]
for(const score of p2History){
 const relevant=assessments.filter(x=>x.hs===score.product&&x.markets.includes(score.iso))
 const usage=modes[score.product].defaultUsage
 const r=signal(relevant,score.asOf,usage)
 history.push({iso:score.iso,hs:score.product,month:score.month,asOf:score.asOf,usage,strict:score.risk.strict,regulatorySignal:r.trade,
   events:r.qualifiedEvents.map(x=>x.eventId),scope:'archived-replay'})
}
fs.mkdirSync(out,{recursive:true})
write('semantic-cache',{context,quotas,records:cache})
write('review-sample',{context,strata:sampling})
write('pending',{version:db.version,items:pending})
write('markets',marketData)
write('market-status',{monthlyThrough:monitorMonth,monthlyAsOf,dailyAsOf,version:db.version,rows:resultRows})
write('timelines',{dailyAsOf,monthlyAsOf,entries:cache.map(({assessments:as,...x})=>({...x,grades:as.map(a=>({hs:a.hs,tier:a.tier,direction:a.direction,scopeKey:a.scopeKey,stage:a.stage}))}))})
write('risk-history',history)
const publicHealth=Object.fromEntries(['portwatch','gpr'].map(name=>{
 const f=path.join(__dirname,'daily','sources',name+'.json')
 const d=fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):null
 return [name,d?{status:d.status,checkedAt:d.checkedAt??null,through:d.completeMonths?.slice().sort().at(-1)??null,source:d.url??null}:null]
}))
write('source-health',{upstreams:publicHealth,monthlyAsOf,dailyAsOf,wtoVersion:db.version,verifiedCurrent:freshness,
  lastSuccessAt:db.manifest.map(x=>x.utc).sort().at(-1),weekly:'PortWatch',monthly:'GPR',daily:'WTO',policy:'Show as-of date and compare with scheduled cadence at display time'})
write('market-trends',{monthlyThrough:monitorMonth,frames})
write('enterprise-examples',tests)
write('quality',{asOf:dailyAsOf,quotas,byMarket,stress,coverageCaveat:'candidate review is distinct from full regulatory monitoring',
   fixedThreshold:null,sourceVersion:db.version,monthlyAsOf,matchComparison,dataState:{validatedCurrent:freshness,protocolMatches,modelEligibleMonth:monitorMonth},lastWtoSuccessAt:db.manifest.map(x=>x.utc).sort().at(-1),
   coordinateSources:{market:coords.countries.url,port:coords.ports.url}})
write('contract',{schema:'P25-v1',models:{strict:'P2-experiment-1',signal:'P25-tier2-v1'},cutoffs:{dailyAsOf,monthlyAsOf},
   environment:{absoluteRisk:null,reason:'relative history anomaly only'},noFormalAlertThreshold:true,
   markets:p2Markets.map(m=>m.iso),products:modes,weights:{T:.4,L:.4,G:.2},tradeWeights:{S:.5,P:.3,U:.2},
   files:['markets','market-status','timelines','market-trends','risk-history','enterprise-examples','semantic-cache','review-sample','pending','quality','source-health']})
console.log(JSON.stringify(quotas))




