'use strict'
const data = typeof document !== 'undefined' && document.querySelector('#snapshot')
  ? {...JSON.parse(document.querySelector('#snapshot').textContent),
     ...JSON.parse(document.querySelector('#context').textContent)}
  : null
const core = typeof DadaEngine !== 'undefined' ? DadaEngine : null
const reportModel = typeof DadaReportModel !== 'undefined' ? DadaReportModel : null
const reportCharts = typeof DadaReportCharts !== 'undefined' ? DadaReportCharts : null

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[c])
const fmt = n => Number.isFinite(n) ? n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}) : '缺测'
const fmt1 = n => Number.isFinite(n) ? n.toFixed(1) : '—'
const signed1 = n => Number.isFinite(n) ? (n > 0 ? '+' : '') + n.toFixed(1) : '—'
const signed2 = n => Number.isFinite(n) ? (n > 0 ? '+' : '') + n.toFixed(2) : '—'
const pct = n => Number.isFinite(n) ? fmt(n * 100) + '%' : '缺测'
const pct1 = n => Number.isFinite(n) ? (n * 100).toFixed(1) + '%' : '—'
const signedPct2 = n => Number.isFinite(n) ? (n > 0 ? '+' : '') + (n * 100).toFixed(2) + '%' : '缺测'
const gprFmt = n => Number.isFinite(n) ? n.toFixed(3) + '%' : '缺测'

const market = iso => data.markets.find(m => m.iso === iso)
const nameOf = iso => esc(market(iso).name)
const goods = {'8415':'空调','8418':'冷藏设备','8507':'储能电池','850760':'锂离子电池'}
const stamp = data ? ('批次 ' + esc(data.batchId) + ' · 月度 ' + esc(data.through.monthly) + ' · WTO ' + esc(data.through.wto)) : ''
const safeWto = url => typeof url === 'string' && /^https:\/\/(?:[\w-]+\.)*wto\.org\//i.test(url) ? url : null
const link = (url, text) => {
  const valid = safeWto(url)
  return valid ? `<a href="${esc(valid)}" target="_blank" rel="noopener noreferrer">${esc(text || 'WTO 原文')} ↗</a>` : '暂无可核原文'
}
const extLink = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`
const label = x => nameOf(x.iso) + ' · ' + goods[x.hs] + ' (' + esc(x.hs) + ')'
const lineList = rows => rows.map(x => `<p>${label(x)}　${pct(x.weight)}　L ${fmt(x.L)} / G ${fmt(x.G)}</p>`).join('') || '暂无涉及业务'
const legend = '相对各国自身历史基准的异动强度，不代表跨国绝对风险等级'
const sources = `${extLink('https://portwatch.imf.org/', 'IMF PortWatch ↗')}　${extLink('https://www.matteoiacoviello.com/gpr.htm', 'GPR ↗')}`

function chart(months, key, baseline, title, format) {
  const values = months.flatMap(m => [m[key], m[baseline]]).filter(Number.isFinite)
  const min = Math.min(0, ...values), range = Math.max(...values, 0) - min || 1
  function path(k) {
    let cmd = 'M', d = ''
    months.forEach((m, i) => {
      if (!Number.isFinite(m[k])) { cmd = 'M'; return }
      d += cmd + (4 + i * 24) + ' ' + (64 - 60 * (m[k] - min) / range)
      cmd = 'L'
    })
    return d
  }
  const last = months[months.length - 1]
  const raw = months.map(m => esc(m.month) + ' ' + format(m[key])).join(' · ')
  return `<div>${title}　${format(last[key])}
    <svg viewBox="0 0 272 70" role="img" aria-label="${title}"><title>${raw}</title>
    <path stroke="currentColor" stroke-dasharray="4 4" opacity=".55" d="${path(baseline)}"/>
    <path stroke="var(--ink)" stroke-width="2" d="${path(key)}"/></svg>
    <small>${esc(months[0].month)} — ${esc(last.month)} · 虚线基准 ${format(last[baseline])}</small></div>`
}

function trend(iso) {
  const {months, port} = core.evaluateMarket(data, iso)
  return `<section class="trend"><h3>${nameOf(iso)} · ${esc(port)}</h3><div class="pair">
    ${chart(months, 'callYoY', 'callBaseline', '靠港同比', pct)}
    ${chart(months, 'gpr', 'gprBaseline', '地缘报道占比 GPR', v => Number.isFinite(v) ? v.toFixed(3) + '%' : '缺测')}</div></section>`
}

function pendingLines(r) {
  return r.items.filter(x => x.open).map(x => `<p>${label(x)} · ${pct(x.weight)} · 上浮 ≤ ${fmt(x.wHi - x.wLo)}<br>
    ${esc(x.reason || '请核对适用范围、采纳日期及过渡义务')}
    ${x.obligations.filter(e => e.layer === 'pending').map(e => [e.symbol, e.title, e.reason].filter(Boolean).map(esc).join(' · ') + ' ' + link(e.source)).join(' ') || ' · 暂无可核原文'}</p>`).join('') || '无待核业务'
}

function signals(items) {
  const layers = core.extractRegulatorySignals(data, items)
  return [['confirmed','已确认近期 / 在途'],['pending','适用待核'],['stock','存量参考'],['drafts','前瞻草案'],['news','近 30 日行业资讯']]
    .map(([key, title]) => `<h3>${title}</h3>` + (layers[key].map(e => key === 'news'
      ? `<p>${e.issuingMarkets.map(id => market(id) ? nameOf(id) : esc(id)).join('、')} · ${esc(e.symbol)} · ${e.matchedHs.map(h => esc(goods[h]) + ' ' + esc(h)).join('、')} · ${e.local ? '匹配经营市场' : '同品类行业观察'} · ${esc(e.title)} ${link(e.source)}</p>`
      : `<p>${e.lines.map(id => { const [iso, hs] = id.split('/'); return label({iso, hs}) }).join('、')} · ${esc(e.title || e.reason || e.eventId)} ${esc(e.date)}　${link(e.source)}
      ${e.details.filter(d => d.layer !== 'news').map(d => esc(d.obligationKey || '') + ' ' + esc(d.reason === e.reason ? '' : d.reason || d.change || '') + ' ' + esc(d.firstConfirmed || d.visible) + ' ' + (d.source && d.source !== e.source ? link(d.source) : '')).join(' · ')}</p>`).join('') || '本包无对应记录')).join('')
}

function delta(r) {
  if (!r.batchDelta) return '无可比前批'
  return '对照 ' + esc(r.batchDelta.batchId) + ' · ' + (r.batchDelta.changes.map(c => nameOf(c.iso) + ' ' + ['L','G','E']
    .filter(k => c[k]).map(k => k + ' ' + c[k].map(fmt).join(' → ')).join(' / ')).join('；') || '所选市场环境无变化')
}

function breakdown(r) {
  return `<p>市场环境基础分 B　${fmt(r.base)}　已确认监管附加 +A　${fmt(r.known)}　待核潜在上浮 +U　${fmt(r.extra)}</p>
    <small>环境覆盖 ${pct(r.coverage)} · ${delta(r)}</small>`
}

function calculation(r) {
  return r.items.map(x => `<p>${label(x)}　${pct(x.weight)} × ${fmt(x.E)} = ${fmt(x.wE)}<br>
    ${pct(x.weight)} × [${fmt(x.lo)}, ${fmt(x.hi)}] = [${fmt(x.wLo)}, ${fmt(x.wHi)}]</p>`).join('') +
    `<p>封顶前 [${r.beforeCap.map(fmt).join(', ')}] → 封顶后 ${esc(r.display)} · 上限 100</p>
    <small>${stamp}<br>SHA-256 ${esc(r.sha256)}</small>`
}

function distribution(r) {
  return '<div class="pair"><section><h3>市场 · 出口占比与基础分贡献</h3>' +
    r.markets.map(m => `<p>${nameOf(m.iso)}　${pct(m.share)}　${fmt(m.base)}<br><small>封顶前贡献 [${m.interval.map(fmt).join(', ')}]</small></p>`).join('') +
    '</section><section><h3>品类 · 出口占比与市场依赖</h3>' +
    r.products.map(p => `<p>${goods[p.hs]}　${pct(p.share)}<br>${Object.entries(p.dependency).map(([iso, w]) => nameOf(iso) + ' ' + pct(w)).join(' · ')}</p>`).join('') + '</section></div>'
}

function amount(r, currency) {
  const v = r.amountView
  if (!v) return ''
  return '潜在关联金额（' + String(currency) + '） · ' + [
    ...Object.entries(v.markets).map(([id, n]) => market(id).name + ' ' + fmt(n)),
    ...Object.entries(v.products).map(([id, n]) => goods[id] + ' ' + fmt(n)),
    '预警 ' + fmt(v.warning), '关注 ' + fmt(v.watch), '待核 ' + fmt(v.pending)
  ].join('　')
}

const redBand = r => r.redShare > 0
  ? `<aside class="red-band"><strong>重大准入红灯 · 涉及业务 ${pct(r.redShare)}</strong>${r.items.filter(x => x.red).map(x => `${label(x)}（${pct(x.weight)}）：${x.obligations.filter(e => e.red).map(e => [e.title, e.symbol, e.obligationKey || e.eventId].filter(Boolean).map(esc).join(' · ') + ' ' + link(e.source)).join('、')}`).join('<br>')}</aside>`
  : ''

/* === Publication-Grade 6-Dimension Executive Report Renderer (P4.0 Aesthetic × P4.1 Kernel) === */
function renderReportDocument(snapshot, portfolio, opts) {
  const engine = opts?.core || core
  const model = opts?.reportModel || reportModel
  const charts = opts?.reportCharts || reportCharts
  const captions = opts?.captions || (typeof PUBLIC_CAPTIONS !== 'undefined' ? PUBLIC_CAPTIONS : {})
  const css = opts?.css || (typeof REPORT_CSS !== 'undefined' ? REPORT_CSS : '')
  const vm = model.buildViewModel(snapshot, portfolio, engine, captions)
  const {meta, summary: S, categories: C, comparison: M, logistics: L, geopolitics: G, regulatory: R, appendix: A} = vm
  const num = Number.isFinite
  const colorByIso = new Map(S.marketPairs.map((m, i) => [m.iso, i]))

  const redHtml = S.redAlerts.length
    ? `<aside class="red-band"><strong>重大准入红灯 · 涉及出口业务 ${pct(S.redShare)}（独立披露，不因加权稀释）</strong>${S.redAlerts.map(a =>
        `${esc(a.name)} · ${esc(a.productName)}（${esc(a.hs)}，占比 ${pct(a.weight)}）：` +
        a.obligations.map(o => `${esc(o.title)}${o.symbol ? ' (' + esc(o.symbol) + ')' : ''} ${link(o.source)}`).join('；')
      ).join('<br>')}</aside>`
    : ''

  // Build adaptive page list (each entry: {tag, body})
  const pages = []

  // --- PAGE 1: 企业暴露 ---
  const scoreClass = S.display.length > 10 ? 'hero-score compact' : S.isInterval ? 'hero-score interval' : 'hero-score'
  const pairLegendHtml = S.pairMode === 'totalShare'
    ? `<span class="dot-gold">▪ 出口业务占比</span>　　<span class="dot-pine">▪ 占企业总分比例</span>　/　分别以总出口与企业总分 ${fmt(S.low)} 为分母`
    : S.pairMode === 'baseShare'
      ? `<span class="dot-gold">▪ 出口业务占比</span>　　<span class="dot-pine">▪ 占已观测基础分 B 比例</span>　/　分别以总出口与基础分 ${fmt(S.observedBase)} 为分母；待核市场另注潜在上浮`
      : `<span class="dot-gold">▪ 出口业务占比</span>　/　当前无已观测环境正分，仅列业务分布`

  const pairsHtml = S.marketPairs.map(m => {
    const shareW = Math.min(100, Math.max(0, m.share * 100))
    const contribRow = num(m.contribRatio)
      ? `<div class="track"><i style="width:${Math.min(100, Math.max(0, m.contribRatio * 100)).toFixed(1)}%;background:#1f5c56"></i><label>${pct1(m.contribRatio)}</label></div>`
      : ''
    const tag = m.upside > 1e-6
      ? `<div class="pair-tag">${m.hasEnvGap ? '含环境缺测' : '监管待核'} · 上浮 ≤ +${fmt(m.upside)}</div>`
      : ''
    return `<div class="pair"><b>${esc(m.name)}</b><div class="pair-bars">
      <div class="track"><i style="width:${shareW.toFixed(1)}%;background:#c49760"></i><label>${pct1(m.share)}</label></div>
      ${contribRow}${tag}
    </div></div>`
  }).join('')

  const obsHtml = `<div class="obs-strip">
    <div><b>海运物流观察</b>${S.peakL ? `${esc(S.peakL.name)} L = ${fmt1(S.peakL.L)}` : '缺测'} · 预警 ${pct(S.warning)} / 关注 ${pct(S.watch)}</div>
    <div><b>地缘信号观察</b>${S.peakG ? `${esc(S.peakG.name)} G = ${fmt1(S.peakG.G)}` : '缺测'} · ${S.draftShare > 0 ? '前瞻草案涉及 ' + pct(S.draftShare) : '当前无前瞻草案'}</div>
  </div>`

  const amountHtml = meta.amountView
    ? `<div class="amount-strip"><b>潜在关联金额（${esc(meta.currency)}，按出口占比等比例映射，不代表预计损失）：</b>预警业务 ${fmt(meta.amountView.warning)} · 关注业务 ${fmt(meta.amountView.watch)} · 监管待核 ${fmt(meta.amountView.pending)}</div>`
    : ''

  const batchDeltaText = S.batchDelta && S.batchDelta.changes.length
    ? `对照上一批（WTO 截至 ${esc(S.batchDelta.through.wto)}）：` +
      S.batchDelta.changes.map(c => {
        const parts = []
        if (c.L) parts.push(`物流单项 ${fmt(c.L[0])} → ${fmt(c.L[1])}`)
        if (c.G) parts.push(`地缘单项 ${fmt(c.G[0])} → ${fmt(c.G[1])}`)
        if (c.E) parts.push(`环境分 ${fmt(c.E[0])} → ${fmt(c.E[1])}`)
        return `${esc(c.name)}${parts.join('，')}`
      }).join('；') +
      (num(S.batchDelta.bDelta) ? `。按当前业务结构，环境基础分 B 变动 ${signed2(S.batchDelta.bDelta)} 分。` : '。')
    : ''

  const noticeHint = R.localMatchedCount ? '请重点核对原文适用型号与生效日期。'
    : R.layers.news.every(n => n.reason === 'excluded') ? '文件涉及经营市场，但相关业务品类已排除适用。'
    : R.layers.news.every(n => n.reason === 'other-product') ? '文件涉及经营市场，但该市场未填报文件所涉品类。'
    : R.layers.news.every(n => n.reason === 'no-market') ? '企业未填报这些文件涉及的市场。'
    : '未据此确认企业受到直接影响。'
  const p1NoticeText = R.newsCount > 0
    ? `近 30 天公开同品类文件 ${R.newsCount} 份（去重事件 ${R.uniqueEventCount} 件），匹配当前经营市场与商品范围 ${R.localMatchedCount} 份。${noticeHint}详见行业监管章节。`
    : '近 30 天窗口内未收录同品类公开 WTO 通报，未收录不代表没有新政策。'

  pages.push({
    tag: '企业暴露',
    body: `<h1 style="margin-top:6px">${esc(meta.company)}　/　企业风险暴露报告</h1>
      <small>P4.1 / DADA-v2.0 · ${meta.marketCount} 市场 / ${C.rows.map(c => esc(c.name)).join('与')} · 覆盖 ${pct(S.coverage)} / 待核 ${pct(S.pending)}${meta.isSimulated ? ' · 模拟业务，非实际经营数据' : ''}</small>
      ${redHtml}
      <article class="hero">
        <div class="hero-left">
          <div class="hero-label">本期综合暴露指数　/　100</div>
          <strong class="${scoreClass}">${esc(S.display)}</strong>
        </div>
        <div class="hero-right">
          <b>${esc(S.heroLead)}</b>
          ${esc(S.heroDetail)}
        </div>
      </article>
      <h2>${S.isInterval ? '指数区间由哪些部分构成？' : (S.pending > 0 || S.envGap > 0) ? '指数由哪些部分构成？' : esc(fmt(S.low)) + ' 分由哪些部分构成？'}</h2>
      ${charts.segmentedScoreBar(S)}
      <small>环境与监管按出口占比加权，监管单行上限 25，汇总后封顶 100。缺测与待核保留区间，不补零、不改权重。区间非置信区间，算式见附录。</small>
      ${obsHtml}
      <h2>${S.overweightMarkets.length ? '哪些市场的风险占比高于业务占比？' : '企业的业务分布在哪里？'}</h2>
      <div class="pair-legend">${pairLegendHtml}</div>
      <div class="pairs">${pairsHtml}</div>
      <p>${S.overweightMarkets.length
        ? `${S.overweightMarkets.map(x => esc(x.name)).join('、')}的${S.pairMode === 'totalShare' ? '总分' : '基础分'}占比高于各自出口业务占比。`
        : '各市场业务规模与可观测贡献按当前经营组合呈现。'}${S.pending > 0 ? '待核业务保留原权重。' : ''}</p>
      ${amountHtml}
      <aside class="callout">
        <h3>本期行业通报与企业的关系</h3>
        <p>${p1NoticeText}</p>
      </aside>
      ${batchDeltaText ? `<small>${batchDeltaText}</small>` : ''}
      <small style="line-height:1.2">港口与地缘截至 ${esc(meta.monthly)}，WTO 通报截至 ${esc(meta.wto)}；${legend}。</small>`
  })

  // --- PAGE 2: 品类集中度 (skipped for 1-market 1-product compactMode) ---
  if (!meta.compactMode) {
    const groupsHtml = C.rows.map(c => {
      const contribLabel = c.base === null
        ? '基础贡献含缺测'
        : c.isInterval
          ? `封顶前贡献 ${fmt(c.interval[0])}–${fmt(c.interval[1])} 分`
          : `贡献 ${fmt(c.interval[0])} 分`
      return `<div class="group">
        <div class="group-head">
          <b>${esc(c.name)}　HS ${esc(c.hs)}</b>
          <span>占总出口 ${pct(c.share)}　/　${contribLabel}</span>
        </div>
        ${charts.categoryStackBar(c.dependency, colorByIso)}
        <small>${c.dependency.map(d => `${esc(d.name)} ${pct(d.depShare)}（占全企业 ${pct(d.enterpriseShare)}）`).join('　·　')}</small>
      </div>`
    }).join('')

    const topC = C.topDepCat
    const topD = topC.topMarket
    const denomWalkthrough = `${esc(topD.name)}的${esc(topC.name)}业务占企业总出口 ${pct(topD.enterpriseShare)}，除以该品类总出口占比 ${pct(topC.share)}，得到品类内市场依赖占比 ${pct(topD.depShare)}。`

    let catLowerHtml = ''
    if (C.mode === 'incomplete') {
      const meterHtml = C.rows.map((c, idx) => {
        const w = Math.min(100, Math.max(0, c.incompleteRatioInCat * 100))
        return `<div class="meter"><span>${esc(c.name)}</span><em><i style="width:${w.toFixed(1)}%;background:${charts.PALETTE[idx % charts.PALETTE.length]}"></i></em><b>${pct(c.incompleteRatioInCat)}</b></div>`
      }).join('')
      const incDesc = C.incompleteLines.map(x => {
        const why = x.envMissing && x.regPending ? '环境缺测且监管待核' : x.envMissing ? '环境缺测' : '监管待核'
        return `${esc(x.name)} ${esc(x.productName)}（占全企业 ${pct(x.weight)}，${why}）`
      }).join('、')
      catLowerHtml = `<h2>各品类有多少业务暂时无法完全确认？</h2>
        <p>下图比较各品类内部「环境缺测或监管待核（按业务行去重求并集）」的占比，分母为该品类出口额，不能当作风险分。</p>
        ${meterHtml}
        <p>${incDesc}；去重合计占全企业出口 ${pct(S.combinedIncomplete)}。</p>
        <aside class="callout"><h3>品类比较的边界</h3><p>品类含有环境缺测或监管待核业务时，不能把其余已核市场的均分当作整个品类的结果。</p></aside>`
    } else {
      const sortedMeans = C.rows.slice().filter(c => num(c.intensityMean)).sort((a, b) => b.intensityMean - a.intensityMean)
      const meterHtml = C.rows.map((c, idx) => {
        const w = Math.min(100, Math.max(0, c.intensityMean || 0))
        return `<div class="meter"><span>${esc(c.name)}</span><em><i style="width:${w.toFixed(1)}%;background:${charts.PALETTE[idx % charts.PALETTE.length]}"></i></em><b>${fmt(c.intensityMean)}</b></div>`
      }).join('')
      const diffBox = sortedMeans.length >= 2
        ? `<h3>${esc(sortedMeans[0].name)}的品类加权均分高出 ${fmt(sortedMeans[0].intensityMean - sortedMeans[1].intensityMean)} 分</h3><p>贡献分受业务规模影响，品类均分反映该品类所在市场的综合暴露强度，仅凭两者无法判断商品本身更危险。</p>`
        : `<h3>品类强度解读边界</h3><p>单一品类下品类均分等于企业综合暴露指数，受所在市场组合环境与监管状态共同决定。</p>`
      catLowerHtml = `<h2>剔除规模差异后，哪类业务的信号更强？</h2>
        <p>将各品类单独看作一组业务，按品类内部市场份额重新加权，在同一 0–100 尺度上比较。</p>
        ${meterHtml}
        <aside class="callout">${diffBox}</aside>`
    }

    pages.push({
      tag: '品类集中度',
      body: `<h1>${esc(C.headline)}</h1>
        <p>${C.rows.map(c => `${esc(c.name)}占总出口 ${pct(c.share)}，分布在 ${c.dependency.length} 个市场，最大市场为${esc(c.topMarket.name)}`).join('；')}。</p>
        <h2>每个品类分别依赖哪些市场？</h2>
        ${groupsHtml}
        <small>${denomWalkthrough}</small>
        ${catLowerHtml}`
    })
  }

  // --- PAGE 3: 市场对照 ---
  const crossHtml = M.ownRanked.map(m => {
    const w = num(m.E) ? Math.min(100, Math.max(0, m.E)) : 0
    const medLeft = num(M.median) ? Math.min(100, Math.max(0, M.median)) : null
    const deltaCol = M.hasPrevComparison ? `<label>${signed1(m.deltaE)}</label>` : ''
    return `<div class="cross ${M.hasPrevComparison ? '' : 'no-delta'}">
      <b>${esc(m.name)}</b>
      <em><i style="width:${w.toFixed(1)}%"></i>${medLeft !== null ? `<u style="left:${medLeft.toFixed(1)}%"></u>` : ''}</em>
      <b>${fmt1(m.E)}</b>${deltaCol}
    </div>`
  }).join('')

  const ownMoMText = M.hasPrevComparison
    ? M.ownRanked.slice(0, 2).filter(m => num(m.E) && num(m.prevE)).map(m => `${esc(m.name)}从上月 ${fmt1(m.prevE)} 变为 ${fmt1(m.E)}`).join('，') + '。分值高低与当月变化方向需要分开判断。'
    : '当前样本缺少可比上月环境分，本页仅列当月横截面分位。'

  pages.push({
    tag: '市场对照',
    body: `<h1>${esc(M.headline)}</h1>
      <p>${esc(meta.monthly)}，${M.validCount} 个有效监测样本市场的公共环境异动中位数为 <b>${fmt1(M.median)} 分</b>${M.missingCount > 0 ? `（另有 ${M.missingCount} 个市场缺测未计入中位数）` : ''}。仅比较同月同定义的环境基础分 E，不含企业监管附加，也未按出口占比加权；监测样本不能称作全球总体。</p>
      <h2>经营市场在样本中处于什么位置？</h2>
      <div class="cross-head">
        <div>0 至 100 分　/　棕色虚线为样本中位数（${fmt1(M.median)}）</div>
        <span><b>本期分值</b>${M.hasPrevComparison ? '<b>较上月</b>' : ''}</span>
      </div>
      ${crossHtml}
      <p>${ownMoMText}</p>
      <h2>${M.validCount} 个样本市场的分布</h2>
      <small>深墨绿柱为企业经营市场，浅灰绿柱为其余监测样本，棕色虚线为中位数；按当月环境分升序排列，图中数字取整。</small>
      ${charts.marketDistributionSvg(M.allSorted, M.median)}
      ${M.outsiderHighlights.length ? `<div class="note-row"><b>样本内变化</b><div>非经营样本中，${M.outsiderHighlights.map(m => `${esc(m.name)} ${signed1(m.deltaE)} 分`).join('，')}。这些样本不足以推断全球风险整体走向。</div></div>` : ''}
      <div class="note-row"><b>企业业务范围</b><div>${M.hasPrevComparison
        ? (M.risingOwn.length ? `${M.risingOwn.map(m => esc(m.name)).join('、')}的环境分较上月上升，对应出口业务 ${pct(M.risingOwnShare)}。` : '当月可比经营市场中，无市场环境分上升。')
        : `当前共覆盖 ${meta.marketCount} 个经营市场，横向中位数仅作参考，未经营市场不计入企业分值。`}</div></div>
      <small>${legend}。</small>`
  })

  // --- PAGE 4: 海运物流 ---
  const portCardsHtml = L.featuredPorts.length
    ? `<div class="chart-pair ${L.featuredPorts.length === 1 ? 'single' : ''}">${L.featuredPorts.map(p => `
        <div class="chart-card">
          <div class="cname">${esc(p.name)} · ${esc(p.port)}</div>
          <div class="cval">${signedPct2(p.callYoY)}</div>
          <div class="csub">历史基准 ${signedPct2(p.callBaseline)}　/　物流异常分 L ${fmt1(p.L)}</div>
          ${charts.portLineChartSvg(p, L.featuredPorts.length === 1)}
        </div>`).join('')}</div>`
    : '<p class="muted">当前经营市场代表港靠港同比数据暂缺。</p>'

  const logScaleRows = L.shownRows.map(row => {
    const callPct = num(row.callYoY) ? row.callYoY * 100 : null
    const tonPct = num(row.tonYoY) ? row.tonYoY * 100 : null
    if (!L.hasAnyTon) {
      return `<div class="twin">${charts.divergingBar(row.name + ' · 靠港', callPct, L.maxAbsDelta)}</div>`
    }
    return `<div class="twin">
      ${charts.divergingBar(row.name + ' · 靠港', callPct, L.maxAbsDelta)}
      ${charts.divergingBar('进口吨位', tonPct, L.maxAbsDelta)}
    </div>`
  }).join('')

  const logCalloutHead = L.oppositePorts.length
    ? `${L.oppositePorts.map(p => esc(p.name)).join('、')}的两项数据方向相反`
    : L.hasAnyTon ? '船次与进口吨位需要结合解读' : '当前仅收录靠港次数变化'
  const logCalloutBody = L.oppositePorts.length
    ? L.oppositePorts.map(p => `${esc(p.name)}代表港靠港同比 ${signedPct2(p.callYoY)}，估算进口吨位同比 ${signedPct2(p.tonYoY)}，方向相反。`).join('') + ' 靠港变化不能直接推出港口拥堵、订单下降、运费上涨或交付损失。'
    : '代表港月度吞吐变化反映整体航运活动，不能直接推出企业订单延误或交付损失，需结合实际航线与订舱记录核实。'

  pages.push({
    tag: '海运物流',
    body: `<h1>${esc(L.headline)}</h1>
      <p>${L.featuredPorts.map(p => `${esc(p.name)}（${esc(p.port)}）代表港靠港次数同比 ${signedPct2(p.callYoY)}，历史基准 ${signedPct2(p.callBaseline)}`).join('；') || '暂无有效重点代表港数据'}。</p>
      <small>代表港靠港次数同比　/　最近 12 个月　/　按当期物流异常分 L 降序选取重点港（最多 2 港），纵轴各自独立，棕色虚线为历史基准</small>
      ${portCardsHtml}
      <h2>${L.hasAnyTon ? '船来得少，进口吨位也同步下降了吗？' : '各经营市场代表港靠港次数同比'}</h2>
      <small>${L.hasAnyTon ? '代表港同比变化　/　每组上条为集装箱船靠港次数，下条为估算进口吨位；中线为 0，负值向左（墨绿），正值向右（暖棕）。' : '当前快照未包含估算进口吨位同比，改以单指标展示靠港同比变化。'}${L.omittedCount > 0 ? `（已按异常分优先展示前 6 个市场，其余 ${L.omittedCount} 个市场见附录明细）` : ''}</small>
      ${logScaleRows}
      <aside class="callout"><h3>${logCalloutHead}</h3><p>${logCalloutBody}</p></aside>
      <small>来源：${extLink('https://portwatch.imf.org/', 'IMF PortWatch ↗')}　·　每个市场选取一个代表港，实际航线未知。</small>`
  })

  // --- PAGE 5: 地缘信号 ---
  const gf = G.focus
  const geoIntro = gf && num(gf.gpr)
    ? `${esc(gf.name)}当期地缘报道占比为 ${gprFmt(gf.gpr)}${num(gf.prevGpr) ? `（较上月 ${gprFmt(gf.prevGpr)} 变动 ${gf.gpr - gf.prevGpr >= 0 ? '+' : ''}${(gf.gpr - gf.prevGpr).toFixed(3)} 个百分点）` : ''}，近半年峰值为 ${gprFmt(gf.peak6)}${num(gf.baseline) && gf.baseline > 0 ? `，较历史基准 ${gprFmt(gf.baseline)} 偏离 ${signed1(gf.relPct)}%（${gf.ppDiff >= 0 ? '+' : ''}${gf.ppDiff.toFixed(3)} 个百分点）` : '，当期基期无效，仅展示原值'}。`
    : '经营市场近六个月地缘风险报道占比数据暂缺。'

  const geoBarsHtml = G.shownRows.map(row => {
    if (!num(row.relPct)) {
      return charts.divergingBar(row.name, null, G.maxAbsRel, num(row.gpr) ? `原值 ${gprFmt(row.gpr)}（基准无效）` : '缺测')
    }
    return charts.divergingBar(row.name, row.relPct, G.maxAbsRel)
  }).join('')

  const geoImpactBody = gf && num(gf.gContributionToB)
    ? `${esc(gf.name)}当期地缘异动分 G = ${fmt1(gf.G)}，按 P4.1 环境构成（E = 2/3 L + 1/3 G）与 ${pct(gf.share)} 出口占比折算，对企业环境基础分 B 贡献 ${fmt(gf.gContributionToB)} 分。${gf.peak6Month ? `近半年可见峰值为 ${esc(gf.peak6Month)} 的 ${gprFmt(gf.peak6)}。` : ''}报道强度仅反映媒体关注度，不能解读为冲突概率或订单、人员、供应链直接受损。`
    : '当前经营市场暂无可计算的地缘异动贡献；报道强度不能解读为冲突概率。'

  pages.push({
    tag: '地缘信号',
    body: `<h1>${esc(G.headline)}</h1>
      <p>${geoIntro}</p>
      <h2>${gf ? esc(gf.name) + '近六个月的地缘风险报道占比' : '重点市场地缘报道占比'}</h2>
      <small>${gf && gf.series6.length ? `${esc(gf.series6[0].month)} 至 ${esc(gf.series6[gf.series6.length - 1].month)}` : ''}　/　${gf && num(gf.baseline) && gf.baseline > 0 ? `棕色虚线为快照内置历史基准 ${gprFmt(gf.baseline)}` : '当前无有效基期虚线'}（序列覆盖 ${gf ? esc(gf.spanFirst) + ' 至 ' + esc(gf.spanLast) + ' 共 ' + gf.spanCount + ' 个月' : '—'}）</small>
      ${charts.gprSixMonthSvg(gf)}
      <h2>各市场与自身历史基准相比</h2>
      <small>以各市场自身历史基准为零点，横条表示相对变化率 (当期 / 基准 − 1)，按未舍入值计算；基准为零或缺测时取消相对变化。${G.omittedCount > 0 ? `（展示前 6 个市场，其余 ${G.omittedCount} 个见附录）` : ''}</small>
      ${geoBarsHtml}
      <p>${G.aboveCount} 个经营市场高于自身历史基准。${G.higherAbsLowerRel ? `${esc(G.higherAbsLowerRel.name)}绝对报道占比为 ${gprFmt(G.higherAbsLowerRel.gpr)}，高于${esc(gf.name)}，但仍低于其自身的 ${gprFmt(G.higherAbsLowerRel.baseline)} 基准（${signed1(G.higherAbsLowerRel.relPct)}%）。` : ''}报道占比的绝对水平与偏离常态的程度需要分开判断。</p>
      <aside class="callout"><h3>对企业基础分 B 有何影响？</h3><p>${geoImpactBody}</p></aside>
      <small>来源：${extLink('https://www.matteoiacoviello.com/gpr.htm', 'Caldara 与 Iacoviello GPR ↗')}　·　原值、百分点差、相对基准变化与异动分 G 已分列呈现。</small>`
  })

  // --- PAGE 6: 行业监管与核查 ---
  const layerSummary = [
    ['已确认近期/在途', R.layers.confirmed.length ? `${R.layers.confirmed.length} 项已确认新增义务计入 +A（共 +${fmt(S.known)} 分）。` : '未观察到已确认 90 日内新增或过渡期在途计分义务（+A = 0.00）。'],
    ['适用待核', R.pendingChecklist.length ? `${[...new Set(R.pendingChecklist.map(x => x.name))].join('、')}共 ${R.pendingChecklist.length} 笔业务（占出口 ${pct(S.pending)}）监管适用性待核，上浮区间 ≤ +${fmt(S.extra)}。` : '当前全部经营组合监管适用性已核（待核 0.00%）。'],
    ['存量与前瞻草案', `${R.layers.stock.length ? R.layers.stock.length + ' 项存量参考；' : '本包无存量增补记录（无新增不等于无既有准入要求）；'}${R.layers.drafts.length ? R.layers.drafts.length + ' 项前瞻草案（不直接加分）。' : '无前瞻草案。'}`],
    ['近 30 日行业观察', R.newsCount ? `${R.newsCount} 份同品类公开 WTO 通报（${R.uniqueEventCount} 件去重事件），匹配经营市场与商品范围 ${R.localMatchedCount} 份。观察资讯不直接参与评分。` : '近 30 日窗口内无同品类公开 WTO 通报（未收录不代表零监管风险）。']
  ]

  const cardsHtml = R.layers.news.length
    ? R.layers.news.map(n => `<div class="card">
        <div class="card-top">
          <span class="gold">${esc(n.date)}　·　${esc(n.issuingNames)}　·　${esc(n.matchedProducts)}</span>
          ${link(n.source, n.symbol)}
        </div>
        <h3>${esc(n.title)}</h3>
        <p>${esc(n.summary)}</p>
        <p class="card-meta"><b>匹配与边界：</b>${esc(n.matchReason)}。${n.conditions ? esc(n.conditions) + ' ' : ''}<br><b>核查动作：</b>${esc(n.nextAction)}</p>
      </div>`).join('')
    : '<p class="muted" style="margin:12px 0">近 30 日窗口内未收录符合条件的同品类公开 WTO 文件；未收录不能推断相关市场无新政策或既有要求已放宽。</p>'

  const confirmedExtraHtml = R.layers.confirmed.length
    ? `<h2>已确认新增 / 过渡在途义务</h2>` + R.layers.confirmed.map(e => `<div class="card">
        <div class="card-top"><span class="gold">已确认计分 · +${fmt(e.points)} 分</span>${link(e.source, e.symbol || e.eventId)}</div>
        <h3>${esc(e.title || e.obligationKey || e.eventId)}</h3>
        <p class="card-meta">涉及业务：${e.lines.map(id => { const [iso, hs] = id.split('/'); return esc((snapshot.markets.find(m => m.iso === iso)?.name || iso) + ' ' + (model.GOODS_SHORT[hs] || hs)) }).join('、')} · 首次确认 ${esc(e.firstConfirmed || e.visible)}</p>
      </div>`).join('')
    : ''

  pages.push({
    tag: '同行业通报',
    body: `<h1>${esc(R.headline)}</h1>
      <small>${esc(R.windowStart)} — ${esc(R.windowEnd)}　·　按 WTO 分发日期筛选，补遗按文件单列，去重事件按事件编号合并</small>
      ${redHtml}
      <div class="stat-banner">
        <div>同品类文件<strong>${R.newsCount} 份</strong>近 30 日公开样本内</div>
        <div>去重事件<strong>${R.uniqueEventCount} 件</strong>按事件编号合并</div>
        <div>匹配经营业务<strong>${R.localMatchedCount} 份</strong>需核对实际型号</div>
      </div>
      <div class="mini40">${layerSummary.map(([k, v]) => `<div><b>${esc(k)}</b><span>${esc(v)}</span></div>`).join('')}</div>
      ${confirmedExtraHtml}
      ${cardsHtml}
      <small>来源：${extLink('https://eping.wto.org/en/Search', 'WTO ePing ↗')}　/　点击通报编号查看官方原文。通报日、采纳日与生效日可能不同；行业资讯与计分义务分别统计。</small>
      <aside class="callout">
        <h3>留给企业核对</h3>
        <p>${R.checkActions.map((act, i) => `${i + 1}. ${esc(act)}`).join('<br>')}</p>
      </aside>`
  })

  // --- PAGE 7 (or last): 数据口径与复核附录 ---
  const auditRowsHtml = A.items.map(x => {
    const lineLo = (num(x.wE) ? x.wE : 0) + x.wLo
    const lineHi = (num(x.wE) ? x.wE : x.weight * 100) + x.wHi
    const statusTags = []
    if (x.red) statusTags.push('红灯')
    if (x.alert > 85) statusTags.push('预警')
    else if (x.alert > 75) statusTags.push('关注')
    if (x.E === null) statusTags.push('环境缺测')
    if (x.open) statusTags.push('监管待核')
    return `<tr>
      <td>${esc(x.name)}</td>
      <td>${esc(x.productName)} (${esc(x.hs)})</td>
      <td>${pct(x.weight)}</td>
      <td>${fmt(x.E)} <small style="display:inline;font-size:11px">(${fmt1(x.L)}/${fmt1(x.G)})</small></td>
      <td>${fmt(x.wE)}</td>
      <td>[${fmt(x.wLo)}, ${fmt(x.wHi)}]</td>
      <td>${Math.abs(lineHi - lineLo) < 1e-6 ? fmt(lineLo) : fmt(lineLo) + '–' + fmt(lineHi)}</td>
      <td>${statusTags.length ? esc(statusTags.join(' · ')) : '已核'}</td>
    </tr>`
  }).join('')

  const alertRows = A.items.filter(x => x.alert > 75)
  const alertHtml = alertRows.length
    ? alertRows.map(x => `<p>${esc(x.name)} · ${esc(x.productName)}（${esc(x.hs)}）　占比 ${pct(x.weight)}　海运 L ${fmt(x.L)} / 地缘 G ${fmt(x.G)}　（${x.alert > 85 ? '预警 >85' : '关注 75–85'}）</p>`).join('')
    : '<p class="muted">当前无触发单项预警（>85）或关注（75–85）的经营业务。</p>'

  const pendingDetailHtml = R.pendingChecklist.length
    ? R.pendingChecklist.map(x => `<p><b>${esc(x.name)} · ${esc(x.productName)}（${esc(x.hs)}）</b>　占比 ${pct(x.weight)}　潜在上浮 ≤ +${fmt(x.upside)}<br><span class="muted">${esc(x.reason)}${x.obligations.length ? ' · ' + x.obligations.map(o => [o.symbol, o.title, o.reason].filter(Boolean).map(esc).join(' · ') + ' ' + link(o.source)).join('；') : ' · 暂无可核原文'}</span></p>`).join('')
    : '<p class="muted">当前无监管待核业务。</p>'

  pages.push({
    tag: '复核附录',
    body: `<h1>计算复核与数据溯源附录</h1>
      <small>本页提供逐行可手算复核明细与快照哈希验真，与前端看板、浏览器预览共享同一计算内核（DADA-v2.0）。</small>
      <h2>逐行计算明细</h2>
      <div class="table-wrap"><table class="audit">
        <thead><tr>
          <th>市场</th><th>商品</th><th>出口占比</th><th>环境 E (L/G)</th><th>基础 w·E</th><th>监管附加</th><th>封顶前小计</th><th>状态</th>
        </tr></thead>
        <tbody>
          ${auditRowsHtml}
          <tr style="font-weight:700;background:#f6f3ed">
            <td colspan="4">组合合计（封顶前 → 封顶后，总分上限 100 · 监管上限 ${A.cap}）</td>
            <td>${fmt(S.base)}</td>
            <td>[${fmt(S.known)}, ${fmt(S.known + S.extra)}]</td>
            <td>[${A.beforeCap.map(fmt).join(', ')}]</td>
            <td>${esc(A.display)}</td>
          </tr>
        </tbody>
      </table></div>
      <h2>单项预警与关注明细</h2>
      ${alertHtml}
      <h2>待核业务核查清单</h2>
      ${pendingDetailHtml}
      <div class="hash-box">
        <b>快照溯源：</b>批次 ${esc(meta.batchId)} · 月度截至 ${esc(meta.monthly)} · WTO 截至 ${esc(meta.wto)}<br>
        <b>公开展示 JSON SHA-256：</b>${esc(meta.sha256)}<br><b>课程固定快照：</b>本页面不执行实时数据更新，后端未部署。<br>
        <b>原始来源：</b>${extLink('https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Ports_Data/FeatureServer/0', 'IMF PortWatch Daily Ports Data ↗')}（项目组月度汇总及同比/异动变换；${extLink('https://www.imf.org/en/About/copyright-and-terms', 'IMF 条款')}） · ${extLink('https://www.matteoiacoviello.com/gpr_country.htm', 'Caldara & Iacoviello 国别 GPR ↗')}（历史基准及偏离变换；${extLink('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}） · ${extLink('https://eping.wto.org/en/Search', 'WTO ePing ↗')}<br>
        <b>使用边界：</b>综合指数反映相对各国自身历史的环境异动与近期监管增量压力；区间表示证据不确定性而非统计置信区间；关联金额仅作体量映射不代表预计损失；仅供监测参考，不构成法律或投资意见。
      </div>`
  })

  const totalPages = String(pages.length).padStart(2, '0')
  const sectionsHtml = pages.map((pg, idx) => {
    const numStr = String(idx + 1).padStart(2, '0')
    return `<section class="page" data-page="${idx + 1}">
      <header class="phead"><b>◉　D A D A　/　企业经营监测</b><span>暴露报告　·　${esc(pg.tag)}</span></header>
      ${pg.body}
      <footer class="pfoot"><span>${esc(meta.company)}${meta.isSimulated?" · 模拟":""} / 月度 ${esc(meta.monthly)} · WTO ${esc(meta.wto)}</span><span style="white-space:nowrap">P4.1 / DADA-v2.0 · ${numStr} / ${totalPages}</span></footer>
    </section>`
  }).join('\n')

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(meta.company)} · 企业风险暴露报告</title>
<style>${css}@media print{section.page:first-of-type h2{margin-top:7px}section.page:first-of-type p{margin-block:3px}}</style></head>
<body><button class="print-btn" onclick="window.print()">打印 / 保存 PDF</button>
<article class="report-doc">${sectionsHtml}</article></body></html>`
}

function riskDocument(portfolio) {
  return renderReportDocument(data, portfolio)
}

if (typeof module !== 'undefined') module.exports = {renderReportDocument}
