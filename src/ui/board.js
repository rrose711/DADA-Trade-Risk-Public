'use strict';
(() => {
  const $ = s => document.querySelector(s)
  const $$ = s => Array.from(document.querySelectorAll(s))
  const byId = id => document.getElementById(id)
  const num = Number.isFinite
  const lastOf = arr => arr && arr.length ? arr[arr.length - 1] : null
  const prevOf = arr => arr && arr.length >= 2 ? arr[arr.length - 2] : null
  const GOODS_LABEL = {'8415':'家用空调 · 8415','8418':'家用冰箱及制冷设备 · 8418','8507':'储能电池 · 8507','850760':'锂离子电池 · 850760'}
  const GOODS_SHORT = {'8415':'空调','8418':'冷藏设备','8507':'储能电池','850760':'锂离子电池'}
  const LAYER_LEGENDS = {
    environment: '低 — 高 · 相对自身历史',
    logistics: '低 — 高 · 港口活动异常',
    gpr: '低 — 高 · 国别 GPR 异常',
    regulation: '钛金 · 近 90 日有相关通报',
    exposure: '低 — 高 · 按市场业务加权的 P4.1 环境与已确认监管暴露'
  }
  const HAIER_PRESET = [
    {iso:'DEU',hs:'8415',value:40},
    {iso:'GBR',hs:'8418',value:15},
    {iso:'VNM',hs:'8415',value:20},
    {iso:'EGY',hs:'8415',value:15},
    {iso:'EGY',hs:'8418',value:10}
  ]

  const state = {
    nav: 'public',
    mode: 'globe',
    layer: 'environment',
    selectedIso: null,
    compareIso: '',
    chartKey: 'callYoY',
    heroTrendTab: 0,
    spotlightIso: null,
    exploreCategory: '8415',
    exploreScope: 'all',
    watchList: new Set(),
    noticeIso: '',
    noticeHs: '',
    noticeScope: 'all',
    portfolio: null,
    company: '',
    sample: false,
    searchIndex: -1
  }

  const insight = byId('insight')
  const boardEl = byId('businessBoard')
  const panel = byId('panel')
  const panelContent = byId('panel-content')
  const searchInput = byId('search')
  const searchList = byId('search-list')
  const atlasHost = byId('atlas')
  const announcement = byId('announcement')

  function announce(msg) {
    if (announcement) announcement.textContent = msg
  }

  function optionsHtml(pairs, selected) {
    return pairs.map(([k, v]) => `<option value="${esc(k)}"${k === selected ? ' selected' : ''}>${esc(v)}</option>`).join('')
  }
  const countryPairs = data.markets.map(m => [m.iso, `${m.name} · ${m.iso}`])
  const productPairs = Object.entries(GOODS_LABEL)

  function openDrawer(title, subtitle, bodyHtml, onClose) {
    panelContent.innerHTML = `<div class="modal-head"><div><h2>${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div><button type="button" data-close aria-label="关闭">×</button></div>${bodyHtml}`
    panelContent.querySelector('[data-close]').onclick = () => panel.close()
    panel.onclose = () => {
      if (typeof onClose === 'function') onClose()
      if (!document.body.classList.contains('enterprise') && state.nav !== 'public') {
        setNavActive(state.portfolio && state.nav === 'monitor' ? 'monitor' : 'public')
      } else if (document.body.classList.contains('enterprise')) {
        setNavActive('monitor')
      }
    }
    if (!panel.open) panel.showModal()
    panel.scrollTop = 0
  }

  function setNavActive(key) {
    state.nav = key
    $$('nav [data-nav]').forEach(btn => btn.setAttribute('aria-current', btn.dataset.nav === key ? 'true' : 'false'))
  }

  // Initialize map-meta
  byId('map-meta').innerHTML = `<strong><i></i>${data.markets.length} 个市场 · P4.1 / DADA-v2.0 · 课程固定快照</strong>
    <span>月度 ${esc(data.through.monthly)}　/　WTO 截至 ${esc(data.through.wto)} · 批次 ${esc(data.batchId)}</span>`

  // Create persistent 3D/2D Atlas
  const atlas = createAtlas(atlasHost, data, iso => {
    selectMarket(iso, true)
  })

  function computeExposureValues() {
    const map = new Map()
    if (!state.portfolio) return map
    for (const m of state.portfolio.r.markets) {
      if (num(m.base) && m.share > 0) {
        map.set(m.iso, Math.min(100, m.interval[0] / m.share))
      }
    }
    return map
  }

  function syncAtlas(move = false) {
    const positions = new Set(state.portfolio ? state.portfolio.r.markets.map(m => m.iso) : [])
    const values = computeExposureValues()
    const iso = document.body.classList.contains('enterprise') ? state.spotlightIso : state.selectedIso
    atlas.set({
      mode: state.mode,
      iso,
      other: !document.body.classList.contains('enterprise') && state.compareIso ? state.compareIso : null,
      dimension: state.layer,
      move,
      positions,
      values
    })
  }

  function setViewMode(mode) {
    state.mode = mode
    document.documentElement.dataset.mode = mode === 'flat' ? 'flat' : ''
    $$('.segmented [data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === mode)))
    syncAtlas(false)
  }

  function chooseLayer(layer) {
    if (layer === 'exposure' && !state.portfolio) {
      openBusinessDrawer()
      return
    }
    if (layer === 'exposure' && state.layer === 'exposure' && state.portfolio) {
      openExposureJumpDrawer()
      return
    }
    state.layer = layer
    $$('#layers [data-layer]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.layer === layer)))
    byId('legend-label').textContent = LAYER_LEGENDS[layer] || LAYER_LEGENDS.environment
    syncAtlas(false)
  }

  function openExposureJumpDrawer() {
    const {r} = state.portfolio
    const rows = r.markets.slice().sort((a, b) => b.share - a.share).map(m => {
      const lo = m.interval[0], hi = m.interval[1]
      const scoreText = hi===lo ? `${fmt(lo)} 分` : `${fmt(lo)}–${fmt(hi)} 分`
      return `<button type="button" class="outline" style="display:flex;justify-content:space-between;width:100%;margin:8px 0" data-jump="${esc(m.iso)}">
        <b>${nameOf(m.iso)}</b><span>业务 ${pct(m.share)}</span><span>${scoreText}　↗</span>
      </button>`
    }).join('')
    openDrawer('企业暴露 · 经营市场', '点击市场在地球上定位并查看当期明细；未核市场以区间保留，不按零分处理。',
      rows + '<p class="support" style="margin-top:12px">各市场封顶前贡献合计后按上限 100 封顶得到企业综合暴露指数。</p>')
    panelContent.querySelectorAll('[data-jump]').forEach(b => {
      b.onclick = () => {
        panel.close()
        selectMarket(b.dataset.jump, true)
      }
    })
  }

  // Compute top 4 home observations (exact p40 alternating logistics/gpr ranking)
  function topObservations() {
    const seen = new Set()
    const items = []
    const series = [
      ['logistics', 'L', 'callYoY', 'callBaseline'],
      ['gpr', 'G', 'gpr', 'gprBaseline']
    ]
    for (let round = 0; round < 2; round++) {
      for (const [kind, key, field, base] of series) {
        const rows = data.markets
          .map(m => {
            const cur = lastOf(m.months)
            return {iso: m.iso, kind, score: m.environment[key], value: cur?.[field], base: cur?.[base]}
          })
          .filter(r => !seen.has(r.iso) && [r.value, r.base, r.score].every(num))
          .sort((a, b) => b.score - a.score)
        if (rows.length) {
          seen.add(rows[0].iso)
          items.push(rows[0])
        }
      }
    }
    return items
  }

  function watchGraphSvg(points, kind) {
    const fmtVal = v => !num(v) ? '—' : kind === 'gpr' ? v.toFixed(3) + '%' : (v > 0 ? '+' : '') + (v * 100).toFixed(2) + '%'
    const vals = points.map(p => p.v).filter(num)
    if (vals.length < 2) return ''
    const hi = Math.max(...vals), lo = Math.min(...vals), span = (hi - lo) || 0.001
    const W = 240, H = 76
    const xOf = i => 6 + (i / Math.max(1, points.length - 1)) * (W - 12)
    const yOf = v => 8 + ((hi - v) / span) * (H - 16)
    let path = ''
    let pen = false
    const dots = []
    for (let i = 0; i < points.length; i++) {
      const v = points[i].v
      if (!num(v)) { pen = false; continue }
      const x = xOf(i), y = yOf(v)
      path += (pen ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1) + ' '
      pen = true
      dots.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i === points.length - 1 ? 3.5 : 2.1}"><title>${esc(points[i].month)} ${fmtVal(v)}</title></circle>`)
    }
    return `<div class="watch-graph">
      <div class="watch-ticks"><span>${fmtVal(hi)}</span><span>${fmtVal(lo)}</span></div>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="近 12 个月趋势">
        <path d="${path}" fill="none" stroke="currentColor" stroke-width="1.8"/>
        ${dots.join('')}
      </svg>
      <div class="watch-dates"><span>${esc(points[0].month)}</span><span>近 12 个月</span><span>${esc(points[points.length - 1].month)}</span></div>
    </div>`
  }

  function miniSparkSvg(xs) {
    const vs = xs.filter(num)
    if (vs.length < 2) return ''
    const lo = Math.min(...vs), span = Math.max(0.001, Math.max(...vs) - lo)
    let d = '', pen = false
    for (let i = 0; i < xs.length; i++) {
      if (!num(xs[i])) { pen = false; continue }
      d += (pen ? 'L' : 'M') + (i / Math.max(1, xs.length - 1) * 51).toFixed(1) + ' ' + (17 - (xs[i] - lo) / span * 15).toFixed(1) + ' '
      pen = true
    }
    return `<svg class="mini" viewBox="0 0 53 19" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`
  }

  function renderPublicHome() {
    document.body.classList.remove('enterprise')
    boardEl.hidden = true
    const obs = topObservations()
    const fmtVal = (v, kind) => !num(v) ? '—' : kind === 'gpr' ? v.toFixed(3) + '%' : (v > 0 ? '+' : '') + (v * 100).toFixed(2) + '%'
    const listHtml = obs.map((r, i) => {
      const m = market(r.iso)
      const geo = r.kind === 'gpr'
      const field = geo ? 'gpr' : 'callYoY'
      const pts = m.months.slice(-12).map(x => ({month: x.month, v: x[field]}))
      const title = `${m.name} · ${geo ? '国别 GPR 报道占比' : '代表港靠港次数同比'}`
      const meta = `${geo ? '地缘政治' : '海运物流'} · 历史基准 ${fmtVal(r.base, r.kind)} · 异常分 ${r.score.toFixed(1)}`
      return `<li class="watch">
        <details name="dada-trends"${i === 0 ? ' open' : ''}>
          <summary class="update">
            <strong>${esc(title)}</strong>
            <span class="metric">${fmtVal(r.value, r.kind)} <i aria-hidden="true"></i></span>
            <span class="watch-meta">${esc(meta)}</span>
          </summary>
          ${watchGraphSvg(pts, r.kind)}
        </details>
        <button type="button" class="watch-link" data-jump-obs="${esc(r.iso)}" data-kind="${esc(r.kind)}" aria-label="查看${esc(title)}详情">↗</button>
      </li>`
    }).join('')

    insight.innerHTML = `<div class="kicker"><span>本期观察</span><span>${esc(data.through.monthly)}</span></div>
      <h2 class="heading">值得关注的变化</h2>
      <ul class="updates">${listHtml || '<li class="empty">当前快照无可展示观察。</li>'}</ul>
      <div class="intro-actions">
        <button type="button" class="primary" data-action="start">创建我的分析</button>
        <button type="button" class="outline" data-action="sample">体验海尔智家 · 模拟业务</button>
      </div>
      <div class="market-summary">
        <strong>覆盖市场</strong>
        <button type="button" class="quiet" id="markets-list">查看全部 ${data.markets.length} 个市场 <span>↗</span></button>
      </div>`

    insight.querySelector('[data-action=start]').onclick = () => openBusinessDrawer()
    insight.querySelector('[data-action=sample]').onclick = () => loadHaierSample()
    insight.querySelector('#markets-list').onclick = () => openMarketsGridDrawer()
    insight.querySelectorAll('[data-jump-obs]').forEach(btn => {
      btn.onclick = () => {
        const kind = btn.dataset.kind
        state.chartKey = kind === 'gpr' ? 'gpr' : 'callYoY'
        chooseLayer(kind === 'gpr' ? 'gpr' : 'logistics')
        selectMarket(btn.dataset.jumpObs, true)
      }
    })
  }

  function marketChartSvg(m, other, key) {
    const metaMap = {
      callYoY: ['靠港次数同比', 'callBaseline', v => (v > 0 ? '+' : '') + (v * 100).toFixed(2) + '%'],
      tonYoY: ['估算进口吨位同比', 'tonBaseline', v => (v > 0 ? '+' : '') + (v * 100).toFixed(2) + '%'],
      gpr: ['地缘报道占比 GPR', 'gprBaseline', v => v.toFixed(3) + '%']
    }
    const [title, baseKey, fmtV] = metaMap[key] || metaMap.callYoY
    const pRows = m.months.slice(-12)
    const sRows = other ? other.months.slice(-12) : []
    const allNums = [
      ...pRows.flatMap(r => [r[key], r[baseKey]]),
      ...sRows.flatMap(r => [r[key], r[baseKey]])
    ].filter(num)
    if (!allNums.length) return '<p class="empty">该指标暂无可比较月度数据。</p>'
    const lo = Math.min(0, ...allNums), hi = Math.max(0.001, ...allNums), span = (hi - lo) || 0.001
    const W = 380, H = 132, xOf = i => 10 + (i / Math.max(1, pRows.length - 1)) * (W - 20), yOf = v => 14 + ((hi - v) / span) * (H - 34)
    function makePath(rows, k) {
      let d = '', pen = false
      for (let i = 0; i < rows.length; i++) {
        const v = rows[i]?.[k]
        if (!num(v)) { pen = false; continue }
        d += (pen ? 'L' : 'M') + xOf(i).toFixed(1) + ' ' + yOf(v).toFixed(1) + ' '
        pen = true
      }
      return d
    }
    const cur = lastOf(pRows)
    const curBase = cur?.[baseKey]
    return `<div class="graph">
      <strong>${esc(m.name)} · ${title}　${num(cur?.[key]) ? fmtV(cur[key]) : '缺测'}</strong>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(m.name)}${title}">
        <line class="axis" x1="10" y1="${yOf(0).toFixed(1)}" x2="${W - 10}" y2="${yOf(0).toFixed(1)}"/>
        ${baseKey ? `<path class="base" fill="none" stroke-width="1.2" d="${makePath(pRows, baseKey)}"/>` : ''}
        <path class="primary-line" fill="none" stroke-width="2" d="${makePath(pRows, key)}"/>
        ${other ? `<path class="secondary-base" fill="none" stroke-width="1.1" d="${makePath(sRows, baseKey)}"/><path class="compare-line" fill="none" stroke-width="1.8" d="${makePath(sRows, key)}"/>` : ''}
        <text x="10" y="${H - 4}">${esc(pRows[0]?.month || '')}</text>
        <text x="${W - 10}" y="${H - 4}" text-anchor="end">${esc(cur?.month || '')}</text>
      </svg>
      <div class="graph-output">虚线基准：${num(curBase) ? fmtV(curBase) : '缺测'}${other ? ` · 蓝线对照：${esc(other.name)} ${num(lastOf(sRows)?.[key]) ? fmtV(lastOf(sRows)[key]) : '缺测'}` : ''}</div>
    </div>`
  }

  function renderMarketDetail(iso) {
    const m = market(iso)
    const ev = core.evaluateMarket(data, iso)
    const other = state.compareIso && state.compareIso !== iso ? market(state.compareIso) : null
    const ms12 = m.months.slice(-12)
    const cur = lastOf(ms12)
    const compareChoices = [['', '不对照其他市场'], ...data.markets.filter(x => x.iso !== iso).map(x => [x.iso, x.name])]

    insight.innerHTML = `<div class="detail-top">
        <div>
          <div class="kicker"><span>${esc(m.iso)} · ${esc(m.port)}</span></div>
          <h2 class="heading">${esc(m.name)}</h2>
        </div>
        <button type="button" class="quiet" id="back-home">← 返回本期观察</button>
      </div>
      <div class="env-head"><strong>${fmt(ev.E)}</strong><span>综合环境异动分 / 100</span></div>
      <p class="support">${legend}</p>
      <div class="metrics">
        <button type="button" class="metric-row" data-chart-pick="callYoY">
          <div>海运物流 L<small>靠港同比 ${num(cur?.callYoY) ? signedPct2(cur.callYoY) : '缺测'}</small></div>
          <div class="metric-figure">${miniSparkSvg(ms12.map(x => x.callYoY))}<span>${fmt(ev.L)}</span></div>
          <span>${!num(ev.L) ? '缺测' : ev.L > 85 ? '预警' : ev.L > 75 ? '关注' : '常规'}</span>
        </button>
        <button type="button" class="metric-row" data-chart-pick="gpr">
          <div>地缘政治 G<small>报道占比 ${gprFmt(cur?.gpr)}</small></div>
          <div class="metric-figure">${miniSparkSvg(ms12.map(x => x.gpr))}<span>${fmt(ev.G)}</span></div>
          <span>${!num(ev.G) ? '缺测' : ev.G > 85 ? '预警' : ev.G > 75 ? '关注' : '常规'}</span>
        </button>
      </div>
      <div class="charttabs">
        ${[['callYoY','靠港同比'],['tonYoY','进口吨位'],['gpr','地缘 GPR']].map(([k, t]) =>
          `<button type="button" class="${state.chartKey === k ? 'active' : ''}" data-ck="${k}">${t}</button>`
        ).join('')}
      </div>
      <div class="compare-row">
        <select id="compare-select" aria-label="对照市场">${optionsHtml(compareChoices, state.compareIso)}</select>
      </div>
      ${marketChartSvg(m, other, state.chartKey)}
      <div class="prod-status">
        <h3>四类商品 P4.1 监管状态（单品参考）</h3>
        ${ev.products.map(p => {
          const status = (p.red ? '重大准入红灯 · ' : '') + (p.draft ? '前瞻草案 · ' : '') + (p.reason || (p.open ? '待核' : p.lo > 0 ? `已确认 +${fmt(p.lo)}` : '已核 · 未见新增压力'))
          return `<div class="prod-item"><span>${esc(GOODS_SHORT[p.hs])} (${esc(p.hs)})</span><small>${esc(status)}</small></div>`
        }).join('')}
      </div>
      <p class="small-note">数据来源：${sources}</p>`

    insight.querySelector('#back-home').onclick = () => {
      state.selectedIso = null
      state.compareIso = ''
      renderPublicHome()
      syncAtlas(false)
    }
    insight.querySelectorAll('[data-ck]').forEach(b => {
      b.onclick = () => { state.chartKey = b.dataset.ck; renderMarketDetail(iso) }
    })
    insight.querySelectorAll('[data-chart-pick]').forEach(b => {
      b.onclick = () => {
        state.chartKey = b.dataset.chartPick
        chooseLayer(b.dataset.chartPick === 'gpr' ? 'gpr' : 'logistics')
        renderMarketDetail(iso)
      }
    })
    insight.querySelector('#compare-select').onchange = e => {
      state.compareIso = e.target.value
      renderMarketDetail(iso)
      syncAtlas(false)
    }
  }

  function selectMarket(iso, fly = true) {
    if (!market(iso)) return
    if (document.body.classList.contains('enterprise')) {
      state.spotlightIso = iso
      renderEnterpriseInsight()
      syncAtlas(fly)
      return
    }
    state.selectedIso = iso
    renderMarketDetail(iso)
    syncAtlas(fly)
  }

  function heroSparkSvg(m, key, baseKey) {
    const a = m.months.slice(-12).map(t => t[key])
    const base = lastOf(m.months)?.[baseKey]
    const v = a.filter(num)
    if (v.length < 2) return ''
    const hi = Math.max(...v, num(base) ? base : -Infinity)
    const lo = Math.min(...v, num(base) ? base : Infinity)
    const y = n => 8 + 46 * (hi - n) / (hi - lo || 1)
    const x = j => 4 + 172 * j / Math.max(1, a.length - 1)
    let path = '', pen = false
    for (let j = 0; j < a.length; j++) {
      if (!num(a[j])) { pen = false; continue }
      path += (pen ? 'L' : 'M') + x(j).toFixed(1) + ' ' + y(a[j]).toFixed(1) + ' '
      pen = true
    }
    const lastV = lastOf(a)
    return `<svg viewBox="0 0 180 64" role="img" aria-label="近十二个月变化">
      ${num(base) ? `<path stroke="currentColor" opacity=".45" stroke-dasharray="3 4" d="M0 ${y(base).toFixed(1)}H180"/>` : ''}
      <path fill="none" stroke="currentColor" stroke-width="2.2" d="${path}"/>
      ${num(lastV) ? `<circle fill="currentColor" cx="${x(a.length - 1).toFixed(1)}" cy="${y(lastV).toFixed(1)}" r="3.6"/>` : ''}
    </svg>`
  }

  function renderEnterpriseBoard() {
    if (!state.portfolio) {
      openBusinessDrawer()
      return
    }
    document.body.classList.add('enterprise')
    boardEl.hidden = false
    setNavActive('monitor')

    const {r, title} = state.portfolio
    const ownMarkets = r.markets.map(m => market(m.iso))
    const isInterval = r.high > r.low

    const warningItems = r.items.filter(x => x.alert > 85)
    const watchItems = r.items.filter(x => x.alert > 75 && x.alert <= 85)
    const warnNames = [...new Set(warningItems.map(x => market(x.iso).name))]
    const pendingItems = r.items.filter(x => x.open)
    const pendingMarkets = [...new Set(pendingItems.map(x => market(x.iso).name))]

    const heroSignals = [
      {key:'callYoY', base:'callBaseline', k:'L', name:'靠港次数同比', tag:'海运物流', fmt:v => signedPct2(v)},
      {key:'gpr', base:'gprBaseline', k:'G', name:'地缘报道占比', tag:'地缘政治', fmt:v => gprFmt(v)}
    ].map(s => {
      const candidates = ownMarkets
        .filter(m => num(lastOf(m.months)?.[s.key]) && num(m.environment[s.k]))
        .sort((a, b) => b.environment[s.k] - a.environment[s.k])
      return {...s, m: candidates[0] || null}
    })
    const activeSig = heroSignals[state.heroTrendTab] || heroSignals[0]

    const redHtml = r.redShare > 0
      ? `<div class="red-banner"><strong>重大准入红灯 · ${pct(r.redShare)}</strong>${r.items.filter(x => x.red).map(x =>
          `${label(x)}（${pct(x.weight)}）：${x.obligations.filter(e => e.red).map(e => `${esc(e.title || e.symbol || e.eventId)} ${link(e.source)}`).join('；')}`
        ).join(' ｜ ')}</div>`
      : ''

    boardEl.innerHTML = `<div class="boardTop">
        <div>
          <div class="crumb">经营监测　/　${esc(title)}</div>
          <h1>企业全球风险看板</h1>
          <small>P4.1 / ${esc(r.version)} · ${r.markets.length} 个经营市场　/　${r.products.length} 个品类　·　WTO 截至 ${esc(data.through.wto)}</small>
        </div>
        <div class="actions37">
          <button type="button" class="primary" data-full-report>查看报告 · 保存 PDF ↗</button>
          <button type="button" class="outline" data-edit-business>修改业务</button>
        </div>
      </div>
      ${redHtml}
      <div class="hero37">
        <div class="boardTotal">
          <span>综合风险暴露指数</span>
          <strong id="score" class="${isInterval ? 'interval' : ''}">${esc(r.display)}${!isInterval && r.pending === 0 && r.envGap === 0 ? ' <em>/ 100</em>' : ''}</strong>
          <small>环境覆盖 ${pct(r.coverage)} · 上限 100</small>
        </div>
        <div class="alert40">
          <button type="button" data-alert40>
            <span>单项预警涉及的业务　↗</span>
            <strong>${pct(r.warning)}</strong>
            <small>${warningItems.length ? `${esc(warnNames.join('、'))} / ${warnNames.length} 个市场${r.watch > 0 ? ' · 关注 ' + pct(r.watch) : ''}` : (r.watch > 0 ? '关注 75–85 涉及 ' + pct(r.watch) : '可见单项均未超过 85 分')}</small>
          </button>
        </div>
        <div class="signal39">
          <div class="tabs39">
            ${heroSignals.map((t, j) => `<button type="button" aria-pressed="${state.heroTrendTab === j}" data-trend39="${j}">${t.tag}</button>`).join('')}
            <small>${esc(data.through.monthly)}</small>
          </div>
          ${activeSig?.m ? `<button type="button" class="read39" data-jump-signal="${esc(activeSig.m.iso)}" data-sig-layer="${activeSig.k === 'L' ? 'logistics' : 'gpr'}">
            <div>${esc(activeSig.m.name)} · ${activeSig.name} ↗<strong>${activeSig.fmt(lastOf(activeSig.m.months)?.[activeSig.key])}</strong></div>
            ${heroSparkSvg(activeSig.m, activeSig.key, activeSig.base)}
          </button>
          <small>近 12 个月 · 虚线为历史基准 ${num(lastOf(activeSig.m.months)?.[activeSig.base]) ? activeSig.fmt(lastOf(activeSig.m.months)[activeSig.base]) : '缺测'}</small>`
          : '<p class="empty">暂无可比较月度数据</p>'}
        </div>
        <div class="resolve39">
          <span>${r.pending > 0 ? '监管待核 / 区间状态' : r.envGap > 0 ? '环境缺测 / 区间状态' : '本期评分覆盖'}</span>
          <h3>${r.pending > 0 ? `${pendingMarkets.length === 1 ? esc(pendingMarkets[0]) : pendingMarkets.length + ' 个市场'} · ${pct(r.pending)} 业务待核` : r.envGap > 0 ? `${pct(r.envGap)} 业务环境数据缺测` : `${r.markets.length} 个市场均可单点评分`}</h3>
          <small>${r.pending > 0 ? `待核潜在上浮 ≤ +${fmt(r.extra)}` : r.envGap > 0 ? `环境覆盖 ${pct(r.coverage)}，缺测项按区间保留` : '当前无监管待核或环境缺测区间'}</small>
          <button type="button" data-detail39>${r.pending > 0 ? '查看待核业务' : '查看市场明细'} →</button>
        </div>
      </div>`

    boardEl.querySelector('[data-full-report]').onclick = () => showReport()
    boardEl.querySelector('[data-edit-business]').onclick = () => openBusinessDrawer()
    boardEl.querySelector('[data-alert40]').onclick = () => {
      const renderGroup = (heading, list) => `<div class="modal-block"><h3>${heading}　${pct(list.reduce((s, x) => s + x.weight, 0))}</h3>` +
        (list.length ? list.map(x => `<p>${label(x)}　${pct(x.weight)}<br>海运物流 ${fmt(x.L)} · 地缘政治 ${fmt(x.G)}</p>`).join('') : '<p>当前没有匹配的业务。</p>') + '</div>'
      openDrawer('哪些业务触发了预警？', '按每笔业务最高可见单项分计一次（>85 预警，75–85 关注）。提醒不改变综合分，占比不代表预计损失。',
        renderGroup('预警 · 超过 85 分', warningItems) + renderGroup('关注 · 超过 75 至 85 分', watchItems))
    }
    boardEl.querySelectorAll('[data-trend39]').forEach(b => {
      b.onclick = () => { state.heroTrendTab = Number(b.dataset.trend39); renderEnterpriseBoard() }
    })
    const sigBtn = boardEl.querySelector('[data-jump-signal]')
    if (sigBtn) {
      sigBtn.onclick = () => {
        chooseLayer(sigBtn.dataset.sigLayer)
        selectMarket(sigBtn.dataset.jumpSignal, true)
      }
    }
    boardEl.querySelector('[data-detail39]').onclick = () => {
      if (r.pending > 0) {
        openDrawer('待核业务清单', '以下业务监管适用性尚未完全确认，按 P4.1 口径以区间保留，绝不补零或重加权。',
          `<div class="modal-block">${pendingLines(r)}</div><p class="support">占比按经营行计算，业务上浮为封顶前贡献。公开行业资讯不直接作为适用依据。</p>`)
      } else {
        openExposureJumpDrawer()
      }
    }

    // Measure hero board height for CSS workspace split
    requestAnimationFrame(() => {
      document.documentElement.style.setProperty('--bh', Math.round(boardEl.getBoundingClientRect().height) + 'px')
    })

    renderEnterpriseInsight()
    if (state.layer === 'environment') chooseLayer('exposure')
    else syncAtlas(false)
  }

  function renderEnterpriseInsight() {
    const {r} = state.portfolio
    const vm = reportModel.buildViewModel(data, state.portfolio, core, typeof PUBLIC_CAPTIONS !== 'undefined' ? PUBLIC_CAPTIONS : {})
    const S = vm.summary
    const R = vm.regulatory

    // Spotlight card when user clicks a market on the globe
    let spotHtml = ''
    if (state.spotlightIso) {
      const sm = market(state.spotlightIso)
      const inBiz = r.markets.find(x => x.iso === state.spotlightIso)
      const ev = core.evaluateMarket(data, state.spotlightIso)
      spotHtml = `<div id="spotBoard">
        <button type="button" class="quiet" data-board-all>返回全部市场 ×</button>
        <h3>${esc(sm.name)} · ${esc(sm.port)}</h3>
        <p>${inBiz ? `经营业务占比 ${pct(inBiz.share)} · 封顶前贡献 ${Math.abs(inBiz.interval[1] - inBiz.interval[0]) < 1e-6 ? fmt(inBiz.interval[0]) : fmt(inBiz.interval[0]) + '–' + fmt(inBiz.interval[1])} 分` : '当前未填报该市场经营业务（仅展示监测环境信号）'}</p>
        <p>环境分 E ${fmt(ev.E)}　·　海运物流 L ${fmt(ev.L)}　·　地缘政治 G ${fmt(ev.G)}</p>
      </div>`
    }

    const batchLine = S.batchDelta && S.batchDelta.changes.length
      ? `对照上一批（WTO 截至 ${esc(S.batchDelta.through.wto)}）：` + S.batchDelta.changes.map(c => {
          const parts = []
          if (c.L) parts.push(`物流 ${fmt(c.L[0])} → ${fmt(c.L[1])}`)
          if (c.G) parts.push(`地缘 ${fmt(c.G[0])} → ${fmt(c.G[1])}`)
          if (c.E) parts.push(`环境 ${fmt(c.E[0])} → ${fmt(c.E[1])}`)
          return `${esc(c.name)} ${parts.join(' / ')}`
        }).join('；') + (num(S.batchDelta.bDelta) ? `。按当前组合，基础分 B 变动 ${signed2(S.batchDelta.bDelta)} 分。` : '。')
      : ''

    // Market exposure expandable rows (sorted by share desc)
    const maxMarketShare = Math.max(0.01, ...r.markets.map(m => m.share))
    const marketsHtml = r.markets.slice().sort((a, b) => b.share - a.share).map(m => {
      const mItems = r.items.filter(x => x.iso === m.iso)
      const isWarn = mItems.some(x => x.alert > 85)
      const isWatch = !isWarn && mItems.some(x => x.alert > 75)
      const isOpen = mItems.some(x => x.open)
      const tag = isWarn ? '预警' : isWatch ? '关注' : isOpen ? '待核' : ''
      const lo = m.interval[0], hi = m.interval[1]
      const scoreDisp = m.base === null ? '缺测' : hi===lo ? `${fmt(lo)} 分` : `${fmt(lo)}–${fmt(hi)}`
      const mk = market(m.iso)
      const barW = Math.min(100, (m.share / maxMarketShare) * 100)
      return `<details class="market37" data-key37="${esc(m.iso)}"${state.spotlightIso === m.iso ? ' open' : ''}>
        <summary>
          <b>${esc(mk.name)}${tag ? `<small class="mark40 ${isWarn ? 'hot40' : ''}">${tag}</small>` : ''}</b>
          <i><u class="${isWarn ? '' : 'biz37'}" style="width:${barW.toFixed(1)}%"></u></i>
          <span>${pct1(m.share)}<small>${scoreDisp}</small></span>
        </summary>
        <div class="market37-body">
          <div class="dims-line">海运物流 ${fmt1(mk.environment.L)}　·　地缘政治 ${fmt1(mk.environment.G)}　·　环境基础分 ${fmt1(mk.environment.value)}</div>
          ${mItems.map(x => `<div class="cell37">
            <span>${esc(GOODS_SHORT[x.hs])} (${esc(x.hs)}) · ${pct(x.weight)}</span>
            <span>基础 ${fmt(x.wE)} · 附加 [${fmt(x.wLo)}, ${fmt(x.wHi)}]</span>
          </div>`).join('')}
          <div style="margin-top:6px"><button type="button" class="quiet" data-focus-iso="${esc(m.iso)}">在地图定位 ${esc(mk.name)} ↗</button></div>
        </div>
      </details>`
    }).join('')

    // Category concentration bars
    const catsHtml = r.products.slice().sort((a, b) => b.share - a.share).map(p => {
      const depStr = Object.entries(p.dependency)
        .sort((a, b) => b[1] - a[1])
        .map(([iso, w]) => `${nameOf(iso)} ${pct(w)}`)
        .join(' · ')
      return `<div class="rank-block">
        <div class="rank">
          <span>${esc(GOODS_SHORT[p.hs] || p.hs)} (${esc(p.hs)})</span>
          <i><b style="width:${Math.min(100, p.share * 100).toFixed(1)}%"></b></i>
          <strong>${pct(p.share)}</strong>
        </div>
        <div class="rank-dep">${depStr}</div>
      </div>`
    }).join('')

    // Compact policy summary matching p40/style.css
    const policyRows = [
      ['已确认近期/在途', R.layers.confirmed.length ? `${R.layers.confirmed.length} 项计入 +A（+${fmt(r.known)} 分）` : '未观察到已确认 90 日内新增或过渡在途义务'],
      ['适用待核', R.pendingChecklist.length ? `${[...new Set(R.pendingChecklist.map(x => x.name))].join('、')} · ${pct(r.pending)} 业务待核（上浮 ≤ +${fmt(r.extra)}）` : '全部经营业务监管适用性已核'],
      ['存量与前瞻草案', `${R.layers.stock.length} 项存量参考 · ${R.layers.drafts.length} 项前瞻草案`],
      ['近 30 日行业观察', R.newsCount ? `${R.newsCount} 份同品类公开文件（${R.localMatchedCount} 份匹配经营市场与商品范围），不直接计分` : '窗口内无同品类公开文件']
    ]

    insight.innerHTML = `${spotHtml}
      <div class="summary40">
        <h3>本期分项观察 <button type="button" data-method40>计算口径 ↗</button></h3>
        <div class="metrics40">
          <div>
            <small>市场环境基础分 B</small>
            <b>${fmt(r.base)}</b>
            <div class="track40">${num(r.base) ? `<i style="width:${Math.min(100, r.base).toFixed(1)}%"></i>` : ''}</div>
          </div>
          <div>
            <small>已确认监管附加 +A</small>
            <b>${fmt(r.known)}</b>
            <div class="track40"><i style="width:${Math.min(100, (r.known / 25) * 100).toFixed(1)}%"></i></div>
          </div>
          <div>
            <small>待核潜在上浮 +U</small>
            <b>${r.extra > 0 ? '+' + fmt(r.extra) : '0.00'}</b>
            <div class="track40"><i style="width:${Math.min(100, (r.extra / 25) * 100).toFixed(1)}%"></i></div>
          </div>
        </div>
        <p>${legend}。先按出口占比加权求和，最后封顶 100；待核项不按零计算，也不悄悄重加权。</p>
        ${batchLine ? `<p class="delta-line">${batchLine}</p>` : ''}
      </div>
      <div class="overview">
        <h3>市场暴露</h3>
        <p>按出口占比排列，列出 P4.1 封顶前贡献。展开市场查看明细。</p>
        ${marketsHtml}
      </div>
      <div class="cat-section">
        <h3>品类集中度</h3>
        ${catsHtml}
      </div>
      <details class="amount-box"${state.portfolio.amount ? ' open' : ''}>
        <summary>年度出口总额折算（选填，不改变风险分）</summary>
        <div class="amount-controls">
          <input id="amount" type="number" min="0" step="any" aria-label="年度出口总额" placeholder="输入年度出口总额" value="${esc(state.portfolio.amount)}">
          <select id="currency" aria-label="币种">${optionsHtml(['USD','CNY','EUR','JPY'].map(k => [k, k]), state.portfolio.currency)}</select>
        </div>
        <div id="money" class="amount-result"></div>
      </details>
      <div class="policy40">
        <div class="policy40-head">
          <h3>贸易监管观察</h3>
          <button type="button" class="quiet" data-open-notices>查看监管动态 →</button>
        </div>
        ${policyRows.map(([k, v]) => `<p><b>${esc(k)}</b><span>${esc(v)}</span></p>`).join('')}
      </div>`

    const clearSpot = insight.querySelector('[data-board-all]')
    if (clearSpot) clearSpot.onclick = () => { state.spotlightIso = null; renderEnterpriseInsight(); syncAtlas(false) }

    insight.querySelector('[data-method40]').onclick = () => {
      openDrawer('综合风险暴露指数 · P4.1 计算口径', '底座 + 附加 + 区间模型（DADA-v2.0），先加权求和、最后封顶 100，单项预警与红灯独立披露。',
        `<div class="modal-block"><h3>核心公式</h3>
          <p>每笔业务得分 = 出口占比 w × [环境基础分 E + 监管附加区间 [lo, hi]]；其中环境分 E = (2/3)L + (1/3)G，监管附加分上限 C = 25（离散档位 0 / 5 / 12.5 / 25）。</p>
          <p>${legend}。</p></div>
        <div class="modal-block"><h3>权重理由与三道平衡阀</h3>
          <p>1. 环境底座 L:G = 2:1 承接原 40%:20% 设定，实物流动（靠港）权重高于媒体情绪（GPR）；跨 220 个有值市场月敏感性试算显示 2/3、60%、50% 均值高度稳定（35.04–35.39），在无真实损失标签下保持原比例不主观偏移。</p>
          <p>2. 监管增量上限 C = 25 配合严格区间 [lo, hi]，既消除旧版单格缺失一票否决（整盘瘫痪为「待核」），又守住证据缺口绝不补零、绝不悄悄重加权的底线。</p>
          <p>3. 单项预警（>85 / 75–85）与重大准入红灯（禁令或未获强制许可）独立披露，避免大盘加权或上限封顶稀释单一市场的极端风险。</p></div>
        <div class="modal-block"><h3>当前组合逐行分解</h3>${calculation(r)}</div>`)
    }

    insight.querySelectorAll('[data-focus-iso]').forEach(b => {
      b.onclick = () => selectMarket(b.dataset.focusIso, true)
    })

    insight.querySelector('[data-open-notices]').onclick = () => {
      state.noticeScope = 'own'
      openNoticesDrawer()
    }

    const amountInput = insight.querySelector('#amount')
    const currencySelect = insight.querySelector('#currency')
    const moneyOut = insight.querySelector('#money')
    function syncAmount() {
      state.portfolio.amount = amountInput.value
      state.portfolio.currency = currencySelect.value
      const val = Number(amountInput.value)
      state.portfolio.r = core.evaluatePortfolio(data, state.portfolio.lines, {annualAmount: val})
      moneyOut.textContent = (amountInput.validity.badInput || (amountInput.value && !state.portfolio.r.amountView))
        ? '请输入有效正数'
        : amount(state.portfolio.r, state.portfolio.currency)
    }
    amountInput.oninput = currencySelect.onchange = syncAmount
    syncAmount()
  }

  // Extended P4.1 optional scope questions inside Business Drawer
  function scopeCell(line, choice) {
    if (!choice) return null
    const cells = data.extended.filter(x => x.iso === line.iso && x.hs === line.hs)
    return cells.find(x => {
      const keys = Object.keys(x.answers)
      const vals = Object.values(x.answers)
      switch (choice) {
        case '1': case '4': return keys.length === 0
        case '5': return keys.length === 2 && vals.every(v => v === true)
        case '6': case '7': return vals.includes(false)
        case '8': return vals.includes(true)
        default: return false
      }
    }) || null
  }

  function scopeChoicesFor(line) {
    const choices = [['', '标准商品']]
    if (line.iso === 'JPN' && line.hs === '850760') choices.push(['1', '充电宝 · 填写电芯体积能量密度（选填）'])
    if (line.iso === 'KOR' && line.hs === '8415') choices.push(['4', '环保制冷剂 · 未核'], ['5', '两项均适用'], ['6', '排除安装条件'])
    if (line.iso === 'USA' && ['8415', '8418'].includes(line.hs)) choices.push(['7', '未参与自愿标签'])
    if (line.hs === '8507' && data.extended.some(x => x.iso === line.iso && x.hs === line.hs)) choices.push(['8', '仅生产 / 进口'])
    return choices.filter(([k]) => !k || scopeCell(line, k))
  }

  function applyScope(line, choice, density) {
    delete line.scope
    delete line.usage
    line.answers = {}
    if (!choice) return
    const cell = scopeCell(line, choice)
    if (!cell) throw Error('适用条件已变更，请重选')
    line.scope = choice
    line.usage = cell.usage
    line.answers = {...cell.answers}
    if (choice === '1') {
      line.answers['jp-is-power-bank'] = true
      if (num(density) && density >= 0) line.answers['jp-cell-energy-density-wh-l'] = density
    }
  }

  function commitPortfolio(lines, companyName, isSample) {
    const cleanLines = lines.map(x => ({...x, answers: {...x.answers}}))
    const prevAmount = isSample ? '' : (state.portfolio?.amount || '')
    const prevCurrency = state.portfolio?.currency || 'USD'
    const r = core.evaluatePortfolio(data, cleanLines, {annualAmount: Number(prevAmount)})
    state.company = companyName
    state.sample = isSample
    state.spotlightIso = null
    state.portfolio = {
      r,
      lines: cleanLines,
      title: (companyName || '我的企业') + (isSample ? ' · 模拟业务，非实际经营数据' : ''),
      currency: prevCurrency,
      amount: prevAmount
    }
  }

  function loadHaierSample() {
    commitPortfolio(HAIER_PRESET, '海尔智家', true)
    if (panel.open) panel.close()
    renderEnterpriseBoard()
    announce('已载入海尔智家模拟业务')
  }

  function openBusinessDrawer(extraRow) {
    // Deep-clone local working draft so Esc never corrupts active portfolio
    const draft = state.portfolio
      ? state.portfolio.lines.map(x => ({...x, answers: {...x.answers}}))
      : [{iso:'USA', hs:'8415', value:null, answers:{}}]
    if (extraRow?.iso) draft.push({iso:extraRow.iso, hs:extraRow.hs || '8415', value:null, answers:{}})
    let companyName = state.company

    openDrawer('业务监测', '按全年出口业务分配占比，合计 100%。仅在本页计算，刷新后清除。', `
      <label style="margin-bottom:10px">企业名称（选填）<input id="company" placeholder="例如：海尔智家" value="${esc(companyName)}"></label>
      <div id="rows"></div>
      <div id="allocation"></div>
      <div class="form-actions">
        <button type="button" class="outline" id="add-row">＋ 添加业务行</button>
        <button type="button" class="primary" id="apply-btn" data-run>生成监测摘要</button>
        <button type="button" class="quiet" id="load-sample">体验海尔示例</button>
        ${state.portfolio ? '<button type="button" class="quiet" id="reset-portfolio">重置分析</button>' : ''}
      </div>`)

    const rowsHost = panelContent.querySelector('#rows')
    const allocEl = panelContent.querySelector('#allocation')
    const applyBtn = panelContent.querySelector('#apply-btn')
    panelContent.querySelector('#company').oninput = e => { companyName = e.target.value }

    function preview() {
      const sum = draft.reduce((s, x) => s + (num(x.value) && x.value > 0 ? x.value : 0), 0)
      try {
        if (rowsHost.querySelector('.density:invalid')) throw Error('电芯体积能量密度不能为负')
        const r = core.evaluatePortfolio(data, draft)
        allocEl.textContent = `已分配 ${sum.toFixed(1)}% / 100% · 可生成分析（草稿预览：${r.display}）`
        applyBtn.disabled = false
      } catch (err) {
        const remain = 100 - sum
        allocEl.textContent = `已分配 ${sum.toFixed(1)}% / 100%${remain > 0.01 ? ' · 还需分配 ' + remain.toFixed(1) + '%' : ''} · ${err.message}`
        applyBtn.disabled = true
      }
    }

    function renderRows() {
      rowsHost.innerHTML = draft.map((line, i) => {
        const choices = scopeChoicesFor(line)
        const density = line.answers?.['jp-cell-energy-density-wh-l']
        const densityStr = line.rawDensity !== undefined ? line.rawDensity : (num(density) ? String(density) : '')
        const hasExt = choices.length > 1
        const extHtml = hasExt ? `<details${line.scope ? ' open' : ''}>
          <summary>商品特征 · 可跳过</summary>
          <div class="questions">
            <label>适用条件<select class="scope" aria-label="适用条件">${optionsHtml(choices, line.scope || '')}</select></label>
            ${line.scope === '1' ? `<label>电芯体积能量密度 (Wh/L)<input class="density" type="number" min="0" step="any" placeholder="例如 400（可跳过）" value="${esc(densityStr)}"></label>` : ''}
          </div>
        </details>` : '<span></span>'
        return `<div class="business-row" data-idx="${i}">
          <label>市场<select data-field="iso">${optionsHtml(countryPairs, line.iso)}</select></label>
          <label>商品品类<select data-field="hs">${optionsHtml(productPairs, line.hs)}</select></label>
          <label>出口业务占比 %<input data-field="value" type="number" min="0" step="any" placeholder="占比 %" value="${num(line.value) ? line.value : ''}"></label>
          <div class="supplement">${extHtml}<button type="button" class="xrow" data-remove="${i}">移除</button></div>
        </div>`
      }).join('')

      rowsHost.querySelectorAll('.business-row').forEach((el, i) => {
        el.oninput = e => {
          const t = e.target
          const iso = el.querySelector('[data-field=iso]').value
          const hs = el.querySelector('[data-field=hs]').value
          const val = el.querySelector('[data-field=value]').valueAsNumber
          if (t.dataset.field === 'iso' || t.dataset.field === 'hs') {
            draft[i] = {iso, hs, value: val, answers: {}}
            return renderRows()
          }
          draft[i].iso = iso
          draft[i].hs = hs
          draft[i].value = val
          const scopeSel = el.querySelector('.scope')
          const densityInp = el.querySelector('.density')
          if (densityInp) draft[i].rawDensity = densityInp.value
          else delete draft[i].rawDensity
          if (scopeSel) {
            try {
              applyScope(draft[i], scopeSel.value, densityInp ? densityInp.valueAsNumber : NaN)
            } catch (err) {
              allocEl.textContent = err.message
              applyBtn.disabled = true
              return
            }
            if (t === scopeSel) return renderRows()
          }
          preview()
        }
        el.querySelector('[data-remove]').onclick = () => {
          draft.splice(i, 1)
          renderRows()
        }
      })
      preview()
    }

    panelContent.querySelector('#add-row').onclick = () => {
      draft.push({iso:'USA', hs:'8415', value:null, answers:{}})
      renderRows()
    }
    panelContent.querySelector('#load-sample').onclick = () => loadHaierSample()
    const resetBtn = panelContent.querySelector('#reset-portfolio')
    if (resetBtn) {
      resetBtn.onclick = () => {
        state.portfolio = null
        state.company = ''
        state.sample = false
        state.spotlightIso = null
        panel.close()
        setNavActive('public')
        chooseLayer('environment')
        renderPublicHome()
      }
    }
    applyBtn.onclick = () => {
      commitPortfolio(draft, companyName, false)
      panel.close()
      renderEnterpriseBoard()
    }
    renderRows()
  }

  function openExploreDrawer() {
    setNavActive('select')
    openDrawer('市场探索', '无需企业档案。选择商品即可对比全部 20 个市场；区间重叠时不作强行排名。', `<div class="x36">
      <label style="margin-bottom:12px">商品品类<select id="exp-hs">${optionsHtml(productPairs, state.exploreCategory)}</select></label>
      <div id="exp-body"></div>
    </div>`)

    const hsSel = panelContent.querySelector('#exp-hs')
    const body = panelContent.querySelector('#exp-body')

    function renderList() {
      state.exploreCategory = hsSel.value
      const ownIsos = new Set(state.portfolio ? state.portfolio.r.items.filter(x => x.hs === state.exploreCategory).map(x => x.iso) : [])
      const allRows = core.exploreCategory(data, state.exploreCategory, [...state.watchList])
      const envs = allRows.map(x => market(x.iso).environment.value).filter(num).sort((a, b) => a - b)
      const mid = Math.floor(envs.length / 2)
      const med = envs.length ? (envs.length % 2 ? envs[mid] : (envs[mid - 1] + envs[mid]) / 2) : null
      const alertCnt = allRows.filter(x => x.warning > 0).length
      const unownedCnt = allRows.filter(x => !ownIsos.has(x.iso)).length
      const watchCnt = allRows.filter(x => x.watched).length

      const filtered = allRows.filter(x =>
        state.exploreScope === 'unowned' ? !ownIsos.has(x.iso)
          : state.exploreScope === 'watch' ? x.watched
          : true
      )

      body.innerHTML = `<div class="band40">
          <div><small>当前市场</small><b>${filtered.length} 个</b></div>
          <div><small>异动分中位数</small><b>${num(med) ? med.toFixed(1) : '—'}</b></div>
          <div><small>物流或地缘预警</small><b>${alertCnt} 个</b></div>
        </div>
        <p>${legend}。单项超过 85 预警，超过 75 至 85 关注；监管单列。</p>
        <div class="tools36">
          <button type="button" data-scope36="all" aria-pressed="${state.exploreScope === 'all'}">全部 ${allRows.length}</button>
          <button type="button" data-scope36="unowned" aria-pressed="${state.exploreScope === 'unowned'}">未经营该品类 ${unownedCnt}</button>
          <button type="button" data-scope36="watch" aria-pressed="${state.exploreScope === 'watch'}">候选关注 ${watchCnt}</button>
        </div>
        ${filtered.map(x => {
          const mk = market(x.iso)
          const {value:E, L, G} = mk.environment
          const peak = Math.max(L ?? -1, G ?? -1)
          const badge = peak > 75 ? `<div class="badge40">${peak > 85 ? '预警' : '关注'} · ${(L ?? -1) >= (G ?? -1) ? '海运物流' : '地缘政治'} ${peak.toFixed(1)}</div>` : ''
          const regText = (x.redShare > 0 ? '重大准入红灯 · ' : '') + (x.draftShare > 0 ? '前瞻草案 · ' : '') + (x.pending > 0 ? '商品监管 · 依据待核' : x.known > 0 ? `商品监管 · 已确认 +${fmt(x.known)}` : '商品监管 · 已核无新增压力')
          const momText = num(x.monthlyChange) ? `环境分较上月 ${signed1(x.monthlyChange)}` : '上月环境分缺测'
          return `<article data-market36="${esc(x.iso)}">
            <div class="top36">
              <button type="button" data-inspect36="${esc(x.iso)}">${esc(mk.name)} ↗</button>
              <span class="score-pill">${esc(x.display)}</span>
              <button type="button" data-watch36="${esc(x.iso)}" aria-pressed="${x.watched}">${x.watched ? '已关注' : '＋ 关注'}</button>
            </div>
            <div class="metrics36">
              <div>环境 <b>${fmt1(E)}</b><i><u style="width:${num(E) ? Math.min(100, E).toFixed(1) : 0}%"></u></i></div>
              <div>物流 <b>${fmt1(L)}</b><i><u style="width:${num(L) ? Math.min(100, L).toFixed(1) : 0}%"></u></i></div>
              <div>地缘 <b>${fmt1(G)}</b><i><u style="width:${num(G) ? Math.min(100, G).toFixed(1) : 0}%"></u></i></div>
            </div>
            ${badge}
            <div class="reg36">${esc(regText)} · ${esc(momText)}</div>
            <div class="x36-actions">
              <button type="button" data-add36="${esc(x.iso)}">已有业务，带入草稿</button>
            </div>
          </article>`
        }).join('') || '<p class="empty">当前筛选条件下暂无匹配市场。</p>'}`

      body.querySelectorAll('[data-scope36]').forEach(b => {
        b.onclick = () => { state.exploreScope = b.dataset.scope36; renderList() }
      })
      body.querySelectorAll('[data-watch36]').forEach(b => {
        b.onclick = () => {
          const iso = b.dataset.watch36
          if (state.watchList.has(iso)) state.watchList.delete(iso)
          else state.watchList.add(iso)
          renderList()
        }
      })
      body.querySelectorAll('[data-inspect36]').forEach(b => {
        b.onclick = () => { panel.close(); selectMarket(b.dataset.inspect36, true) }
      })
      body.querySelectorAll('[data-add36]').forEach(b => {
        b.onclick = () => openBusinessDrawer({iso: b.dataset.add36, hs: state.exploreCategory})
      })
    }

    hsSel.onchange = renderList
    renderList()
  }

  function openNoticesDrawer() {
    setNavActive('notices')
    const caps = typeof PUBLIC_CAPTIONS !== 'undefined' ? PUBLIC_CAPTIONS : {}
    openDrawer('监管动态', `WTO ePing　/　快照截至 ${esc(data.through.wto)}`, `
      <div class="tools38">
        <label>市场<select id="nt-iso">${optionsHtml([['', '全部市场'], ...countryPairs], state.noticeIso)}</select></label>
        <label>商品<select id="nt-hs">${optionsHtml([['', '全部商品'], ...productPairs], state.noticeHs)}</select></label>
        <label>范围<select id="nt-scope">${optionsHtml([['all', '全部业务范围'], ...(state.portfolio ? [['own', '仅看当前经营业务']] : [])], state.noticeScope)}</select></label>
      </div>
      <div class="actions38">
        <button type="button" id="nt-clear">清除筛选</button>
      </div>
      <div id="nt-body"></div>`)

    const isoSel = panelContent.querySelector('#nt-iso')
    const hsSel = panelContent.querySelector('#nt-hs')
    const scopeSel = panelContent.querySelector('#nt-scope')
    const body = panelContent.querySelector('#nt-body')

    const cells = data.markets.flatMap(m => core.evaluateMarket(data, m.iso).products)
    const pending = cells.filter(p => p.open && p.hi > p.lo).length

    function renderNotices() {
      state.noticeIso = isoSel.value
      state.noticeHs = hsSel.value
      state.noticeScope = scopeSel.value

      const baseItems = state.noticeScope === 'own' && state.portfolio ? state.portfolio.r.items : data.standard
      const filteredItems = baseItems.filter(x => (!state.noticeIso || x.iso === state.noticeIso) && (!state.noticeHs || x.hs === state.noticeHs))
      const endMs = Date.parse(data.through.wto + 'T00:00:00Z')
      const startMs = endMs - 29 * 86400000
      const scopeHsSet = new Set(filteredItems.map(x => x.hs))
      const ownItems = state.portfolio ? state.portfolio.r.items : []
      const list = (data.news || []).filter(n => {
        const dMs = Date.parse(n.date + 'T00:00:00Z')
        if (!safeWto(n.source) || !num(dMs) || dMs > endMs || dMs < startMs) return false
        if (state.noticeIso && !(n.markets || []).includes(state.noticeIso)) return false
        if (state.noticeHs && !(n.matches || []).some(m => m.hs === state.noticeHs)) return false
        if (state.noticeScope === 'own' && state.portfolio) {
          return (n.matches || []).some(m => scopeHsSet.has(m.hs))
        }
        return true
      })
      const uniqEv = new Set(list.map(n => n.event || n.id)).size
      body.innerHTML = `<div class="context38">近 30 日行业资讯 · ${list.length} 份文件 · ${uniqEv} 个事件。资讯含已排除的近似商品，通报日期不等于生效日期；行业资讯不直接参与企业评分。当前 ${cells.length} 个市场×商品单元中有 ${pending} 个因资料待核保留上浮区间，录入对应业务后可在看板查看待核明细。</div>` +
        (list.map(n => {
          const cap = Object.prototype.hasOwnProperty.call(caps, n.id) ? caps[n.id] : null
          const marketsText = (n.markets || []).map(id => market(id) ? market(id).name : id).join('、')
          const relevantMatches = state.noticeHs
            ? (n.matches || []).filter(m => m.hs === state.noticeHs)
            : state.noticeScope === 'own' && state.portfolio
              ? (n.matches || []).filter(m => scopeHsSet.has(m.hs))
              : (n.matches || [])
          const hsList = [...new Set(relevantMatches.map(m => m.hs))]
          const hsText = hsList.map(h => `${GOODS_SHORT[h] || h} (${h})`).join(' / ')
          const {reason,allExcluded} = reportModel.noticeScope(n.markets || [], relevantMatches, ownItems)
          const statusText = allExcluded || reason === 'excluded' ? '相关品类已排除适用，不纳入企业暴露'
            : !state.portfolio ? '同品类公开行业资讯（不直接参与评分，请按原文核对范围）'
            : reason === 'candidate' ? '匹配当前经营市场与品类（需按原文核对具体型号与生效日）'
            : reason === 'other-product' ? '涉及经营市场，但该市场未填报文件所涉品类'
            : reason === 'no-market' ? '行业观察，当前企业未填报该市场经营业务'
            : '文件涉及市场待核'
          return `<div class="notice-row">
            <header><strong>${esc(n.symbol)}</strong><span>${esc(n.date)}</span><span>${esc(marketsText)}</span></header>
            <h3>${esc(cap?.[1] || n.title)}</h3>
            <p>${esc(hsText)}</p>
            <div class="status38">${esc(statusText)}</div>
            ${cap?.[2] ? `<p>${esc(cap[2])}${cap[3] ? ' ' + esc(cap[3]) : ''}</p>` : ''}
            ${n.scope ? `<p>原文范围：${esc(n.scope)}</p>` : ''}
            ${n.officialHs?.length ? `<p>原文 HS：${esc(n.officialHs.join('、'))}</p>` : ''}
            ${link(n.source)}
          </div>`
        }).join('') || '<p class="empty">当前筛选条件下近 30 日无公开 WTO 行业资讯。</p>')
    }

    isoSel.onchange = hsSel.onchange = scopeSel.onchange = renderNotices
    panelContent.querySelector('#nt-clear').onclick = () => {
      isoSel.value = ''
      hsSel.value = ''
      scopeSel.value = 'all'
      renderNotices()
    }
    renderNotices()
  }

  function openMarketsGridDrawer() {
    const items = data.markets.map(m => `<button type="button" data-pick-grid="${esc(m.iso)}">
      <b>${esc(m.name)}</b><small>${esc(m.iso)} · E ${fmt1(m.environment.value)}</small>
    </button>`).join('')
    openDrawer(`全部 ${data.markets.length} 个监测市场`, `月度截至 ${esc(data.through.monthly)}，点击任意市场在地球定位并查看明细。`,
      `<div class="market-grid">${items}</div>`)
    panelContent.querySelectorAll('[data-pick-grid]').forEach(b => {
      b.onclick = () => { panel.close(); selectMarket(b.dataset.pickGrid, true) }
    })
  }

  function openSourcesDrawer() {
    openDrawer('数据来源与快照说明', `模型版本 DADA-v2.0（底座 + 附加 + 区间）`, `
      <div class="modal-block">
        <h3>课程公开展示 · 固定快照</h3><p>本页面使用已固定发布的课程数据，不执行联网采集；原定时更新后端未部署在该网站。经营信息仅在访客浏览器内计算。</p>
        <p>批次编号：${esc(data.batchId)}</p>
        <p>月度数据截至：${esc(data.through.monthly)}　·　WTO 通报截至：${esc(data.through.wto)}</p>
        <p style="word-break:break-all">公开展示 JSON SHA-256：${esc(data.sha256)}</p><p style="word-break:break-all">源归档快照 SHA-256：${esc(data.originalSnapshotHash)}</p>
      </div>
      <div class="modal-block">
        <h3>权威原始来源</h3>
        <ul class="source-list">
          <li>${extLink('https://portwatch.imf.org/', 'IMF PortWatch ↗')} — IMF PortWatch Daily Ports Data（<a href="https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Ports_Data/FeatureServer/0" target="_blank" rel="noopener">具体数据层</a>），2026-12-27 检查，截至 2026-11。项目组按代表港汇总日度观测、计算月度同比及相对历史异动分，仅公开衍生统计；适用 <a href="https://www.imf.org/en/About/copyright-and-terms" target="_blank" rel="noopener">IMF Statistical Data 使用条款</a>。</li>
          <li>${extLink('https://www.matteoiacoviello.com/gpr.htm', 'Caldara & Iacoviello GPR ↗')} — Dario Caldara & Matteo Iacoviello 国别地缘政治风险指数（<a href="https://www.matteoiacoviello.com/gpr_country.htm" target="_blank" rel="noopener">国别数据</a>），2026-12-27 检查，截至 2026-11。项目组按国别计算历史基准、相对偏离与异动分；数据适用 <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>。</li>
          <li>${extLink('https://eping.wto.org/en/Search', 'WTO ePing ↗')} — 世界贸易组织（WTO）ePing SPS & TBT Platform。仅保留公开通报编号、分发日期、官方链接等事实和本项目自撰摘要及适用性判断，不提供原始 API 响应或附件。<a href="https://www.wto.org/english/info_e/copyrights_permissions_e.htm" target="_blank" rel="noopener">WTO 版权使用说明</a>。</li><li>底图：Natural Earth 4.1.0 公有领域，world-atlas 2.0.2 countries-110m（ISC）；源拓扑已逐对象比对。<a href="THIRD_PARTY_NOTICES.txt" target="_blank" rel="noopener">第三方许可及完整归因</a>。</li>
        </ul>
      </div>
      <div class="modal-block">
        <h3>口径与隐私边界</h3>
        <p>${legend}。企业业务录入仅在当前浏览器内存中计算，不上传服务器，刷新即清除。</p>
      </div>`)
  }

  function showReport() {
    if (!state.portfolio) {
      openDrawer('生成分析报告', '请先录入企业经营业务或体验海尔模拟业务，再打开可打印的 6 维度分析报告。', `
        <div class="form-actions">
          <button type="button" class="primary" id="rep-start">录入经营业务</button>
          <button type="button" class="outline" id="rep-sample">体验海尔智家 · 模拟业务</button>
        </div>`)
      panelContent.querySelector('#rep-start').onclick = () => openBusinessDrawer()
      panelContent.querySelector('#rep-sample').onclick = () => { loadHaierSample(); showReport() }
      return
    }
    const html = riskDocument(state.portfolio)
    const inline = window.matchMedia('(max-width: 850px)').matches || /MicroMessenger/i.test(navigator.userAgent)
    if (!inline) {
      let opened
      try {
        opened = window.open('about:blank', '_blank')
        if (opened) {
          opened.opener = null
          const url = URL.createObjectURL(new Blob([html], {type:'text/html;charset=utf-8'}))
          setTimeout(() => URL.revokeObjectURL(url), 120000)
          opened.location.replace(url)
          return
        }
      } catch {
        // Some embedded browsers throw on open or navigation instead of returning null.
        opened?.close()
      }
    }
    openReportReader(html)
  }

  function openReportReader(html) {
    const reader = document.createElement('dialog')
    reader.id = 'report-reader'
    reader.setAttribute('aria-label', '分析报告')
    reader.style.cssText = `position:fixed;inset:0;z-index:10000;margin:0;border:0;padding:0;
      width:100%;height:100%;height:100dvh;max-width:none;max-height:none;overflow:hidden;
      display:flex;flex-direction:column;background:var(--panel);color:var(--ink)`
    reader.innerHTML = `
      <div style="flex:none;display:flex;align-items:center;justify-content:space-between;
        padding:env(safe-area-inset-top,0px) max(12px,env(safe-area-inset-right,0px)) 0 max(12px,env(safe-area-inset-left,0px));font-size:14px">
        <button type="button" data-back style="min-height:48px">← 返回看板</button>
        <button type="button" data-print disabled style="min-height:48px">打印 / 保存 PDF</button>
      </div>
      <iframe title="分析报告正文" style="flex:1 1 0;width:100%;height:0;min-height:0;border:0;background:white"></iframe>`
    const frame = reader.querySelector('iframe')
    const print = reader.querySelector('[data-print]')
    const root = document.documentElement
    const overflow = root.style.overflow
    const back = reader.querySelector('[data-back]')
    const close = () => {
      root.style.overflow = overflow
      reader.remove()
    }
    reader.onclose = close
    back.onclick = () => typeof reader.close === 'function' ? reader.close() : close()
    frame.onload = () => { print.disabled = !frame.contentDocument?.querySelector('article.report-doc') }
    print.onclick = () => {
      try {
        frame.contentWindow.print()
      } catch {
        // Printing is unavailable in some WebViews. Leave the report open.
      }
    }
    // Only the embedded copy has an external print button.
    frame.srcdoc = html.replace('</head>', '<style>.print-btn{display:none!important}</style></head>')
    document.body.append(reader)
    if (typeof reader.showModal === 'function') reader.showModal()
    else reader.setAttribute('open', '')
    root.style.overflow = 'hidden'
    back.focus({preventScroll:true})
  }

  // Searchbox live filtering + `/` keyboard shortcut
  function updateSearch() {
    const q = searchInput.value.trim().toLowerCase()
    if (!q) {
      searchList.hidden = true
      searchInput.setAttribute('aria-expanded', 'false')
      state.searchIndex = -1
      return
    }
    const hits = data.markets.filter(m =>
      m.name.toLowerCase().includes(q) ||
      (m.english || '').toLowerCase().includes(q) ||
      m.iso.toLowerCase().includes(q) ||
      (m.port || '').toLowerCase().includes(q)
    ).slice(0, 8)
    state.searchIndex = hits.length ? 0 : -1
    searchList.innerHTML = hits.length
      ? hits.map((m, i) => `<button type="button" role="option" data-hit="${esc(m.iso)}" aria-selected="${i === 0}"><span>${esc(m.name)}</span><small>${esc(m.iso)} · ${esc(m.port)}</small></button>`).join('')
      : '<div class="search-empty">未找到匹配的国家、ISO 或港口</div>'
    searchList.hidden = false
    searchInput.setAttribute('aria-expanded', 'true')
    searchList.querySelectorAll('[data-hit]').forEach(b => {
      b.onclick = () => {
        searchInput.value = ''
        searchList.hidden = true
        searchInput.setAttribute('aria-expanded', 'false')
        selectMarket(b.dataset.hit, true)
      }
    })
  }

  searchInput.oninput = updateSearch
  searchInput.onkeydown = e => {
    const opts = Array.from(searchList.querySelectorAll('[data-hit]'))
    if (e.key === 'Escape') {
      searchInput.value = ''
      updateSearch()
      searchInput.blur()
      return
    }
    if (!opts.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      state.searchIndex = (state.searchIndex + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length
      opts.forEach((o, i) => o.setAttribute('aria-selected', String(i === state.searchIndex)))
    } else if (e.key === 'Enter' && state.searchIndex >= 0) {
      e.preventDefault()
      opts[state.searchIndex].click()
    }
  }
  document.addEventListener('click', e => {
    if (!e.target.closest('.searchbox')) {
      searchList.hidden = true
      searchInput.setAttribute('aria-expanded', 'false')
    }
  })
  document.addEventListener('keydown', e => {
    if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) && !panel.open) {
      e.preventDefault()
      searchInput.focus()
    }
  })

  // Wire topbar & map controls
  window.addEventListener('resize', () => {
    if (document.body.classList.contains('enterprise') && !boardEl.hidden) {
      document.documentElement.style.setProperty('--bh', Math.round(boardEl.getBoundingClientRect().height) + 'px')
    }
  })
  byId('home').onclick = () => {
    if (panel.open) panel.close()
    state.selectedIso = null
    state.compareIso = ''
    state.spotlightIso = null
    setNavActive('public')
    if (state.layer === 'exposure') chooseLayer('environment')
    renderPublicHome()
    syncAtlas(false)
  }
  $$('nav [data-nav]').forEach(btn => {
    btn.onclick = () => {
      const k = btn.dataset.nav
      if (k === 'public') {
        if (panel.open) panel.close()
        state.selectedIso = null
        state.compareIso = ''
        setNavActive('public')
        if (state.layer === 'exposure') chooseLayer('environment')
        renderPublicHome()
        syncAtlas(false)
      } else if (k === 'monitor') {
        if (state.portfolio) {
          if (panel.open) panel.close()
          renderEnterpriseBoard()
        } else {
          setNavActive('monitor')
          openBusinessDrawer()
        }
      } else if (k === 'select') {
        openExploreDrawer()
      } else if (k === 'notices') {
        openNoticesDrawer()
      } else if (k === 'report') {
        showReport()
      }
    }
  })
  $$('.segmented [data-view]').forEach(b => { b.onclick = () => setViewMode(b.dataset.view) })
  byId('sources').onclick = () => openSourcesDrawer()
  $$('#layers [data-layer]').forEach(b => { b.onclick = () => chooseLayer(b.dataset.layer) })
  $$('.map-controls [data-zoom]').forEach(b => { b.onclick = () => atlas.zoom(Number(b.dataset.zoom)) })
  byId('reset-view').onclick = () => atlas.reset()

  // Expose controlled test hook without polluting production UI with debug buttons
  globalThis.__dadaTest = {
    getPortfolio: () => state.portfolio,
    loadPreset(key) {
      const base = HAIER_PRESET.map(x => ({...x, iso: key === 'ja' && x.iso === 'EGY' ? 'JPN' : x.iso}))
      let lines = base
      if (key === 'five') lines = [...base.map(x => ({...x, value: x.value * 0.95})), {iso:'USA', hs:'8415', value:5}]
      if (key === 'de') lines = [{iso:'DEU', hs:'8415', value:100}]
      commitPortfolio(lines, key === 'ha' ? '海尔智家' : key === 'ja' ? '海尔智家（日本对照）' : key === 'five' ? '海尔智家（五市场）' : '德国单市场', true)
      if (panel.open) panel.close()
      renderEnterpriseBoard()
    },
    applyCustom(lines, companyName) {
      commitPortfolio(lines, companyName, false)
      if (panel.open) panel.close()
      renderEnterpriseBoard()
    },
    openBusiness: openBusinessDrawer
  }

  // Initial render
  renderPublicHome()
  syncAtlas(false)
})()
