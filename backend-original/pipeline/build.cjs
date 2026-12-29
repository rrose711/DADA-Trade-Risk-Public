const memberList=require("../eping/WTOlab/members.json")
const selectedPorts=require("../market-check/selected.json")
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {buildEvents}=require('./core.cjs')
const base=__dirname
const snapshotRoot=process.env.DADA_SNAPSHOT_DIR||path.join(base,"snapshots")
const historical='raw/history-20261219/2024-01-01_2026-11-30'
const [version='baseline-20261219-v2',...additional]=process.argv.slice(2)
const read=file=>JSON.parse(fs.readFileSync(file))
function atomic(file,data){
  const tmp=file+'.'+process.pid+'.tmp'
  fs.writeFileSync(tmp,JSON.stringify(data))
  fs.renameSync(tmp,file)
}
function active(){
  const current=read(path.join(snapshotRoot,'current.json'))
  for(const item of current){
    try {
      const file=path.join(snapshotRoot,item.version,'database.json')
      const bytes=fs.readFileSync(file)
      if(createHash('sha256').update(bytes).digest('hex')===item.hash)return JSON.parse(bytes)
    }catch(error){console.error('Snapshot unavailable',item.version,error.code||error.name)}
  }
  throw Error('No valid snapshot')
}
function build(){
  assert(/^[a-z0-9-]+$/.test(version))
  const coverage=read(process.env.DADA_COVERAGE_FILE||path.join(base,'../market-check/wto20-20261219/coverage.json'))
  const marketMap={}, rowsBySubject=new Map(), manifest=[]
  for(const m of coverage.summaries)for(const id of m.sourceIds)(marketMap[id]??=[]).push(m.iso)
  const sourceIds=Object.keys(marketMap).sort()
  let lastDay=null
  for(const window of [historical,...additional]){
    assert(/^raw\/[a-z0-9-]+\/\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}$/.test(window))
    const dir=path.join(base,window)
    const summaries=read(path.join(dir,'manifest.json'))
    assert.deepEqual(summaries.map(x=>x.id).sort(),sourceIds)
    const {from,to}=summaries[0]
    assert.equal(window.split('/').at(-1),from+'_'+to)
    if(window===historical)assert.deepEqual([from,to],[coverage.scope.from,coverage.scope.to])
    if(lastDay)assert(from<=new Date(Date.parse(lastDay)+86400000).toISOString().slice(0,10)&&to>=lastDay,'Invalid incremental window')
    lastDay=to
    for(const {id,member,from:start,to:end,pages,total,utc} of summaries){
      assert.equal(member,memberList.find(x=>x.value===id)?.text)
      assert(start===from&&end===to&&Number.isInteger(total)&&total>=0&&pages===Math.max(1,Math.ceil(total/100)))
      const incoming=new Map()
      for(let page=1;page<=pages;page++){
        const relative=window+'/'+id+'/page-'+page+'.json'
        const raw=read(path.join(base,relative))
        const query=new URL(raw.url)
        assert.equal(query.origin+query.pathname,'https://api.wto.org/eping/notifications/search')
        for(const [key,expected] of Object.entries({language:1,countryIds:id,distributionDateFrom:from,distributionDateTo:to,page,pageSize:100}))assert.equal(query.searchParams.get(key),String(expected))
        assert.equal(raw.data.totalCount,total)
        assert.equal(raw.data.currentPage,page)
        assert.equal(raw.data.items.length,Math.max(0,Math.min(100,total-(page-1)*100)))
        for(const row of raw.data.items){
          const date=row.distributionDate?.slice(0,10), identifier=String(row.id)
          assert(row.notifyingMember===member&&row.notifyingMemberCode===id&&date>=from&&date<=to&&row.id!=null&&!incoming.has(identifier))
          incoming.set(identifier,{...row,sourceId:id,rawRef:relative})
        }
      }
      assert.equal(incoming.size,total)
      if(window===historical){
        const prior=read(path.join(base,'../market-check',coverage.sources[id].file))
        assert.deepEqual([...incoming.keys()].sort(),prior.rows.map(r=>r.id).sort(),id+' differs from the verified archive')
      }
      const retained=(rowsBySubject.get(id)||[]).filter(r=>{
        const date=r.distributionDate.slice(0,10)
        return (date<from||date>to)&&!incoming.has(String(r.id))
      })
      rowsBySubject.set(id,[...retained,...incoming.values()])
      manifest.push({id,from,to,utc,total,pages,rawDirectory:window+'/'+id})
    }
  }
  const data=buildEvents([...rowsBySubject.values()].flat(),marketMap)
  const monthly=[]
  const slices=new Map(coverage.marketMonths.map(r=>[r.iso+r.month,r]))
  const buckets=new Map()
  for(const doc of data.documents){
    for(const iso of marketMap[doc.subject]){
      const key=iso+doc.date.slice(0,7), b=buckets.get(key)||{local:new Set(),common:new Set()}
      b[doc.subject==='U918'?'common':'local'].add(doc.eventId)
      buckets.set(key,b)
    }
  }
  for(const market of coverage.summaries){
    for(let t=Date.parse(coverage.scope.from);t<=Date.parse(lastDay);){
      const date=new Date(t),month=date.toISOString().slice(0,7),next=Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1)
      const prior=slices.get(market.iso+month), group=buckets.get(market.iso+month)
      const full=next-86400000<=Date.parse(lastDay)
      monthly.push({month,iso:market.iso,portId:selectedPorts.find(p=>p.ISO3===market.iso&&p.portname===market.port)?.portid??null,port:market.port,
        containerCalls:prior?.portCalls??null,containerImportTons:prior?.portTons??null,gprPct:prior?.gpr??null,
        wtoCompleteMonth:full,localEventIds:[...(group?.local||[])].sort(),euEventIds:[...(group?.common||[])].sort()})
      t=next
    }
  }
  const quality={documents:data.documents.length,events:data.events.length,versionRows:data.versions.length,
    eventsWithoutRoot:data.events.filter(e=>!e.rootInWindow).length,marketLinks:data.markets.length,productLinks:data.products.length,
    crossNumberCandidates:data.candidates.length,marketMonths:monthly.length,
    missingPortMonths:monthly.filter(m=>m.containerCalls==null||m.containerImportTons==null).length,
    missingGprMonths:monthly.filter(m=>m.gprPct==null).length,
    bySubject:Object.fromEntries(sourceIds.map(id=>{
      const docs=data.documents.filter(x=>x.subject===id)
      return [id,{total:docs.length,sps:docs.filter(x=>x.area==='SPS').length,tbt:docs.filter(x=>x.area==='TBT').length,
        hsReadable:docs.filter(x=>x.hs!=null).length,hsPresent:docs.filter(x=>x.hs?.length).length,
        icsReadable:docs.filter(x=>x.ics!=null).length,icsPresent:docs.filter(x=>x.ics?.length).length}]
    }))}
  const root=snapshotRoot,dir=path.join(root,version)
  const database={schema:1,version,sourceWindow:[coverage.scope.from,lastDay],manifest,marketMap,quality,monthly,...data}
  fs.mkdirSync(dir,{recursive:true})
  const file=path.join(dir,'database.json')
  const encoded=JSON.stringify(database)
  if(fs.existsSync(file))assert.equal(fs.readFileSync(file,'utf8')===encoded,true,'Version already exists with different content')
  else atomic(file,database)
  const hash=createHash('sha256').update(encoded).digest('hex')
  const pointer=path.join(root,'current.json'),history=fs.existsSync(pointer)?read(pointer):[]
  const entry={version,hash}
  const others=history.filter(x=>x.version!==version)
  const last=history.length?active():null
  const latest=last&&last.sourceWindow[1]>lastDay
  atomic(pointer,latest?[...others,entry]:[entry,...others])
  console.log(JSON.stringify(quality))
}
try{
    if(version==='--status'){
    const d=active()
    console.log(JSON.stringify({version:d.version,sourceWindow:d.sourceWindow,quality:d.quality}))
  }else if(version==='--windows')console.log(JSON.stringify([...new Set(active().manifest.map(x=>x.rawDirectory.split('/').slice(0,-1).join('/')))].slice(1)))
  else build()
}catch(error){console.error(error.message);process.exitCode=1}



