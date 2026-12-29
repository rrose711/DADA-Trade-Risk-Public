const assert=require('node:assert/strict')
function classify(document,query){
  const hs=query.hs||[],ics=query.ics||[],terms=(query.terms||[]).map(x=>x.toLowerCase())
  assert(hs.every(code=>/^\d{2}(?:\d{2}){0,2}$/.test(code)),'Invalid HS query')
  const matches=(document.hs||[]).flatMap(code=>hs.filter(h=>code===h||code.startsWith(h)||h.startsWith(code)).map(h=>({code,query:h,level:code.startsWith(h)?'direct':'broad'})))
  const relatedICS=(document.ics||[]).filter(code=>ics.some(i=>code===i||code.startsWith(i+'.')))
  const text=[document.title,document.product,document.description].filter(Boolean).join(' ').replace(/<[^>]*>/g,' ').toLowerCase()
  const literals=terms.filter(t=>t.trim()&&text.includes(t))
  const grade=matches.some(x=>x.level==='direct')?'direct':matches.length||relatedICS.length||literals.length?'broad':'insufficient'
  return {grade,hs:matches,ics:relatedICS,terms:literals}
}
function exposure(database, query, shares, from, to){
  for(const [iso,share] of Object.entries(shares))assert(database.marketMap&&Object.values(database.marketMap).some(list=>list.includes(iso))&&Number.isFinite(share)&&share>=0)
  assert(Math.abs(Object.values(shares).reduce((a,b)=>a+b,0)-1)<1e-9,'Market shares must sum to 1')
  assert(from>=database.sourceWindow[0]&&to<=database.sourceWindow[1]&&from<=to,'Outside WTO window')
  const joined=new Map()
  for(const doc of database.documents){
    if(doc.date<from||doc.date>to)continue
    const relevant=classify(doc,query)
    if(relevant.grade==='insufficient')continue
    const markets=database.marketMap[doc.subject].filter(iso=>shares[iso]>0)
    if(!markets.length)continue
    if(!joined.has(doc.eventId))joined.set(doc.eventId,{id:doc.eventId,markets:{},evidence:[]})
    const event=joined.get(doc.eventId)
    for(const iso of markets)if(event.markets[iso]!=='direct')event.markets[iso]=relevant.grade
    event.evidence.push({documentId:doc.id,link:doc.link,...relevant,markets})
  }
  return [...joined.values()].map(event=>({...event,matchedShare:Object.keys(event.markets).reduce((sum,iso)=>sum+shares[iso],0)}))
}
module.exports={classify,exposure}

