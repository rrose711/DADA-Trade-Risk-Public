'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {pick,read}=require('../p25/queue.cjs')
const {signal}=require('../p25/product.cjs')
const {regulatory,heat,grades,covered,monitoring,enterprise}=require('./model.cjs')
const markets=require('../p25/output/markets.json')
const {frames}=require('../p25/output/market-trends.json')
const status=require('../p25/output/market-status.json')
const source=require('../p25/output/source-health.json')
const cache=require('../p25/output/semantic-cache.json')
const contract=require('../p25/output/contract.json')
const daily=require('../p25/daily/health.json')
const scenarios=require('../p25/output/enterprise-examples.json')
const {modes}=require('../p25/product.cjs')
const protocol=require('../p25/review-protocol.json')
const db=read(status.version)
const DAY=86400000
const auditDate=status.dailyAsOf, monthly=status.monthlyThrough
const shift=(date,n)=>new Date(Date.parse(date)+n*DAY).toISOString().slice(0,10)
const scanStart=shift(auditDate,-89)
const clock=Date.parse(process.argv[2]||new Date().toISOString())
assert(Number.isFinite(clock),'Invalid evaluation clock')
assert.equal(db.sourceWindow[1],auditDate)
assert.equal(status.version,source.wtoVersion)
assert.equal(db.version,daily.version)
const policy={wtoAgeDays:2,portwatchCheckDays:14,gprCheckDays:45,recentWindowDays:90,
  temporalSupport:'Latest WTO date plus latest common complete month',
  warningGrades:[70,80,90],priorMonths:12,minPriorMonths:6}
const freshness=(iso,maxDays)=>{
 const t=Date.parse(iso)
 return Number.isFinite(t)&&t<=clock&&clock-t<=maxDays*DAY
}
const wtoFresh=source.verifiedCurrent&&daily.status==='ok'&&freshness(source.lastSuccessAt,policy.wtoAgeDays)&&
  shift(auditDate,policy.wtoAgeDays)>=new Date(clock).toISOString().slice(0,10)
const currentUpstream=name=>{
 const r=source.upstreams[name]
 return r?.status==='ok'&&r.through>=monthly&&freshness(r.checkedAt,policy[name+'CheckDays'])
}
const portFresh=currentUpstream('portwatch'),gprFresh=currentUpstream('gpr')
const acceptedProfiles={
 '8415':'domestic-ac','8418':'household-refrigeration','8507':'residential-bess','850760':'portable-li-ion'
}
const queue=pick(db)
const reviewByKey=new Map(cache.records.map(r=>[r.key,r]))
const signature=createHash('sha256').update(JSON.stringify(modes)).digest('hex')
const protocolOK=signature===protocol.scopeHash&&cache.context.productScope===protocol.productScope&&cache.context.method===protocol.method
const sourceById=new Map(db.documents.map(d=>[d.id,d]))
const pool=[]
for(const q of queue){
 const r=protocolOK?reviewByKey.get(q.key):null
 const d=sourceById.get(q.input.id)
 for(const m of q.input.matches){
   const x=r?.assessments.find(a=>a.hs===m.hs)
   pool.push({...x,hs:m.hs,date:d.date,id:d.id,eventId:d.eventId,markets:db.marketMap[d.subject],
     parsed:x?.parsed===true&&x?.reviewStatus==='ai-semantic',
     excerptVerified:x?.excerptVerified===true,source:d.link,rawRef:d.rawRef})
 }
}
function isExcluded(e){
 return e.parsed&&e.excerptVerified&&e.applicability==='out-of-scope'&&Boolean(e.rationale)
}
function isResolved(e,usage){
 if(isExcluded(e))return true
 return e.parsed&&e.excerptVerified&&e.tier<=2&&e.scopeKey===usage&&
   ['in-scope','conditional'].includes(e.applicability)&&['tightening','easing','unchanged'].includes(e.direction)
}
function setFor(iso,hs){
 return pool.filter(x=>x.hs===hs&&x.markets.includes(iso)&&x.date<=auditDate)
}
const annual=[], current=[]
for(const market of markets){
 const frame=frames.find(x=>x.iso===market.iso)
 const points=frame.segments.flatMap(x=>x.points)
 for(const [i,row] of points.entries()){
   const value=heat(row.L,row.G)
   const components={L:row.L,G:row.G}
   const prior=points.slice(Math.max(0,i-policy.priorMonths),i).map(x=>heat(x.L,x.G))
   const scores={month:row.month,iso:market.iso,...row,environment:value,grades:Object.fromEntries(policy.warningGrades.map(k=>[k,grades(value,prior,components,k)]))}
   annual.push(scores)
   if(row.month===monthly){
     const effective={L:portFresh?row.L:null,G:gprFresh?row.G:null}
     const latest=heat(effective.L,effective.G)
     current.push({...scores,rawEnvironment:value,environment:latest,components:effective,
       grades:Object.fromEntries(policy.warningGrades.map(k=>[k,grades(latest,prior,effective,k)])),
       causes:[...(!portFresh?['PORTWATCH_CHECK_STALE']:[]),...(!gprFresh?['GPR_CHECK_STALE']:[]),
         ...(row.independentPortGroups===1?['PORT_INDICATORS_DEPENDENT']:[])]})
   }
 }
}
assert.equal(current.length,20)
const lookup=new Map(current.map(x=>[x.iso,x]))
function makeCell(iso,hs,usage){
 const market=markets.find(m=>m.iso===iso)
 assert(market&&modes[hs]?.usages.includes(usage))
 const scopeKnown=Object.hasOwn(acceptedProfiles,hs)&&modes[hs].usages.includes(usage)
 const inputs=setFor(iso,hs)
 const window=inputs.filter(x=>x.date>=scanStart)
 const confirmedSignal=inputs.filter(x=>x.parsed&&x.excerptVerified&&x.tier<=2)
 const facts=signal(confirmedSignal,auditDate,usage)
 const unresolved=window.filter(x=>!isResolved(x,usage))
 const eligible=market.wtoSources.every(id=>db.manifest.some(r=>r.id===id&&r.from<=auditDate&&r.to>=auditDate&&freshness(r.utc,policy.wtoAgeDays)))
 const checks={sourceComplete:covered(db.manifest,market.wtoSources,scanStart,auditDate),
   scopeKnown,parsed:protocolOK&&window.every(x=>x.parsed),resolved:unresolved.length===0,fresh:wtoFresh&&eligible}
 const reg=regulatory(checks,facts)
 const dims={T:reg.score,...lookup.get(iso).components}
 const historical=status.rows.find(r=>r.iso===iso&&r.hs===hs)
 const score=monitoring(dims,reg)
 return {iso,hs,usage,dimensions:dims,strict:historical.strict,regulatory:reg,monitoring:score,
   counts:{candidates:new Set(window.map(x=>x.id)).size,excluded:new Set(window.filter(isExcluded).map(x=>x.id)).size,
     unresolved:new Set(unresolved.map(x=>x.id)).size,parsed:new Set(window.filter(x=>x.parsed).map(x=>x.id)).size},
   unresolved:unresolved.map(x=>({id:x.id,eventId:x.eventId,source:x.source,rawRef:x.rawRef})),
   candidateIds:[...new Set(window.filter(x=>!isExcluded(x)).map(x=>x.eventId))],
   candidateDocuments:window.map(x=>({id:x.id,eventId:x.eventId,source:x.source,rawRef:x.rawRef,tier:x.tier??null,
    direction:x.direction??null,applicability:x.applicability??null})),
   environmentContext:{value:lookup.get(iso).environment,grades:lookup.get(iso).grades},
   scoringReasons:[...reg.gaps,...(dims.L==null?['LOGISTICS_UNAVAILABLE']:[]),...(dims.G==null?['GPR_UNAVAILABLE']:[])],
   grades:Object.fromEntries(policy.warningGrades.map(k=>[k,{...grades(score.score,[],dims,k),priorReason:'NO_POINT_IN_TIME_SCOPE_AUDIT_HISTORY'}]))}
}
const cells=markets.flatMap(m=>Object.entries(acceptedProfiles).map(([hs,usage])=>makeCell(m.iso,hs,usage)))
const registry=new Map(cells.map(x=>[x.iso+'/'+x.hs+'/'+x.usage,x]))
const comparison=scenarios.map(s=>({id:s.id,description:s.description,input:s.lines,
  result:enterprise(s.lines,line=>registry.get([line.iso,line.hs,line.usage].join('/'))||makeCell(line.iso,line.hs,line.usage))}))
function counts(rows,get){
 const d={}
 for(const r of rows){const key=get(r)??'missing';d[key]=(d[key]||0)+1}
 return d
}
function gradeSummary(rows){
 return Object.fromEntries(policy.warningGrades.map(k=>[k,{
  A:counts(rows,r=>r.grades[k].A),B:counts(rows,r=>r.grades[k].B),C:counts(rows,r=>r.grades[k].C),
  severe:rows.filter(r=>r.grades[k].severe.length).map(r=>({iso:r.iso,hs:r.hs,dimensions:r.grades[k].severe})),
  masked:rows.filter(r=>r.grades[k].masked).map(r=>({iso:r.iso,hs:r.hs,dimensions:r.grades[k].severe}))
 }]))
}
const clustered=new Map()
for(const c of cells)for(const id of c.regulatory.eventIds){
 if(!clustered.has(id))clustered.set(id,[])
 clustered.get(id).push(c.iso+'/'+c.hs)
}
const distributions={marketLatest:gradeSummary(current),marketHistory:Object.fromEntries([...new Set(annual.map(r=>r.month))].map(m=>[m,gradeSummary(annual.filter(r=>r.month===m))])),
  enterpriseCells:gradeSummary(cells),sharedEventClusters:[...clustered].map(([event,cells])=>({event,cells,independentValidationUnits:1}))}
const quality={publicWithValue:current.filter(x=>x.environment!=null).length,historicalPublicValues:annual.filter(x=>x.environment!=null).length,
 totalCells:80,monitorScore:cells.filter(x=>x.monitoring.score!=null).length,
 zero:cells.filter(x=>x.regulatory.zero).length,insufficient:cells.filter(x=>x.regulatory.score==null).length,
 positiveIncomplete:cells.filter(x=>x.regulatory.score==null&&x.regulatory.eventIds.length>0).length,
 reference:cells.filter(x=>x.monitoring.reference!=null).length,
 strict:cells.filter(x=>x.strict.strict!=null).length,reasons:counts(cells.filter(x=>x.monitoring.score==null).flatMap(x=>x.scoringReasons),x=>x),
 sources:{version:db.version,wtoFresh,portFresh,gprFresh,protocolOK,scanStart,auditDate,month:monthly,
  lastWtoSuccessAt:source.lastSuccessAt,portwatch:source.upstreams.portwatch,gpr:source.upstreams.gpr}}
assert.equal(cells.length,80)
const files={markets,'public-map':{asOf:status.monthlyAsOf,latest:current,history:annual},
 'monitoring-map':{asOf:auditDate,environmentAsOf:status.monthlyAsOf,cells,profiles:acceptedProfiles},
 enterprise:comparison,quality,'grading-experiments':distributions,
 contract:{schema:'P26-v1',models:{regulatoryStrict:'P2 strict',monitoring:'P26-C',public:'historical-environment-volatility'},
  policies:policy,monthly:status.monthlyAsOf,daily:auditDate,policyZero:'Window-scope signal only; historical market access remains unverified',
  scoreSemantics:'Full monitoring score only when T/L/G available; optional reference includes partial known T components by weight',
  sourceRefs:{events:'../../p25/output/semantic-cache.json',readiness:'../../p25/output/source-health.json',
    historicStrictAndSignals:'../../p25/output/risk-history.json'},files:['markets','public-map','monitoring-map','enterprise','quality','grading-experiments']}}
const output=path.join(__dirname,'output')
fs.mkdirSync(output,{recursive:true})
for(const [k,v] of Object.entries(files)){
 const file=path.join(output,k+'.json'),tmp=file+'.tmp'
 fs.writeFileSync(tmp,JSON.stringify(v,null,2))
 fs.renameSync(tmp,file)
}
console.log(JSON.stringify(quality))

