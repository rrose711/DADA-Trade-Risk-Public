'use strict'
// Local P3.5.1 adapter. Keep the standalone P3.5 sample and all previous HTML unchanged.
function attach(html){
 function patch(a,b){if(html.split(a).length!==2)throw Error('anchor '+a);html=html.replace(a,()=>b)}
const start=html.indexOf("state.company=",html.indexOf('function openBusiness('))
if(start<0||html.indexOf('}else if(!state.matrix',start)<=start)throw Error('Missing sample input anchor')
patch(html.slice(start,html.indexOf('}else if(!state.matrix',start)),`state.company='海尔智家 · 模拟业务，非实际经营数据';state.method='share';state.annual=null
 state.matrix=[newLine('DEU','8415',40),newLine('GBR','8418',15),newLine('VNM','8415',20),newLine('JPN','8415',15),newLine('JPN','8418',10)]
 `)
patch('function openReport(){',riskDocument.toString()+'\nfunction openReport(){')
patch("'<div class=\"report\">'+overview(r)+",`'<div class="report">'+(r.current?'<button class="primary" data-full-report>查看风险报告 · 保存 PDF ↗</button>':'')+overview(r)+`)
patch("if('run'in d){",`if('fullReport'in d){
 const file=new Blob([riskDocument(state.report,data,products)],{type:'text/html;charset=utf-8'})
 const url=URL.createObjectURL(file)
 const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);return
 }
 if('run'in d){`)

patch("const version=data.through.monthly+", "const version='批次 '+data.sourceMetadata.batchId+' · '+data.through.monthly+")
patch("else insight.innerHTML=details()",` else insight.innerHTML=details()
 if(state.iso){
  const tag=document.createElement('small')
  tag.className='market-batch'
  tag.textContent='批次 '+data.sourceMetadata.batchId+' · 月度 '+data.through.monthly+' · WTO '+data.through.wto
  insight.appendChild(tag)
 }`)
return html
}
module.exports={attach,riskDocument}
function riskDocument(report,data,products){
 const r=report.current,parts=r.parts,esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 const sum=(a,f)=>a.reduce((s,p)=>s+f(p),0),num=x=>Number.isFinite(x)?x.toFixed(2):'资料不足',pct=x=>Number.isFinite(x)?num(x*100)+'%':'缺测'
 const markets=new Map(data.markets.map(m=>[m.iso,m])),last=m=>m.months.at(-1)
 function group(k){
 return [...new Set(parts.map(p=>p[k]))].map(id=>{
 const a=parts.filter(p=>p[k]===id),w=sum(a,p=>p.weight)
 const points=a.every(p=>Number.isFinite(p.model.score))?sum(a,p=>p.weight*p.model.score):null
 return {id,a,w,points}
 }).sort((a,b)=>b.w-a.w)}
 const countries=group('iso'),goods=group('hs'),own=countries.map(x=>markets.get(x.id))
 const scores=data.markets.map(m=>last(m).environment).filter(Number.isFinite).sort((a,b)=>a-b)
 const median=scores.length?(scores[Math.floor((scores.length-1)/2)]+scores[Math.floor(scores.length/2)])/2:null
 const section=(n,title,body)=>'<section><small>D A D A　 /　 '+n+'</small><h2>'+title+'</h2>'+body+'</section>'
 const bar=(name,v,label,other='')=>'<div class="row"><b>'+esc(name)+'</b><div><em><i style="width:'+Math.max(0,Math.min(100,v||0))+'%"></i></em>'+other+'</div><strong>'+label+'</strong></div>'
 const trend=(m,k)=>{
 const a=m.months.slice(-12).map(t=>t[k]),vs=a.filter(Number.isFinite)
 if(vs.length<2)return '序列不足'
 const min=Math.min(0,...vs),max=Math.max(0,...vs),y=v=>8+54*(max-v)/(max-min||1)
 return '<svg viewBox="0 0 300 70"><path stroke="#b9cac6" d="M0 '+y(0)+'H300"/><path stroke="#23685f" fill="none" stroke-width="2.4" d="'+a.map((v,i)=>Number.isFinite(v)?(Number.isFinite(a[i-1])?'L':'M')+(2+296*i/(a.length-1))+' '+y(v):'').join(' ')+'"/></svg><small>' +esc(m.months.at(-12)?.month||m.months[0].month)+'　—　'+esc(last(m).month)+'</small><br>'
 }
 const name=m=>esc(m.name)
 const gpr=x=>Number.isFinite(x)?x.toFixed(3)+'%':'缺测'
 const lead=[...countries].sort((a,b)=>b.points-a.points)[0]
 const highlights=r.score>0?name(markets.get(lead.id))+'占出口业务的 '+pct(lead.w)+'，贡献本期总分的 '+pct(lead.points/r.score)+'。分值占比反映市场权重和当地信号的共同作用。':''
 const high=own.filter(m=>Number.isFinite(last(m).environment)&&last(m).environment>median)
 const comparison=Number.isFinite(median)&&high.length?high.map(name).join('、')+'的公共环境分高于样本中位数，合计占出口业务的 '+pct(sum(countries.filter(c=>high.includes(markets.get(c.id))),x=>x.w))+'。中位数只用于比较，未划定风险等级。':''
 const cutoff=data.through.wto,start=new Date(Date.parse(cutoff)-29*86400000).toISOString().slice(0,10)
 // Industry information has no influence on the score or deduplicated business ownership.
 const notices=[...new Map(data.news.filter(n=>n.date>=start&&n.date<=cutoff&&n.matches.some(t=>goods.some(g=>g.id===t.hs))).map(n=>[n.id,n])).values()].sort((a,b)=>b.date.localeCompare(a.date))
 const story=n=>{
  const match=n.matches.filter(t=>goods.some(g=>g.id===t.hs))
  const related=parts.some(p=>n.markets.includes(p.iso)&&match.some(t=>t.hs===p.hs&&t.applicability==='in-scope'))
  const inMarket=parts.some(p=>n.markets.includes(p.iso))
  const link=/^https:\/\/(?:[\w-]+\.)*wto\.org\//i.test(n.source)?'<a href="'+esc(n.source)+'" rel="noopener noreferrer" target="_blank">'+esc(n.symbol)+' ↗</a>':esc(n.symbol)
  const hs=[...new Set(match.map(t=>t.hs))].map(h=>esc(products[h]||h)).join('、')
  return '<article data-industry="'+esc(n.id)+'">'+esc(n.date)+' · '+link+' · '+(related?'关联经营市场及品类':inMarket?'涉及经营市场 · 行业观察':'其他市场 · 行业观察')+'<br><b>'+esc(n.title)+'</b><br>'+hs+' · '+esc(n.scope||n.title)+'</article>'
 }
 const dims=[['L','海运物流',.4],['G','地缘政治',.2],['T','贸易监管',.4]]
 const full=r.score!=null&&parts.every(p=>dims.every(([k])=>Number.isFinite(p.row?.dimensions?.[k])))
 const date=data.through.monthly
 return `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>企业风险暴露报告</title>
 <style>body{margin:auto;max-width:860px;padding:4vw;color:#193b36;background:#fafaf6;font:15px/1.7 "Microsoft YaHei",sans-serif}button{float:right;padding:10px 18px;background:#174c45;color:white;border:none;cursor:pointer}header{padding:25px;background:#153f39;color:white;margin:20px 0}header b{display:block;color:#f3d49e;font:46px Arial;margin:10px 0}section{padding:22px 0;border-top:1px solid #bccdc6}small{color:#736243}h2,h3{margin:6px 0 14px}article{background:#edf3ef;padding:16px;break-inside:avoid;overflow-wrap:anywhere}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(285px,100%),1fr));gap:12px}svg{display:block;width:100%;margin:10px 0}.row{display:grid;grid-template-columns:24% 1fr auto;gap:12px;align-items:center;margin:10px 0;break-inside:avoid}i,em{display:block;height:9px;background:#dce6e1}i{background:#23685f}em+em{margin-top:5px}em+em i{background:#af7338}a{color:#195f52}h2,small{break-after:avoid}@page{margin:16mm}@media print{button{display:none}body{padding:0;background:white;print-color-adjust:exact;font-size:10pt}section{padding:12px 0;break-inside:auto}h1,h2,h3,small,header{break-after:avoid}main{display:block;columns:2;column-gap:12px}article{margin:0 0 10px;break-inside:avoid}section:last-of-type article{break-inside:auto}svg{break-inside:avoid}#report-batch{overflow-wrap:anywhere}}</style>
 <button onclick="window.print()">打印 / 保存 PDF</button><small>D A D A　 /　 本地分析　P3.5.1</small><h1>企业风险暴露报告</h1>
 ${esc(report.company||'我的企业')}<br>港口与地缘截至 ${date}　 ·　 WTO 数据包截至 ${cutoff}
 <small id="report-batch">批次 ${esc(data.sourceMetadata.batchId)}</small>
 <header>综合风险暴露指数　 /　 100<b>${num(r.score)}</b>${countries.length} 个经营市场　 /　 ${goods.length} 个品类　 /　 评分权重覆盖 ${pct(r.coverage)}</header><p>${highlights}</p>
 ${section('01','企业暴露与分值来源',(full?dims.map(([k,t,f])=>{const v=sum(parts,p=>p.row.dimensions[k]*p.weight*f);return bar(t,v*2.5,num(v)+' 分')}).join('')+'<small>物流、地缘、监管权重分别为 40%、20%、40%。指数反映信号强度，不能换算为损失概率。</small>':'部分评分资料不足，保留各市场可观察数据。缺失项不按零分处理。')+
 '<h3>经营市场分布</h3>绿色为出口占比'+(r.score>0?'，棕色为占总分的比例。':'。')+countries.map(x=>bar(markets.get(x.id).name,x.w*100,pct(x.w)+(r.score>0?' / '+pct(x.points/r.score):''),r.score>0?'<em><i style="width:'+100*x.points/r.score+'%"></i></em>':'')).join(''))}
 ${section('02','各品类依赖哪些市场？','<main>'+goods.map(g=>'<article><h3>'+esc(products[g.id]||g.id)+'</h3>占出口 '+pct(g.w)+' · 品类加权平均分 '+num(g.points==null?null:g.points/g.w)+'<p>品类内部的市场占比</p>'+countries.filter(c=>c.a.some(p=>p.hs===g.id)).map(c=>name(markets.get(c.id))+'　'+pct(sum(c.a,p=>p.hs===g.id?p.weight:0)/g.w)).join('<br>')+'</article>').join('')+'</main>')}
 ${section('03','经营市场与样本比较',scores.length+' 个有数据市场的公共环境分中位数为 '+num(median)+'。只含物流与地缘，用于横向对照。'+comparison+own.map(m=>bar(m.name,last(m).environment,num(last(m).environment))).join(''))}
 <p>公共环境分不含企业商品的监管信号。读图时可结合下方两个维度，分别观察港口活动和新闻报道的变化。</p>${section('04','代表港活动','近 12 个月集装箱船靠港次数同比，各图独立刻度。船次变化不能证明订单延误。<main>'+own.map(m=>'<article><b>'+name(m)+' · '+esc(m.port)+'</b>'+trend(m,'callYoY')+'靠港同比 '+pct(last(m).callYoY)+'<br>估算进口吨位同比 '+pct(last(m).tonYoY)+'<br>靠港历史基准 '+pct(last(m).callBaseline)+'</article>').join('')+'</main>')}
 ${section('05','地缘风险报道占比','近 12 个月各市场报道占比，各图独立刻度。对照各自历史基准，不能直接推断业务中断。<main>'+own.map(m=>'<article><b>'+name(m)+'</b>'+trend(m,'gpr')+'当期 '+gpr(last(m).gpr)+' · 基准 '+gpr(last(m).gprBaseline)+'</article>').join('')+'</main>')}
 ${section('06','近 30 天同行业通报',start+' 至 '+cutoff+' · 仅统计本包中与经营品类匹配的公开文件。'+(notices.length?notices.map(story).join(''):'<p>本包未收录符合条件的通报。</p>'))}
 <article><b>供企业核实</b><br>实际航线是否使用列出的代表港？承运人是否调整交期？如有品类相关通报，产品用途与适用范围是否相符？</article><small>数据来源　IMF PortWatch　 /　 Caldara 与 Iacoviello GPR　 /　 WTO ePing</small></html>`
}
