'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {describe}=require('../p39-contract/sources/public.cjs')
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8')
const json=value=>JSON.stringify(value).replace(/[<>\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))

function build(snapshot){
  const {batchId,sha256,previousHash,previous,obligations,...raw}=snapshot
  const vendor=['d3','topojson-client'].map(name=>{
    const base='../p32/vendor/'+name
    return '/*'+read(base+'-LICENSE.txt')+'*/\n'+read(base+'.min.js')
  })
  const captions=Object.fromEntries((raw.news||[]).flatMap(n=>{
    const desc=describe(n)
    if(!desc)return []
    const markets=(n.markets||[]).map(id=>raw.markets.find(m=>m.iso===id)?.name||id).join('、')
    return [[n.id,[markets,n.title,desc.summary,desc.conditions]]]
  }))
  const reportAssets=`const REPORT_CSS=${json(read('report/report.css'))};\nconst PUBLIC_CAPTIONS=${json(captions)};`
  const modules=['core/engine.js','ui/projection.js','ui/atlas.js','report/viewmodel.js','report/charts.js','report/document.js','ui/board.js']
  const js=[...vendor,reportAssets,...modules.map(read)].join('\n;\n')
  if(/<\/script/i.test(js)) throw Error('Unexpected closing tag')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DADA · 全球经营风险监测</title><style id="dada-style">${read('ui/style.css')}</style></head>
<body>
<header class="topbar">
 <button class="brand" id="home" aria-label="达达首页">
  <svg class="brand-mark" viewBox="0 0 30 30" fill="none" aria-hidden="true">
   <circle cx="15" cy="15" r="12.5" stroke="currentColor" stroke-width="1.15" stroke-opacity="0.34"/>
   <ellipse cx="15" cy="15" rx="12.5" ry="5.4" transform="rotate(-22 15 15)" stroke="var(--accent)" stroke-width="1.15" stroke-opacity="0.85"/>
   <path d="M9 10.2H12.9C15.5 10.2 17.3 12.2 17.3 15C17.3 17.8 15.5 19.8 12.9 19.8H9V10.2Z" stroke="currentColor" stroke-width="1.35"/>
   <path d="M14.2 10.2H17C19.6 10.2 21.4 12.2 21.4 15C21.4 17.8 19.6 19.8 17 19.8H14.2" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>
   <circle cx="24.6" cy="10" r="1.6" fill="var(--accent)"/>
  </svg>
  <span>DADA</span>
 </button>
 <nav aria-label="工作区">
  <button data-nav="public" aria-current="true">全球动态</button>
  <button data-nav="monitor">经营监测</button>
  <button data-nav="select">市场探索</button>
  <button data-nav="notices">监管动态</button>
  <button data-nav="report">分析报告</button>
 </nav>
 <div class="tools">
  <div class="searchbox">
   <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="m13 13 4 4" stroke="currentColor" stroke-width="1.4"/></svg>
   <input id="search" role="combobox" aria-expanded="false" aria-controls="search-list" aria-label="搜索国家、ISO 或港口" placeholder="国家 / ISO / 港口" autocomplete="off"><kbd>/</kbd>
   <div id="search-list" role="listbox" hidden></div>
  </div>
  <div class="segmented" aria-label="地图视图"><button data-view="globe" aria-pressed="true"><b>3D</b> <span>地球</span></button><button data-view="flat" aria-pressed="false"><b>2D</b> <span>地图</span></button></div>
  <button class="icon-control" id="sources" aria-label="数据来源与快照说明" title="数据来源与快照说明">ⓘ</button>
 </div>
</header>
<main id="main">
 <section id="businessBoard" hidden></section>
 <div class="workspace">
  <section class="explorer" aria-label="全球市场地图与图层">
   <div id="atlas" data-view="globe">
    <canvas id="sphere" aria-hidden="true"></canvas><canvas id="flat" aria-hidden="true"></canvas>
    <div id="markers" aria-label="地图上的市场"></div>
   </div>
   <div class="map-meta" id="map-meta"></div>
   <div class="map-bottom">
    <div class="layer-group" id="layers" aria-label="数据图层">
     <button data-layer="environment" aria-pressed="true">环境波动</button>
     <button data-layer="regulation" aria-pressed="false">贸易监管</button>
     <button data-layer="logistics" aria-pressed="false">海运物流</button>
     <button data-layer="gpr" aria-pressed="false">地缘政治</button>
     <button data-layer="exposure" aria-pressed="false" title="查看经营市场暴露或录入业务">企业暴露</button>
    </div>
    <div class="map-caption">
     <div class="legend"><i class="swatch"></i><span id="legend-label">低 — 高 · 相对自身历史</span><span class="legend-markers">◇ 经营市场　▴ 单项预警</span></div>
     <div class="map-controls"><button class="icon-control" data-zoom="1" aria-label="放大">＋</button><button class="icon-control" data-zoom="-1" aria-label="缩小">−</button><button class="icon-control" id="reset-view" aria-label="恢复地图中心" title="恢复地图中心">↺</button></div>
    </div>
   </div>
  </section>
  <aside id="insight" aria-label="市场观察与详情"></aside>
 </div>
</main>
<dialog id="panel" aria-label="达达工作面板"><div id="panel-content"></div></dialog>
<div id="announcement" class="sr-only" aria-live="polite"></div>
<script type="application/json" id="snapshot">${json(raw)}</script>
<script type="application/json" id="context">${json({batchId,sha256,previousHash,previous,obligations})}</script>
<script>${js}</script></body></html>`
}
module.exports={build}
