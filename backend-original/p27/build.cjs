'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {read,pick}=require('../p25/queue.cjs')
const {signal}=require('../p25/product.cjs')
const {enterprise,monitoring,regulatory,covered}=require('../p26/model.cjs')
const fixed=require('../p26/output/monitoring-map.json')
const publicMap=require('../p26/output/public-map.json')
const health=require('../p26/output/quality.json')
const markets=require('../p26/output/markets.json')
const baseBusiness=require('../p26/output/enterprise.json')
const cache=require('../p25/output/semantic-cache.json')
const oldStatus=require('../p25/output/market-status.json')
const review=require('./review.json')
const {pressure,disposition,FREQUENCY,windows}=require('./pressure.cjs')
const {applyReview}=require('./scope.cjs')
const {buildAlerts}=require('./alerts.cjs')
const asOf=fixed.asOf
const latest=windows(asOf)[0]
const db=read(health.sources.version)
assert.equal(oldStatus.version,db.version)
const assessments=new Map(cache.records.map(x=>[x.key,x.assessments]))
const sourceDocs=new Map(db.documents.map(x=>[x.id,x]))
const pool=[]
for(const q of pick(db)){
 const d=sourceDocs.get(q.input.id), cached=assessments.get(q.key)||[]
 for(const {hs} of q.input.matches){
   const a=cached.find(x=>x.hs===hs)
   pool.push({...a,queueKey:q.key,hs,id:d.id,eventId:d.eventId,date:d.date,markets:db.marketMap[d.subject],rawRef:d.rawRef,
    evidenceSource:d.link,parsed:a?.parsed===true&&a.reviewStatus==='ai-semantic'})
 }
}
const publicByIso=new Map(publicMap.latest.map(x=>[x.iso,x]))
const byMarket=new Map(markets.map(x=>[x.iso,x]))
const strictByKey=new Map(fixed.cells.map(x=>[x.iso+'/'+x.hs,x.strict]))
function evaluate(profile){
 const {iso,hs,usage}=profile, base=fixed.cells.find(x=>x.iso===iso&&x.hs===hs)
 assert(base)
 const all=pool.filter(x=>x.hs===hs&&x.markets.includes(iso))
 const adjudicated=applyReview(all,profile,review)
 const subjects=byMarket.get(iso).wtoSources
 const checkCoverage=(from,to)=>covered(db.manifest,subjects,from,to)
 const inWindow=adjudicated.rows.filter(x=>x.date>=latest.from&&x.date<=asOf)
 const currentUnresolved=inWindow.filter(x=>disposition(x,usage)==='unresolved')
 const gates={...base.regulatory.gates,scopeKnown:Boolean(usage),sourceComplete:checkCoverage(windows(asOf).at(-1).from,asOf),
   parsed:health.sources.protocolOK===true&&inWindow.every(x=>x.parsed),resolved:!currentUnresolved.length}
 const opts={covered:checkCoverage,currentEligible:Object.values(gates).every(Boolean)}
 const p=pressure(adjudicated.rows,asOf,usage,opts)
 const retained=adjudicated.rows.filter(x=>!['excluded','non-incremental'].includes(x.reviewDisposition)&&x.parsed&&x.excerptVerified)
 const su=signal(retained,asOf,usage)
 // Retain monitoring S/U, substitute P only when the new pressure gates allow it.
 const regulation=regulatory(gates,{...su,P:p.score})
 const {L,G}=publicByIso.get(iso).components
 const dims={T:regulation.score,L,G}
 const result=monitoring(dims,regulation)
 const severityFlags=Object.entries(dims).filter(([,v])=>Number.isFinite(v)&&v>85).map(([k])=>k)
 const versions=new Map()
 for(const d of db.documents)if(p.events.some(e=>e.id===d.eventId)&&d.date<=asOf){
   if(!versions.has(d.eventId))versions.set(d.eventId,[])
   versions.get(d.eventId).push({id:d.id,official:d.symbol,date:d.date,type:d.type,source:d.link,rawRef:d.rawRef})
 }
 return {iso,hs,usage,answers:profile.answers||{},regulatory:regulation,dimensions:dims,monitoring:result,
   strict:strictByKey.get(iso+'/'+hs),candidateIds:[...new Set(inWindow.filter(x=>disposition(x,usage)!=='excluded').map(x=>x.eventId))],
   alert:{extreme:severityFlags.length>0,dimensions:severityFlags,threshold:85,scoreUnaffected:result.score},
   pressure:{...p,events:p.events.map(e=>({...e,versions:versions.get(e.id)||[]}))},
   sensitivity:{absoluteWeight40:pressure(adjudicated.rows,asOf,usage,{...opts,absoluteWeight:.4}).score,
    absoluteWeight80:pressure(adjudicated.rows,asOf,usage,{...opts,absoluteWeight:.8}).score,
    minNonzero2:pressure(adjudicated.rows,asOf,usage,{...opts,minNonzero:2}).score,
    minNonzero4:pressure(adjudicated.rows,asOf,usage,{...opts,minNonzero:4}).score,
    finalizedOnly:pressure(adjudicated.rows.filter(x=>disposition(x,usage)!=='tightening'||['adopted','active'].includes(x.stage)),asOf,usage,opts).score},
   review:adjudicated.detail,unresolved:currentUnresolved.map(x=>({id:x.id,eventId:x.eventId,source:x.evidenceSource,rawRef:x.rawRef}))}
}
const standard=fixed.cells.map(({iso,hs,usage})=>evaluate({iso,hs,usage}))
assert.equal(standard.length,80)
const ext=[
 {label:'JP unanswered',iso:'JPN',hs:'850760',usage:'power-bank-high-energy-density',answers:{}},
 {label:'JP qualifying unit 400 Wh/L',iso:'JPN',hs:'850760',usage:'power-bank-high-energy-density',answers:{'jp-is-power-bank':true,'jp-cell-energy-density-wh-l':400}},
 {label:'JP unit 399 Wh/L',iso:'JPN',hs:'850760',usage:'power-bank-high-energy-density',answers:{'jp-is-power-bank':true,'jp-cell-energy-density-wh-l':399}},
 {label:'KR unanswered',iso:'KOR',hs:'8415',usage:'air-conditioner-eco-refrigerant-outdoor-unit-room',answers:{}},
 {label:'KR both conditions',iso:'KOR',hs:'8415',usage:'air-conditioner-eco-refrigerant-outdoor-unit-room',answers:{'kr-kc-60335-2-40':true,'kr-eco-refrigerant-outdoor-room':true}},
 {label:'KR installation excluded',iso:'KOR',hs:'8415',usage:'air-conditioner-eco-refrigerant-outdoor-unit-room',answers:{'kr-kc-60335-2-40':true,'kr-eco-refrigerant-outdoor-room':false}},
 {label:'US air conditioner, FCC voluntary scheme not used',iso:'USA',hs:'8415',usage:'domestic-ac',answers:{'usa-fcc-optional-label-participation':false}},
 {label:'US refrigerator, FCC voluntary scheme not used',iso:'USA',hs:'8418',usage:'household-refrigeration',answers:{'usa-fcc-optional-label-participation':false}},
 ...['DEU','FRA','ITA','ESP','NLD','DNK'].map(iso=>({label:'BESS producer/importer only',iso,hs:'8507',usage:'residential-bess',answers:{'eu-producer-importer-only':true}}))
].map(p=>({label:p.label,...evaluate(p)}))
const lookup=new Map(standard.map(r=>[[r.iso,r.hs,r.usage].join('/'),r]))
const specialAnswers=line=>{
 if(line.iso==='JPN'&&line.usage==='power-bank-high-energy-density')return {'jp-is-power-bank':true,'jp-cell-energy-density-wh-l':400}
 if(line.iso==='KOR'&&line.usage==='air-conditioner-eco-refrigerant-outdoor-unit-room')return {'kr-kc-60335-2-40':true,'kr-eco-refrigerant-outdoor-room':true}
 return {}
}
const enterpriseRows=baseBusiness.map(s=>{
 const result=enterprise(s.input,line=>lookup.get([line.iso,line.hs,line.usage].join('/'))||evaluate({...line,answers:specialAnswers(line)}))
 return {id:s.id,input:s.input,p26:{score:s.result.score,known:s.result.known,coverage:s.result.coverage},p27:result,
  note:'Explicit scope answers in JP/KR are simulated enterprise inputs'}
})
function tally(rows,isP27){
 const sum=f=>rows.filter(f).length
 return {cells:rows.length,complete:sum(r=>r.monitoring.score!=null),zero:sum(r=>r.regulatory.zero),
  positiveT:sum(r=>r.regulatory.score>0),insufficient:sum(r=>r.regulatory.score==null),
  observedTightening:sum(r=>r.regulatory.eventIds.length>0),pressure:isP27?sum(r=>r.pressure.score!=null):null,
  pressurePositive:isP27?sum(r=>r.pressure.score>0):null}
}
const dedup=new Map()
for(const r of [...standard,...ext])for(const event of r.pressure.events.filter(e=>e.date>=latest.from)){
 if(!dedup.has(event.id))dedup.set(event.id,{event:event.id,cells:new Set(),market:new Set(),date:event.date})
 const d=dedup.get(event.id)
 d.cells.add(r.iso+'/'+r.hs+'/'+r.usage);d.market.add(r.iso)
}
const cluster=[...dedup.values()].map(d=>({...d,cells:[...d.cells],market:[...d.market],independentValidationUnits:1}))
const comparisons={before:tally(fixed.cells,false),after:tally(standard,true),extended:tally(ext,true),
 byMarket:markets.map(m=>({iso:m.iso,before:tally(fixed.cells.filter(x=>x.iso===m.iso),false),after:tally(standard.filter(x=>x.iso===m.iso),true),
  products:standard.filter(r=>r.iso===m.iso).map(x=>({hs:x.hs,T:x.regulatory.score,P:x.pressure.score,R:x.monitoring.score,known:x.monitoring.known}))})),
 byProduct:Object.keys(fixed.profiles).map(hs=>({hs,before:tally(fixed.cells.filter(x=>x.hs===hs),false),after:tally(standard.filter(x=>x.hs===hs),true)})),
 sharedEvents:cluster}
const configurations=[
 {id:'all-zero',past:[0,0,0,0,0,0,0,0],current:1},
 {id:'single-nonzero',past:[0,0,0,0,0,0,0,1],current:1},
 {id:'tied-positive',past:[0,0,0,1,1,1,1,1],current:1},
 {id:'varied',past:[0,0,0,1,1,2,2,3],current:2}
].map(({id,past,current})=>{
 const sequence=[current,...past]
 const rows=windows(asOf).flatMap((w,i)=>Array.from({length:sequence[i]},(_,j)=>({id:i+'-'+j,eventId:i+'-'+j,date:w.to,
    parsed:true,excerptVerified:true,tier:2,applicability:'in-scope',direction:'tightening',stage:'draft',scopeKey:'fixture'})))
 const options={covered:()=>true}
 return {id,past,current,primary:pressure(rows,asOf,'fixture',options),ratio40:pressure(rows,asOf,'fixture',{...options,absoluteWeight:.4}).score,
  ratio80:pressure(rows,asOf,'fixture',{...options,absoluteWeight:.8}).score}
})
const historicalAlerts=buildAlerts(publicMap.history)
const alertData={...historicalAlerts,latestEffective:buildAlerts(publicMap.latest.map(x=>({iso:x.iso,month:x.month,...x.components}))).latestAlerts,
 productScopesLatest:standard.filter(x=>x.alert.extreme).map(x=>({iso:x.iso,hs:x.hs,usage:x.usage,...x.alert}))}
const bundle={contract:{schema:'DADA-P27-experiment-v1',dailyThrough:asOf,environmentMonth:fixed.environmentAsOf,
  marketKey:'iso',productKeys:['hs','usage'],pressure:{frequency:FREQUENCY,absoluteWeight:.6,historyWeight:.4,windows:9,days:90,
  nonzeroMinimum:3,availability:'scope-specific chronological WTO archive replay, no historical vintage claim'},
  maxAlert:{threshold:85,operator:'>',doesNotChangeScore:true},strictSource:'../../p26/output/monitoring-map.json',
  sourceVersion:db.version,files:['standard','extended','enterprise','comparison','alert-validation','pressure-sensitivity','review']},
  standard,extended:ext,enterprise:enterpriseRows,comparison:comparisons,'alert-validation':alertData,
  'pressure-sensitivity':{fixtures:configurations,kind:'synthetic diagnostics, excluded from real coverage'},review}
const out=path.join(__dirname,'output')
fs.mkdirSync(out,{recursive:true})
for(const [k,v] of Object.entries(bundle)){
 const file=path.join(out,k+'.json')
 fs.writeFileSync(file+'.tmp',JSON.stringify(v,null,2));fs.renameSync(file+'.tmp',file)
}
console.log(JSON.stringify({p26:comparisons.before,p27:comparisons.after,extended:comparisons.extended,clusters:cluster.length}))


