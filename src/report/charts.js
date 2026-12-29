'use strict'
const DadaReportCharts = (() => {
  const num = Number.isFinite
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
  const fmt2 = v => num(v) ? v.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2}) : '缺测'
  const fmt1 = v => num(v) ? v.toFixed(1) : '—'
  const signed1 = v => num(v) ? (v > 0 ? '+' : '') + v.toFixed(1) : '—'
  const pct1 = v => num(v) ? (v * 100).toFixed(1) + '%' : '—'
  const pct2 = v => num(v) ? (v * 100).toFixed(2) + '%' : '缺测'
  const gprFmt = v => num(v) ? v.toFixed(3) + '%' : '缺测'
  const PALETTE = ['#194944', '#497478', '#865330', '#52637a', '#73685c', '#3b5c58']

  // Page 1: Single-track segmented bar (B + confirmed +A + hatched +U / envGap, with 100 cap marker)
  function segmentedScoreBar(s) {
    const W = 696, H = 56, padL = 2, padR = 2, barY = 12, barH = 20
    const span = W - padL - padR
    const rawTotal = Math.max(100, s.beforeCap[1] || 0)
    const scaleMax = rawTotal > 100 ? Math.min(130, Math.ceil(rawTotal / 10) * 10) : 100
    const xOf = v => padL + (clamp(v, 0, scaleMax) / scaleMax) * span

    const segB = clamp(s.observedBase, 0, scaleMax)
    const segA = clamp(s.known, 0, Math.max(0, scaleMax - segB))
    const segU = clamp(s.extra, 0, Math.max(0, scaleMax - segB - segA))
    const segGap = clamp(s.envGapBand, 0, Math.max(0, scaleMax - segB - segA - segU))

    const xB = xOf(0), wB = xOf(segB) - xB
    const xA = xOf(segB), wA = xOf(segB + segA) - xA
    const xU = xOf(segB + segA), wU = xOf(segB + segA + segU) - xU
    const xG = xOf(segB + segA + segU), wG = xOf(segB + segA + segU + segGap) - xG
    const xCap = xOf(100)

    const ticks = scaleMax > 100 ? [0, 25, 50, 75, 100, scaleMax] : [0, 25, 50, 75, 100]
    const tickSvg = ticks.map(t => {
      const tx = xOf(t)
      const anchor = t === 0 ? 'start' : t === scaleMax ? 'end' : 'middle'
      return `<line x1="${tx.toFixed(1)}" y1="${barY + barH}" x2="${tx.toFixed(1)}" y2="${barY + barH + 5}" stroke="#9db0a9" stroke-width="1"/>
        <text x="${tx.toFixed(1)}" y="${H - 3}" text-anchor="${anchor}" fill="#526765" font-size="11" font-family="Arial,sans-serif">${t === 100 && scaleMax > 100 ? '100 封顶' : t}</text>`
    }).join('')

    const svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="企业综合风险暴露指数构成条">
      <defs>
        <pattern id="hatchU" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="#fffefa"/>
          <line x1="0" y1="0" x2="0" y2="6" stroke="#c49760" stroke-width="2.4"/>
        </pattern>
        <pattern id="hatchGap" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="#eef3ef"/>
          <line x1="0" y1="0" x2="0" y2="6" stroke="#6d827e" stroke-width="2.2"/>
        </pattern>
      </defs>
      <rect x="${padL}" y="${barY}" width="${span}" height="${barH}" rx="2" fill="#e9efec"/>
      ${wB > 0.5 ? `<rect x="${xB.toFixed(1)}" y="${barY}" width="${wB.toFixed(1)}" height="${barH}" fill="#194944"/>` : ''}
      ${wA > 0.5 ? `<rect x="${xA.toFixed(1)}" y="${barY}" width="${wA.toFixed(1)}" height="${barH}" fill="#965624"/>` : ''}
      ${wU > 0.5 ? `<rect x="${xU.toFixed(1)}" y="${barY}" width="${wU.toFixed(1)}" height="${barH}" fill="url(#hatchU)" stroke="#965624" stroke-width="1" stroke-dasharray="3 2"/>` : ''}
      ${wG > 0.5 ? `<rect x="${xG.toFixed(1)}" y="${barY}" width="${wG.toFixed(1)}" height="${barH}" fill="url(#hatchGap)" stroke="#526765" stroke-width="1" stroke-dasharray="3 2"/>` : ''}
      ${scaleMax > 100 ? `<line x1="${xCap.toFixed(1)}" y1="${barY - 5}" x2="${xCap.toFixed(1)}" y2="${barY + barH + 5}" stroke="#a63429" stroke-width="2" stroke-dasharray="4 2"/>` : ''}
      ${tickSvg}
    </svg>`

    const legend = `<div class="seg-legend">
      <span><i class="seg-swatch" style="background:#194944"></i>市场环境基础分 B：<b>${s.base === null ? '缺测（已观测 ' + fmt2(s.observedBase) + '）' : fmt2(s.base)}</b></span>
      <span><i class="seg-swatch" style="background:#965624"></i>已确认监管附加 +A：<b>${fmt2(s.known)}</b></span>
      <span><i class="seg-swatch hatch"></i>监管待核潜在上浮 +U：<b>${fmt2(s.extra)}</b></span>
      ${s.envGap > 0 ? `<span><i class="seg-swatch envgap"></i>环境缺测上界区间：<b>+${fmt2(s.envGapBand)}</b></span>` : ''}
    </div>`

    return `<div class="seg-wrap">${svg}${legend}</div>`
  }

  // Page 2: 100% Stacked Horizontal Bar for Category Dependency
  function categoryStackBar(depList, colorIndexByIso) {
    return `<div class="stack-bar">${depList.map((d, idx) => {
      const ci = colorIndexByIso.has(d.iso) ? colorIndexByIso.get(d.iso) : idx
      const bg = PALETTE[ci % PALETTE.length]
      const w = clamp(d.depShare * 100, 0, 100)
      const txt = d.depShare >= 0.16 ? `${esc(d.name)} ${pct1(d.depShare)}` : ''
      return `<div class="stack-seg" style="width:${w.toFixed(2)}%;background:${bg}">${txt}</div>`
    }).join('')}</div>`
  }

  // Page 3: 20-Market Ascending Distribution SVG Bar Chart
  function marketDistributionSvg(allSorted, median) {
    if (!allSorted.length) return '<p class="muted">当前样本缺少有效环境分数据。</p>'
    const W = 696, H = 224, topPad = 24, chartH = 122, baseY = topPad + chartH
    const n = allSorted.length
    const step = W / n
    const barW = Math.min(22, Math.max(10, step * 0.62))
    const maxVal = Math.max(100, ...allSorted.map(m => m.E))
    const yOf = v => baseY - (clamp(v, 0, maxVal) / maxVal) * chartH

    const bars = allSorted.map((m, i) => {
      const cx = i * step + step / 2
      const bh = Math.max(2, (clamp(m.E, 0, maxVal) / maxVal) * chartH)
      const by = baseY - bh
      const fill = m.own ? '#194944' : '#ccd8d4'
      const chars = Array.from(m.shortName)
      const labelSvg = chars.map((ch, k) => `<text x="${cx.toFixed(1)}" y="${(baseY + 15 + k * 14).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="${m.own ? '700' : '400'}" fill="${m.own ? '#153b39' : '#3d5250'}">${esc(ch)}</text>`).join('')
      return `<rect x="${(cx - barW / 2).toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" fill="${fill}"/>
        <text x="${cx.toFixed(1)}" y="${(by - 5).toFixed(1)}" text-anchor="middle" font-size="11" font-family="Arial,sans-serif" font-weight="${m.own ? '700' : '400'}" fill="${m.own ? '#153b39' : '#526765'}" stroke="#fffefa" stroke-width="3.5" paint-order="stroke">${Math.round(m.E)}</text>
        ${labelSvg}`
    }).join('')

    const medY = num(median) ? yOf(median) : null
    const medLine = medY !== null
      ? `<line x1="0" y1="${medY.toFixed(1)}" x2="${W}" y2="${medY.toFixed(1)}" stroke="#965624" stroke-width="1.3" stroke-dasharray="4 4" opacity=".82"/>`
      : ''

    return `<div class="dist-svg"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="监测样本环境异动分分布图">
      <line x1="0" y1="${baseY}" x2="${W}" y2="${baseY}" stroke="#bfcac5" stroke-width="1"/>
      ${medLine}${bars}
    </svg></div>`
  }

  // Page 4: 12-Month Representative Port Call YoY Line Chart (breaks cleanly on null gaps)
  function portLineChartSvg(row, wide) {
    const ms = row.months12
    const vals = ms.map(x => x.callYoY).filter(num)
    if (vals.length < 2) {
      return `<p class="muted" style="margin:14px 0">近 12 个月仅 ${vals.length} 个有效月，暂不绘制折线（当期 ${pct2(row.callYoY)}）。</p>`
    }
    const W = wide ? 640 : 310, H = wide ? 148 : 118, padL = 8, padR = 8, padT = 14, padB = 26
    const allRef = num(row.callBaseline) ? [...vals, row.callBaseline, 0] : [...vals, 0]
    const lo = Math.min(...allRef), hi = Math.max(...allRef)
    const span = (hi - lo) || 0.01
    const xOf = i => padL + (i / Math.max(1, ms.length - 1)) * (W - padL - padR)
    const yOf = v => padT + ((hi - v) / span) * (H - padT - padB)

    let path = ''
    let penDown = false
    const dots = []
    for (let i = 0; i < ms.length; i++) {
      const v = ms[i].callYoY
      if (!num(v)) { penDown = false; continue }
      const x = xOf(i), y = yOf(v)
      path += (penDown ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1) + ' '
      penDown = true
      const isLast = i === ms.length - 1
      dots.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${isLast ? 3.8 : 2.3}" fill="${isLast ? '#153b39' : '#245c55'}"/>`)
    }
    const zeroY = yOf(0)
    const baseY = num(row.callBaseline) ? yOf(row.callBaseline) : null
    const rangeText = `范围 ${pct2(row.minCall)} 至 ${pct2(row.maxCall)}`

    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(row.name)}代表港近十二个月靠港同比">
      <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" stroke="#cbd5d0" stroke-width="1"/>
      ${baseY !== null ? `<line x1="${padL}" y1="${baseY.toFixed(1)}" x2="${W - padR}" y2="${baseY.toFixed(1)}" stroke="#a15b28" stroke-width="1.4" stroke-dasharray="4 4"/>` : ''}
      <path d="${path}" fill="none" stroke="#1f5c56" stroke-width="2.2" stroke-linejoin="round"/>
      ${dots.join('')}
      <text x="${padL}" y="${H - 5}" font-size="10.5" fill="#526765" font-family="Arial,sans-serif">${esc(row.firstMonth)} — ${esc(row.lastMonth)}</text>
      <text x="${W - padR}" y="${H - 5}" text-anchor="end" font-size="10.5" fill="#526765" font-family="Arial,sans-serif">${esc(rangeText)}</text>
    </svg>`
  }

  // Page 4 & 5: Center-Zero Diverging Bar
  function divergingBar(label, valuePct, maxAbs, fallbackText) {
    if (!num(valuePct)) {
      return `<div class="scale"><b>${esc(label)}</b><em></em><b class="muted">${esc(fallbackText || '缺测')}</b></div>`
    }
    const ratio = clamp(Math.abs(valuePct) / (maxAbs || 1), 0, 1) * 49
    const left = valuePct >= 0 ? 50 : 50 - ratio
    const bg = valuePct > 0 ? '#a76833' : '#245c55'
    return `<div class="scale"><b>${esc(label)}</b><em><i style="left:${left.toFixed(2)}%;width:${ratio.toFixed(2)}%;background:${bg}"></i></em><b>${signed1(valuePct)}%</b></div>`
  }

  // Page 5: 6-Month GPR Vertical Bar Chart with Stroked Value Labels & Baseline
  function gprSixMonthSvg(focus) {
    if (!focus || focus.valid6Count === 0) {
      return '<p class="muted">近六个月地缘报道占比数据暂缺。</p>'
    }
    const W = 696, H = 204, baseY = 168, maxBarH = 128
    const series = focus.series6
    const peak = Math.max(focus.baseline || 0, ...series.map(s => s.gpr || 0), 0.001)
    const scale = maxBarH / peak
    const slotW = (W - 64) / Math.max(1, series.length)
    const barW = Math.min(52, slotW * 0.52)

    const bars = series.map((t, i) => {
      const cx = 32 + i * slotW + slotW / 2
      const isLast = i === series.length - 1
      if (!num(t.gpr)) {
        return `<text x="${cx.toFixed(1)}" y="${baseY - 6}" text-anchor="middle" font-size="11" fill="#778c88">缺测</text>
          <text x="${cx.toFixed(1)}" y="${baseY + 22}" text-anchor="middle" font-size="13" fill="#526765">${esc(t.label)}</text>`
      }
      const bh = Math.max(2, t.gpr * scale)
      const by = baseY - bh
      const fill = isLast ? '#15413e' : '#9cb7b1'
      return `<rect x="${(cx - barW / 2).toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="1" fill="${fill}"/>
        <text x="${cx.toFixed(1)}" y="${(by - 8).toFixed(1)}" text-anchor="middle" font-size="12.5" font-weight="${isLast ? '700' : '400'}" fill="${isLast ? '#153b39' : '#4a605d'}" stroke="#fffefa" stroke-width="4" paint-order="stroke">${gprFmt(t.gpr)}</text>
        <text x="${cx.toFixed(1)}" y="${baseY + 22}" text-anchor="middle" font-size="13" font-weight="${isLast ? '700' : '400'}" fill="${isLast ? '#153b39' : '#526765'}">${esc(t.label)}</text>`
    }).join('')

    const baseLine = num(focus.baseline) && focus.baseline > 0
      ? `<line x1="18" y1="${(baseY - focus.baseline * scale).toFixed(1)}" x2="${W - 18}" y2="${(baseY - focus.baseline * scale).toFixed(1)}" stroke="#965624" stroke-width="1.8" stroke-dasharray="5 5"/>`
      : ''

    return `<div class="gpr-svg"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(focus.name)}近六个月地缘风险报道占比">
      <line x1="18" y1="${baseY}" x2="${W - 18}" y2="${baseY}" stroke="#a3b9b2" stroke-width="1.2"/>
      ${baseLine}${bars}
    </svg></div>`
  }

  return {
    segmentedScoreBar,
    categoryStackBar,
    marketDistributionSvg,
    portLineChartSvg,
    divergingBar,
    gprSixMonthSvg,
    PALETTE,
    esc,
    fmt2,
    fmt1,
    signed1,
    pct1,
    pct2,
    gprFmt
  }
})()

if (typeof module !== 'undefined') module.exports = DadaReportCharts
else globalThis.DadaReportCharts = DadaReportCharts
