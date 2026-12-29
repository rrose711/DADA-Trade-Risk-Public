'use strict'
const assert=require('node:assert/strict')
const day=86400000
const privateText=/待解析|待核|待复|候选|未确认|尚未|待签|未签|待查|初读|工作台|待处理/
function windowFor(cutoff){
 const end=Date.parse(cutoff+'T00:00:00Z')
 assert(Number.isFinite(end)&&new Date(end).toISOString().slice(0,10)===cutoff,'Invalid WTO cutoff')
 return new Date(end-29*day).toISOString().slice(0,10)
}
function separate(raw,queue=[]){
 const end=raw.through.wto,start=windowFor(end)
 const products=new Map(queue.map(q=>[q.input.id,q.input.product]))
 const merged=new Map()
 for(const n of raw.notices){
  if(n.note||privateText.test(n.initialNote)||privateText.test(n.title)||!n.symbol||!n.title||!n.event||!n.id||!n.markets?.length)continue
  if(!/^https:\/\/([\w-]+\.)*wto\.org\//i.test(n.source))continue
  windowFor(n.date)
  if(n.date>end)continue
  const matches=n.matches.filter(m=>m.applicability==='out-of-scope'&&[1,2,3].includes(m.tier)||
   m.applicability==='in-scope'&&[1,2].includes(m.tier)&&['tightening','easing','unchanged'].includes(m.direction))
  if(!matches.length)continue
  const {id,event,date,markets,symbol,subject,title,source,officialHs}=n
  const product=products.get(id)
  const scope=typeof product==='string'&&!privateText.test(product)&&product.trim()||title
  const doc=merged.get(id)??{id,event,date,markets:[...new Set(markets)],symbol,subject,title,source,scope,officialHs,matches:[]}
  for(const field of ['event','date','symbol','title','source'])assert.equal(doc[field],n[field],'Conflicting policy versions '+id)
  for(const {hs,tier,applicability,direction} of matches){
   const item={hs,tier,applicability,direction},prior=doc.matches.find(m=>m.hs===hs)
   if(prior)assert.deepEqual(prior,item)
   else doc.matches.push(item)
  }
  merged.set(id,doc)
 }
 const archive=[...merged.values()].sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id))
 // The event lane starts from the model's actual scoring links, never the news window or keyword matches.
 const events=new Map()
 for(const row of [...raw.standard,...raw.extended]){
  if(row.regulatory.classification!=='scored-tightening')continue
  for(const id of new Set(row.regulatory.eventIds)){
   const sources=archive.filter(n=>n.event===id&&n.markets.includes(row.iso)&&n.matches.some(m=>m.hs===row.hs&&m.applicability==='in-scope'&&m.direction==='tightening'))
   if(!sources.length)continue
   const event=events.get(id)??{id,links:[],documents:[]}
   const link={iso:row.iso,hs:row.hs,usage:row.usage,label:row.label}
   if(!event.links.some(x=>x.iso===row.iso&&x.hs===row.hs&&x.usage===row.usage&&x.label===row.label))event.links.push(link)
   for(const n of sources)if(!event.documents.includes(n.id))event.documents.push(n.id)
   events.set(id,event)
  }
 }
 return {news:archive.filter(n=>n.date>=start),events:[...events.values()]}
}
function eventShares(events,parts){
 const out=[]
 for(const event of events){
  const affected=parts.filter(p=>p.row?.regulatory.eventIds.includes(event.id)&&event.links.some(x=>
   x.iso===p.iso&&x.hs===p.hs&&x.usage===p.row.usage&&x.label===p.row.label))
  if(affected.length)out.push({id:event.id,share:affected.reduce((s,p)=>s+p.weight,0),markets:[...new Set(affected.map(p=>p.iso))]})
 }
 return out
}
function newsPanel(){
 const cutoff=data.through.wto
 const start=new Date(Date.parse(cutoff)-29*86400000).toISOString().slice(0,10)
 const lines=state.report?.parts.filter(p=>p.established)??[]
 const related=new Set(lines.map(p=>p.iso))
 const hsList=[...new Set(lines.map(p=>p.hs))]
 const selected=hsList.length===1?hsList[0]:state.profile?.hs||''
 const business=hsList.length>1?[['business','经营商品']]:[]
 mod('行业资讯','WTO ePing · '+start+' 至 '+cutoff+' · 近 30 天',
  '<div class="modal-tools"><button id="news-tab" class="primary">行业资讯</button><button id="scored-tab" class="outline">计分事件</button></div>'+
  '<div class="modal-tools"><label>品类<select id="news-hs">'+options([["","全部品类"],...business,...productOptions],business.length?'business':selected)+'</select></label>'+
  '<label>市场<select id="news-market">'+options([["","全部市场"],...marketOptions],'')+'</select></label></div><div id="news-results" class="decision-list"></div>')
 let scored=false
 function refresh(){
  const hs=$('news-hs').value,iso=$('news-market').value
  const include=code=>!hs||(hs==='business'?hsList.includes(code):hs===code)
  const rows=data.news.filter(n=>(!iso||n.markets.includes(iso))&&n.matches.some(m=>include(m.hs)))
  const events=data.events.filter(e=>e.links.some(l=>(!iso||l.iso===iso)&&include(l.hs)))
  $('news-tab').className=scored?'outline':'primary'
  $('scored-tab').className=scored?'primary':'outline'
  $('panel-content').querySelector('.modal-head p').textContent=scored?'标准用途与细分用途 · 截至 '+cutoff+' · 按模型观察窗口去重':'WTO ePing · '+start+' 至 '+cutoff+' · 近 30 天'
  if(scored){
   $('news-results').innerHTML=events.length?'<p class="support">'+events.length+' 个计分事件 · 同一事件跨市场及商品去重</p>'+events.map(e=>{
    const documents=e.documents.map(id=>data.notices.find(n=>n.id===id)).filter(Boolean)
    const tags=[...new Set(e.links.filter(l=>(!iso||l.iso===iso)&&include(l.hs)).map(l=>market(l.iso).name+' · '+products[l.hs]))]
    return '<article class="notice-row"><header>'+H(tags.join(' / '))+'</header>'+documents.map(n=>'<a target="_blank" rel="noopener noreferrer" href="'+H(n.source)+'">'+H(n.symbol)+' · '+H(n.date)+' ↗</a>').join('<br>')+'</article>'
   }).join(''):'<p class="empty">本包未收录符合筛选的计分事件。</p>'
   return
  }
  $('news-results').innerHTML=rows.length?'<p class="support">'+rows.length+' 份行业通报 · 同一文件跨品类仅列一次，收录本身不改变经营分。</p>'+rows.map(n=>{
   const relation=!related.size?'':n.markets.some(iso=>related.has(iso))?' · 涉及经营市场':' · 经营市场以外'
   const tags=n.matches.filter(m=>include(m.hs)).map(m=>products[m.hs]+' '+m.hs+(m.applicability==='out-of-scope'?'（不适用标准用途）':''))
   return '<article class="notice-row" data-doc="'+H(n.id)+'"><header><strong>'+H(n.symbol)+'</strong><span>'+H(n.date)+'</span><span>'+H(n.markets.map(k=>market(k).name).join('、')+relation)+'</span></header><h3>'+H(n.title)+'</h3><p>'+H(tags.join(' / '))+'</p><p>原文范围 · '+H(n.scope)+'</p><a href="'+H(n.source)+'" target="_blank" rel="noopener noreferrer">查看 WTO 原文 ↗</a></article>'
  }).join(''):'<p class="empty">本包未收录符合筛选的行业通报。</p>'
 }
 $('news-tab').onclick=()=>{scored=false;refresh()}
 $('scored-tab').onclick=()=>{scored=true;refresh()}
 $('news-hs').onchange=$('news-market').onchange=refresh
 refresh()
}
function attach(html){
 const replace=(a,b)=>{
  assert.equal(html.split(a).length,2,'P0-06 anchor '+a)
  html=html.replace(a,()=>b)
 }
 replace('data-nav="notices">监管动态','data-nav="notices">行业资讯')
 replace('function openNotices(',newsPanel.toString()+'\n'+eventShares.toString()+'\nfunction openNotices(')
 replace("if(d.nav==='notices')openNotices()","if(d.nav==='notices')newsPanel()")
 // Business coverage uses each line once. Documents never enter the model as events.
 replace('for(const id of new Set(row?.candidateIds||[]))','for(const id of new Set(row?.regulatory.eventIds||[]))')
 replace('const r=state.report',"const r=state.report&&{...state.report,events:eventShares(data.events,state.report.parts)}")
 replace('const linked=parts.filter(p=>p.row?.candidateIds?.length)','const linked=parts.filter(p=>eventShares(data.events,[p]).length)')
 replace('个唯一监管事件','个唯一计分事件')
 replace('通报涉及的业务占比','计分事件关联的业务占比')
 replace('通报涉及的业务金额约','计分事件关联的业务金额约')
 replace('const n=data.notices.find(x=>x.event===e.id);',"const n=data.notices.find(x=>data.events.find(v=>v.id===e.id)?.documents.includes(x.id));")
 for(const key of ['a','b']){
  const target='const '+key+'=new Set(regulatoryRows('+(key==='a'?'m':'n')+'.iso,state.profile?.hs).flatMap(x=>x.candidateIds))'
  replace(target,'const '+key+'=new Set(data.events.filter(e=>e.links.some(l=>l.iso==='+(key==='a'?'m':'n')+'.iso&&(!state.profile?.hs||l.hs===state.profile.hs))).map(e=>e.id))')
 }
 replace('监管事件：共 ','计分事件：共 ')
 return html
}
module.exports={separate,attach,eventShares}
