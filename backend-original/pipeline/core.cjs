const assert = require('node:assert/strict')
const {createHash}=require('node:crypto')
const suffix = /\/(?:Add|Rev|Corr)\.\d+$/i
function symbols(text){
  return [...new Set(text.split(',').map(s=>s.trim()).filter(Boolean))].sort().map(official=>{
    let base=official
    while(suffix.test(base))base=base.replace(suffix,'')
    return {official,base,parent:base===official?null:official.replace(suffix,'')}
  })
}
function dateWindows(from,to){
  const windows=[]
  for(let year=Number(from.slice(0,4));year<=Number(to.slice(0,4));year++){
    windows.push([from.slice(0,4)===String(year)?from:year+'-01-01',to.slice(0,4)===String(year)?to:year+'-12-31'])
  }
  return windows
}
const codeValues = values => Array.isArray(values) ? [...new Set(values.map(v=>String(v?.code??'').trim()).filter(Boolean))].sort() : null
const eventId = key=>'wto-'+createHash('sha256').update(key).digest('hex').slice(0,24)
function buildEvents(input,marketMap){
  const docs=new Map(), events=new Map(), marketLinks=new Map(), products=[], versions=[], titles=new Map()
  for(const r of input){
    const id=String(r.id), subject=r.sourceId||r.notifyingMemberCode
    assert(marketMap[subject]?.length,subject)
    if(docs.has(id)){
      assert(docs.get(id).subject===subject && docs.get(id).symbol===r.documentSymbol,'WTO ID has conflicting provenance')
      continue
    }
    const codes = symbols(r.documentSymbol)
    assert(codes.length)
    const key=[...new Set(codes.map(x=>x.base.toUpperCase()))].sort().join(', ')
    const eid=eventId(r.area+'|'+key)
    const document={id,subject,eventId:eid,symbol:r.documentSymbol,date:r.distributionDate.slice(0,10),area:r.area,
      type:r.notificationType,title:r.titlePlain||r.title||null,description:r.descriptionPlain||null,
      product:r.productsFreeTextPlain||r.productsFreeText||null,hs:codeValues(r.hsCodes),ics:codeValues(r.icsCodes),
      entryDate:r.proposedEntryIntoForceDate??null,link:r.linkToNotification||null,rawRef:r.rawRef??null}
    docs.set(id,document)
    if(!events.has(eid))events.set(eid,{id:eid,baseSymbols:key.split(', '),area:r.area,firstSeen:document.date,latestSeen:document.date,rootInWindow:false})
    const event=events.get(eid)
    event.firstSeen=[event.firstSeen,document.date].sort()[0]
    event.latestSeen=[event.latestSeen,document.date].sort()[1]
    event.rootInWindow ||= codes.some(x=>!x.parent)
    for(const market of marketMap[subject]){
      const linkKey=eid+'|'+market+'|'+subject
      marketLinks.set(linkKey,{eventId:eid,market,subject,scope:subject==='U918'?'eu-common':'local'})
    }
    for(const type of ['hs','ics'])for(const code of document[type]||[])products.push({eventId:eid,documentId:id,type,code})
    for(const code of codes)versions.push({eventId:eid,documentId:id,...code,date:document.date})
    const heading=document.title?.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
    if(heading?.length>=65&&heading.split(' ').length>=8&&codes.every(x=>!x.parent)){
      const k=r.area+'|'+heading
      if(!titles.has(k))titles.set(k,new Map())
      titles.get(k).set(eid,id)
    }
  }
  const candidates=[]
  for(const [key,links] of titles)if(links.size>1)candidates.push({eventIds:[...links.keys()],documentIds:[...links.values()],evidence:key.slice(4),method:'identical-long-title',status:'unreviewed'})
  const bySymbol=new Map()
  for(const x of versions){
    if(!bySymbol.has(x.official.toUpperCase()))bySymbol.set(x.official.toUpperCase(),[])
    bySymbol.get(x.official.toUpperCase()).push(x)
  }
  for(const x of versions)x.parentDocumentIds=(bySymbol.get(x.parent?.toUpperCase())||[]).filter(y=>y.date<=x.date).map(y=>y.documentId)
  return {documents:[...docs.values()],events:[...events.values()],markets:[...marketLinks.values()],products,versions,candidates}
}
module.exports={symbols,buildEvents,dateWindows}

