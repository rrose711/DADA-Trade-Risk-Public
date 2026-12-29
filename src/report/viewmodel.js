'use strict'
const DadaReportModel = (() => {
  const GOODS_SHORT = {'8415':'空调','8418':'冷藏设备','8507':'储能电池','850760':'锂离子电池'}
  const GOODS_FULL = {'8415':'家用空调','8418':'家用冰箱及制冷设备','8507':'储能电池','850760':'锂离子电池及充电宝'}
  const num = Number.isFinite
  const lastOf = arr => arr && arr.length ? arr[arr.length - 1] : null
  const prevOf = arr => arr && arr.length >= 2 ? arr[arr.length - 2] : null
  const safeUrl = url => typeof url === 'string' && /^https:\/\/(?:[\w-]+\.)*wto\.org\//i.test(url) ? url : null

  function addDays(isoDate, deltaDays) {
    if (typeof isoDate !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(isoDate)) return isoDate || ''
    const ms = Date.parse(isoDate + 'T00:00:00Z')
    if (!num(ms)) return isoDate
    return new Date(ms + deltaDays * 86400000).toISOString().slice(0, 10)
  }

  function medianOf(sortedNums) {
    if (!sortedNums.length) return null
    const mid = Math.floor(sortedNums.length / 2)
    return sortedNums.length % 2 ? sortedNums[mid] : (sortedNums[mid - 1] + sortedNums[mid]) / 2
  }

  // A market can be in the portfolio even when no product line is in scope.
  function noticeScope(markets, matches, items) {
    const hs = m => String(m.hs ?? m.hsCode ?? '')
    const codes = new Set(matches.map(hs))
    const possible = new Set(matches.filter(m => m.applicability !== 'out-of-scope').map(hs))
    const marketLines = items.filter(x => markets.includes(x.iso))
    const productLines = marketLines.filter(x => codes.has(x.hs))
    const eligible = productLines.filter(x => possible.has(x.hs))
    const reason = eligible.length ? 'candidate' : productLines.length ? 'excluded'
      : marketLines.length ? 'other-product' : markets.length ? 'no-market' : 'unknown-market'
    return {reason, allExcluded: codes.size > 0 && !possible.size,
      matchedCodes: new Set((eligible.length ? eligible : productLines).map(x => x.hs)),
      affectedWeight: eligible.reduce((s, x) => s + x.weight, 0)}
  }

  function buildViewModel(data, portfolio, core, captions) {
    const r = portfolio.r
    const caps = captions || {}
    const byIso = new Map(data.markets.map(m => [m.iso, m]))
    const marketOf = iso => byIso.get(iso)
    const nameOf = iso => marketOf(iso)?.name || iso
    const fullTitle = String(portfolio.title || '未命名企业')
    const isSimulated = fullTitle.includes('模拟')
    const company = fullTitle.split(' · ')[0] || fullTitle

    const ownMarketsSorted = r.markets.slice().sort((a, b) => b.share - a.share || a.iso.localeCompare(b.iso))
    const ownProductsSorted = r.products.slice().sort((a, b) => b.share - a.share || a.hs.localeCompare(b.hs))
    const compactMode = ownMarketsSorted.length === 1 && ownProductsSorted.length === 1

    // 1. Summary & Exposure
    const isInterval = r.high > r.low
    const isCapped = r.beforeCap[0] > 100 + 1e-9 || r.beforeCap[1] > 100 + 1e-9
    const observedBase = r.items.reduce((s, x) => s + (num(x.wE) ? x.wE : 0), 0)
    const envGapBand = r.envGap * 100
    const combinedIncomplete = r.items.reduce((s, x) => s + ((x.E === null || x.open) ? x.weight : 0), 0)

    // P4.1 batchDelta impact on current portfolio B (only valid when B is finite in both current & previous batches)
    let batchDeltaView = null
    if (r.batchDelta && Array.isArray(r.batchDelta.changes)) {
      let bDelta = 0
      const prevMarkets = data.previous?.markets || []
      let comparable = r.base !== null && ownMarketsSorted.every(m => {
        const pm = prevMarkets.find(x => x.iso === m.iso)
        return pm && num(pm.E)
      })
      const details = r.batchDelta.changes.map(c => {
        const mShare = r.markets.find(x => x.iso === c.iso)?.share || 0
        let impactB = null
        if (c.E && num(c.E[0]) && num(c.E[1])) {
          impactB = mShare * (c.E[1] - c.E[0])
          bDelta += impactB
        } else if (mShare > 0) {
          comparable = false
        }
        return {iso: c.iso, name: nameOf(c.iso), share: mShare, L: c.L || null, G: c.G || null, E: c.E || null, impactB}
      })
      batchDeltaView = {
        batchId: r.batchDelta.batchId,
        through: r.batchDelta.through,
        changes: details,
        bDelta: comparable && details.some(d => num(d.impactB)) ? bDelta : null
      }
    }

    // Market comparison pairs on Page 1
    let pairMode = 'shareOnly'
    if (!isInterval && r.low > 0 && !isCapped && r.base !== null) {
      pairMode = 'totalShare'
    } else if (observedBase > 0) {
      pairMode = 'baseShare'
    }
    const marketPairs = ownMarketsSorted.map(m => {
      const mItems = r.items.filter(x => x.iso === m.iso)
      const obsBase = mItems.reduce((s, x) => s + (num(x.wE) ? x.wE : 0), 0)
      const mKnown = mItems.reduce((s, x) => s + x.wLo, 0)
      const mUpside = mItems.reduce((s, x) => s + (x.wHi - x.wLo) + (x.E === null ? x.weight * 100 : 0), 0)
      const hasEnvGap = mItems.some(x => x.E === null)
      const hasPending = mItems.some(x => x.open)
      const contribRatio = pairMode === 'totalShare'
        ? (obsBase + mKnown) / r.low
        : pairMode === 'baseShare'
          ? obsBase / observedBase
          : null
      return {
        iso: m.iso,
        name: nameOf(m.iso),
        share: m.share,
        obsBase,
        known: mKnown,
        upside: mUpside,
        interval: m.interval,
        contribRatio,
        overweight: num(contribRatio) && contribRatio > m.share + 1e-6,
        hasEnvGap,
        hasPending
      }
    })

    // Top-2 contribution narrative for Page 1 hero
    const byContrib = marketPairs.slice().sort((a, b) => (b.contribRatio ?? -1) - (a.contribRatio ?? -1))
    const topPair = byContrib.slice(0, Math.min(2, byContrib.length))
    const topPairShare = topPair.reduce((s, x) => s + x.share, 0)
    const topPairContrib = topPair.reduce((s, x) => s + (x.contribRatio ?? 0), 0)

    let heroLead = ''
    let heroDetail = ''
    const contribUnit = pairMode === 'totalShare' ? '的分值' : '的基础分 B'
    if (r.envGap > 0) {
      heroLead = `环境覆盖 ${(r.coverage * 100).toFixed(2)}%，${(r.envGap * 100).toFixed(2)}% 业务缺测环境数据`
      heroDetail = `已观测环境基础分贡献 ${observedBase.toFixed(2)}，已确认监管附加 +${r.known.toFixed(2)}；缺测环境按 [0, 100] 区间保留，不补零也不重加权。`
    } else if (!isInterval && r.low > 0) {
      heroLead = topPair.length === 1
        ? `${topPair[0].name}占全部业务，环境基础分 ${r.base.toFixed(2)}`
        : `${topPair.map(x => x.name).join('、')}贡献了 ${(topPairContrib * 100).toFixed(1)}%${contribUnit}`
      heroDetail = `上述市场合计占出口业务的 ${(topPairShare * 100).toFixed(2)}%。环境基础分 B 为 ${r.base.toFixed(2)}，已确认监管附加 +${r.known.toFixed(2)}，${r.pending > 0 ? `另有 ${(r.pending * 100).toFixed(2)}% 业务监管待核（当前封顶或不改变分值）。` : '当前无监管待核区间。'}`
    } else if (!isInterval && r.low === 0) {
      heroLead = '本期已观测环境异动与已确认监管附加均为 0'
      heroDetail = r.pending > 0
        ? `另有 ${(r.pending * 100).toFixed(2)}% 业务监管待核（当前不改变分值），仍需结合近期行业动态持续跟踪。`
        : '无异常信号不代表零风险，仍需结合近期行业动态与代表港变化持续跟踪。'
    } else {
      const pendingMarkets = marketPairs.filter(x => x.hasPending)
      heroLead = observedBase > 0 && topPair.length > 0
        ? `${topPair.map(x => x.name).join('、')}贡献了 ${(topPairContrib * 100).toFixed(1)}% 的基础分 B`
        : `环境覆盖 ${(r.coverage * 100).toFixed(2)}%，待核业务占 ${(r.pending * 100).toFixed(2)}%`
      heroDetail = `已观测环境基础分 B = ${r.base.toFixed(2)}，已确认监管附加 +${r.known.toFixed(2)}；${pendingMarkets.map(x => x.name).join('、')}合计 ${(r.pending * 100).toFixed(2)}% 业务监管待核，带来潜在上浮 ≤ +${r.extra.toFixed(2)}。`
    }

    // Peak L / G observation across operating markets
    const ownEnvRows = ownMarketsSorted.map(m => {
      const mk = marketOf(m.iso)
      return {iso: m.iso, name: mk.name, share: m.share, L: mk.environment.L, G: mk.environment.G, E: mk.environment.value}
    })
    const peakL = ownEnvRows.filter(x => num(x.L)).sort((a, b) => b.L - a.L || b.share - a.share || a.iso.localeCompare(b.iso))[0] || null
    const peakG = ownEnvRows.filter(x => num(x.G)).sort((a, b) => b.G - a.G || b.share - a.share || a.iso.localeCompare(b.iso))[0] || null

    const redAlerts = r.items.filter(x => x.red).map(x => ({
      iso: x.iso,
      name: nameOf(x.iso),
      hs: x.hs,
      productName: GOODS_SHORT[x.hs] || x.hs,
      weight: x.weight,
      obligations: x.obligations.filter(e => e.red).map(e => ({
        title: e.title || e.symbol || e.obligationKey || e.eventId,
        symbol: e.symbol || '',
        source: safeUrl(e.source)
      }))
    }))

    // 2. Category Concentration
    const categoryRows = ownProductsSorted.map(p => {
      const pItems = r.items.filter(x => x.hs === p.hs)
      const depList = Object.entries(p.dependency)
        .map(([iso, depShare]) => ({
          iso,
          name: nameOf(iso),
          depShare,
          enterpriseShare: p.share * depShare
        }))
        .sort((a, b) => b.depShare - a.depShare || a.iso.localeCompare(b.iso))
      const envGapWeight = pItems.reduce((s, x) => s + (x.E === null ? x.weight : 0), 0)
      const regPendingWeight = pItems.reduce((s, x) => s + (x.open ? x.weight : 0), 0)
      const unionIncompleteWeight = pItems.reduce((s, x) => s + ((x.E === null || x.open) ? x.weight : 0), 0)
      const fullyResolved = unionIncompleteWeight === 0 && p.base !== null
      return {
        hs: p.hs,
        name: GOODS_SHORT[p.hs] || p.hs,
        fullName: GOODS_FULL[p.hs] || p.hs,
        share: p.share,
        base: p.base,
        interval: p.interval,
        isInterval: Math.abs(p.interval[1] - p.interval[0]) > 1e-9,
        dependency: depList,
        topMarket: depList[0],
        envGapWeight,
        regPendingWeight,
        unionIncompleteWeight,
        incompleteRatioInCat: p.share > 0 ? unionIncompleteWeight / p.share : 0,
        fullyResolved,
        intensityMean: fullyResolved && p.share > 0 ? Math.min(100, p.interval[0] / p.share) : null
      }
    })
    const topDepCat = categoryRows.slice().sort((a, b) => b.topMarket.depShare - a.topMarket.depShare)[0]
    const catMode = combinedIncomplete > 0 ? 'incomplete' : 'resolved'
    let catHeadline = ''
    if (categoryRows.length === 1) {
      catHeadline = `${topDepCat.name}占全部出口，最大市场为${topDepCat.topMarket.name}（${(topDepCat.topMarket.depShare * 100).toFixed(1)}%）`
    } else if (catMode === 'resolved') {
      const topScoreCat = categoryRows.slice().sort((a, b) => b.interval[0] - a.interval[0])[0]
      catHeadline = `${topScoreCat.name}贡献更多分值，${topDepCat.name}有 ${(topDepCat.topMarket.depShare * 100).toFixed(1)}% 销往${topDepCat.topMarket.name}`
    } else {
      catHeadline = `${topDepCat.name}有 ${(topDepCat.topMarket.depShare * 100).toFixed(1)}% 销往${topDepCat.topMarket.name}`
    }

    // 3. Market Comparison (20-country sample, E only)
    const ownIsoSet = new Set(ownMarketsSorted.map(m => m.iso))
    const allMarketEnv = data.markets.map(m => {
      const cur = lastOf(m.months)
      const prev = prevOf(m.months)
      const val = m.environment.value
      const prevVal = prev && num(prev.environment) ? prev.environment : null
      return {
        iso: m.iso,
        name: m.name,
        shortName: m.name.replace('沙特阿拉伯', '沙特').replace('印度尼西亚', '印尼'),
        own: ownIsoSet.has(m.iso),
        E: num(val) ? val : null,
        prevE: prevVal,
        deltaE: num(val) && num(prevVal) ? val - prevVal : null,
        curMonth: cur?.month || data.through.monthly,
        prevMonth: prev?.month || null
      }
    })
    const validMarketEnv = allMarketEnv.filter(x => num(x.E)).sort((a, b) => a.E - b.E || a.iso.localeCompare(b.iso))
    const missingMarketEnv = allMarketEnv.filter(x => !num(x.E))
    const sampleMedian = medianOf(validMarketEnv.map(x => x.E))
    const ownRanked = allMarketEnv.filter(x => x.own).sort((a, b) => (b.E ?? -1) - (a.E ?? -1) || a.iso.localeCompare(b.iso))
    const aboveMedianOwn = num(sampleMedian) ? ownRanked.filter(x => num(x.E) && x.E > sampleMedian) : []
    const hasPrevComparison = ownRanked.some(x => num(x.deltaE))
    const risingOwn = ownRanked.filter(x => num(x.deltaE) && x.deltaE > 0)
    const risingOwnShare = risingOwn.reduce((s, x) => s + (r.markets.find(m => m.iso === x.iso)?.share || 0), 0)
    const outsidersWithDelta = validMarketEnv.filter(x => !x.own && num(x.deltaE)).sort((a, b) => b.deltaE - a.deltaE)
    const outsiderHighlights = outsidersWithDelta.length
      ? [...new Set([...outsidersWithDelta.slice(0, 2), outsidersWithDelta[outsidersWithDelta.length - 1]])]
      : []

    let cmpHeadline = '经营市场与样本中位数的距离'
    if (aboveMedianOwn.length > 0 && aboveMedianOwn.length <= 2) {
      cmpHeadline = `${aboveMedianOwn.map(x => x.name).join('、')}的环境分高于样本中位数`
    } else if (aboveMedianOwn.length > 2) {
      cmpHeadline = `${aboveMedianOwn.length} 个经营市场的环境分高于样本中位数`
    } else if (ownRanked.length && validMarketEnv.length) {
      cmpHeadline = '经营市场当期环境异动均未高于样本中位数'
    }

    // 4. Maritime Logistics (PortWatch)
    const logisticsAll = ownMarketsSorted.map(m => {
      const mk = marketOf(m.iso)
      const ms12 = (mk.months || []).slice(-12)
      const cur = lastOf(ms12)
      const validCalls = ms12.map(t => t.callYoY).filter(num)
      return {
        iso: m.iso,
        name: mk.name,
        port: mk.port,
        share: m.share,
        L: mk.environment.L,
        callYoY: cur && num(cur.callYoY) ? cur.callYoY : null,
        callBaseline: cur && num(cur.callBaseline) ? cur.callBaseline : null,
        tonYoY: cur && num(cur.tonYoY) ? cur.tonYoY : null,
        opposite: cur && num(cur.callYoY) && num(cur.tonYoY) ? (cur.callYoY * cur.tonYoY < 0) : false,
        months12: ms12.map(t => ({
          month: t.month,
          callYoY: num(t.callYoY) ? t.callYoY : null,
          callBaseline: num(t.callBaseline) ? t.callBaseline : null
        })),
        validCallCount: validCalls.length,
        minCall: validCalls.length ? Math.min(...validCalls) : null,
        maxCall: validCalls.length ? Math.max(...validCalls) : null,
        firstMonth: ms12[0]?.month || '',
        lastMonth: cur?.month || data.through.monthly
      }
    })
    // Deterministic rule: sort by L desc, then business share desc, then ISO asc
    const featuredPorts = logisticsAll
      .filter(x => num(x.callYoY))
      .sort((a, b) => (b.L ?? -1) - (a.L ?? -1) || b.share - a.share || a.iso.localeCompare(b.iso))
      .slice(0, 2)
    // Display left-to-right: if 2 ports, show highest-drop / high-L pair cleanly (keep deterministic order)
    const steepestDropPort = logisticsAll.filter(x => num(x.callYoY)).sort((a, b) => a.callYoY - b.callYoY)[0] || logisticsAll[0]
    const oppositePorts = logisticsAll.filter(x => x.opposite)
    const hasAnyTon = logisticsAll.some(x => num(x.tonYoY))
    const logRowsShown = logisticsAll.length <= 6
      ? logisticsAll
      : logisticsAll.slice().sort((a, b) => (b.L ?? -1) - (a.L ?? -1) || b.share - a.share).slice(0, 6)
    const logMaxAbs = Math.max(
      35,
      ...logRowsShown.flatMap(x => [num(x.callYoY) ? Math.abs(x.callYoY * 100) : 0, num(x.tonYoY) ? Math.abs(x.tonYoY * 100) : 0])
    )
    const logHeadline = steepestDropPort && num(steepestDropPort.callYoY)
      ? `${steepestDropPort.name}代表港靠港次数同比 ${(steepestDropPort.callYoY > 0 ? '+' : '') + (steepestDropPort.callYoY * 100).toFixed(2)}%`
      : '代表港月度海运物流信号暂缺'

    // 5. Geopolitical Risk (GPR)
    const geoAll = ownMarketsSorted.map(m => {
      const mk = marketOf(m.iso)
      const ms6 = (mk.months || []).slice(-6)
      const cur = lastOf(ms6)
      const prev = prevOf(ms6)
      const gpr = cur && num(cur.gpr) ? cur.gpr : null
      const base = cur && num(cur.gprBaseline) ? cur.gprBaseline : null
      const rel = num(gpr) && num(base) && base > 0 ? ((gpr / base) - 1) * 100 : null
      const ppDiff = num(gpr) && num(base) ? gpr - base : null
      const G = mk.environment.G
      // P4.1 exact E = (2/3)L + (1/3)G => G contributes to B only when E is finite
      const gContributionToB = num(G) && num(mk.environment.value) ? m.share * (G / 3) : null
      const valid6 = ms6.map(t => t.gpr).filter(num)
      return {
        iso: m.iso,
        name: mk.name,
        share: m.share,
        G,
        E: mk.environment.value,
        L: mk.environment.L,
        gpr,
        prevGpr: prev && num(prev.gpr) ? prev.gpr : null,
        baseline: base,
        relPct: rel,
        ppDiff,
        gContributionToB,
        series6: ms6.map(t => ({
          month: t.month,
          label: Number(t.month.slice(-2)) + ' 月',
          gpr: num(t.gpr) ? t.gpr : null
        })),
        valid6Count: valid6.length,
        peak6: valid6.length ? Math.max(...valid6) : null,
        peak6Month: valid6.length ? ms6.find(t => t.gpr === Math.max(...valid6))?.month || '' : '',
        spanFirst: mk.months?.[0]?.month || '',
        spanLast: cur?.month || data.through.monthly,
        spanCount: mk.months?.length || 0
      }
    })
    const geoFocus = geoAll
      .slice()
      .sort((a, b) => (b.relPct ?? -Infinity) - (a.relPct ?? -Infinity) || (b.G ?? -1) - (a.G ?? -1) || (b.gpr ?? -1) - (a.gpr ?? -1) || a.iso.localeCompare(b.iso))[0] || null
    const geoRowsShown = geoAll.length <= 6
      ? geoAll
      : geoAll.slice().sort((a, b) => Math.abs(b.relPct ?? -1) - Math.abs(a.relPct ?? -1) || b.share - a.share).slice(0, 6)
    const geoMaxAbsRel = Math.max(35, ...geoRowsShown.map(x => num(x.relPct) ? Math.abs(x.relPct) : 0))
    const geoAboveCount = geoAll.filter(x => num(x.relPct) && x.relPct > 0).length
    const geoHigherAbsLowerRel = geoFocus && num(geoFocus.gpr)
      ? geoAll.filter(x => x.iso !== geoFocus.iso && num(x.gpr) && x.gpr > geoFocus.gpr && num(x.relPct) && x.relPct < 0)
        .sort((a, b) => b.gpr - a.gpr)[0] || null
      : null
    const geoHeadline = geoFocus && num(geoFocus.relPct)
      ? `${geoFocus.name}报道占比相对历史基准 ${(geoFocus.relPct > 0 ? '+' : '') + geoFocus.relPct.toFixed(1)}%`
      : geoFocus && num(geoFocus.gpr)
        ? `${geoFocus.name}当期地缘报道占比 ${geoFocus.gpr.toFixed(3)}%（基期暂缺）`
        : '经营市场地缘报道占比数据暂缺'

    // 6. Regulatory & Industry Notices (list each addendum file separately, deduplicate events by event ID, respect out-of-scope)
    const signals = core.extractRegulatorySignals(data, r.items)
    const wtoEnd = data.through.wto
    const wtoStart = addDays(wtoEnd, -29)
    const endMs = Date.parse(wtoEnd + 'T00:00:00Z')
    const startMs = Date.parse(wtoStart + 'T00:00:00Z')
    const ownHsSet = new Set(r.items.map(x => x.hs))
    const newsCards = (data.news || []).filter(n => {
      const dMs = Date.parse(n.date + 'T00:00:00Z')
      if (!safeUrl(n.source) || !num(dMs) || dMs > endMs || dMs < startMs) return false
      return (n.matches || []).some(m => ownHsSet.has(String(m.hs ?? m.hsCode ?? '')))
    }).map(n => {
      const cap = Object.prototype.hasOwnProperty.call(caps, n.id) ? caps[n.id] : null
      const issuingMarkets = n.markets || []
      const issuingNames = issuingMarkets.map(id => nameOf(id)).join('、')
      const relevantMatches = (n.matches || []).filter(m => ownHsSet.has(String(m.hs ?? m.hsCode ?? '')))
      const {reason, allExcluded, matchedCodes, affectedWeight} = noticeScope(issuingMarkets, relevantMatches, r.items)
      const local = reason === 'candidate'
      const matchedHs = matchedCodes.size ? [...matchedCodes] : [...new Set(relevantMatches.map(m => String(m.hs ?? m.hsCode ?? '')))]
      const matchedProducts = matchedHs.map(h => (GOODS_SHORT[h] || h) + ' (' + h + ')').join('、')
      const boundary = reason === 'other-product' ? '涉及经营市场，但该市场未填报文件所涉品类'
        : reason === 'no-market' ? '企业未填报' + issuingNames + '市场经营业务'
        : reason === 'unknown-market' ? '文件涉及市场待核' : ''
      return {
        id: n.id,
        date: n.date,
        symbol: n.symbol,
        eventId: n.event || n.id,
        issuingNames,
        matchedProducts,
        title: cap?.[1] || n.title,
        rawTitle: n.title,
        summary: cap?.[2] || n.scope || '请点击 WTO 原文核对适用商品范围与生效日期。',
        conditions: cap?.[3] || '',
        source: safeUrl(n.source),
        allExcluded,
        reason,
        local,
        affectedWeight,
        matchReason: allExcluded || reason === 'excluded'
          ? `相关品类已排除适用（${matchedProducts}），不纳入企业暴露${boundary ? '。' + boundary : ''}`
          : local
            ? `匹配经营市场与品类（${matchedProducts}），涉及出口占比 ${(affectedWeight * 100).toFixed(2)}%`
            : `同品类行业观察（${matchedProducts}），${boundary}`,
        nextAction: allExcluded || reason === 'excluded'
          ? '该文件仅针对已排除的近似品目，不计入当前品类压力；可按原文复核例外条款。'
          : local
            ? '按原文核对具体型号、豁免条款、采纳日期及过渡期安排。'
            : '仅作行业跟踪参考，业务变化时请重新核对市场和品类。'
      }
    })
    const uniqueNewsEvents = new Set(newsCards.map(n => n.eventId || n.id)).size
    const localMatchedNewsCount = newsCards.filter(n => n.local).length

    const incompleteLines = r.items.filter(x => x.E === null || x.open).map(x => ({
      iso: x.iso,
      name: nameOf(x.iso),
      hs: x.hs,
      productName: GOODS_SHORT[x.hs] || x.hs,
      weight: x.weight,
      envMissing: x.E === null,
      regPending: x.open
    }))

    const pendingChecklist = r.items.filter(x => x.open).map(x => ({
      iso: x.iso,
      name: nameOf(x.iso),
      hs: x.hs,
      productName: GOODS_SHORT[x.hs] || x.hs,
      weight: x.weight,
      upside: x.wHi - x.wLo,
      reason: x.reason || '请核对适用范围、采纳日期及过渡义务',
      obligations: x.obligations.filter(e => e.layer === 'pending').map(e => ({
        symbol: e.symbol || '',
        title: e.title || e.obligationKey || e.eventId || '',
        reason: e.reason || '',
        source: safeUrl(e.source)
      }))
    }))

    const checkActions = []
    if (redAlerts.length) {
      checkActions.push(`优先核查 ${redAlerts.map(x => x.name + ' ' + x.productName).join('、')} 触发的重大准入红灯条款及许可/禁令要求。`)
    }
    if (pendingChecklist.length) {
      const pNames = [...new Set(pendingChecklist.map(x => x.name))].join('、')
      checkActions.push(`补齐 ${pNames} 合计 ${(r.pending * 100).toFixed(2)}% 业务的监管适用性依据（当前造成 ≤ +${r.extra.toFixed(2)} 分区间宽度）。`)
    }
    if (oppositePorts.length) {
      checkActions.push(`${oppositePorts.map(x => x.name).join('、')}代表港船次与进口吨位方向相反，建议对照实际订舱航线与目的港校验。`)
    } else if (featuredPorts.length) {
      checkActions.push('代表港月度变化仅反映港口整体吞吐，建议与企业实际订舱与清关时效交叉核对。')
    }
    if (newsCards.length) {
      checkActions.push('结合近 30 日同品类 WTO 通报，核对出口产品实际用途、能效/制冷剂参数及豁免边界。')
    }

    return {
      meta: {
        company,
        fullTitle,
        isSimulated,
        batchId: r.batchId,
        sha256: r.sha256,
        monthly: data.through.monthly,
        wto: data.through.wto,
        marketCount: ownMarketsSorted.length,
        productCount: ownProductsSorted.length,
        compactMode,
        currency: portfolio.currency || 'USD',
        amountView: r.amountView || null
      },
      summary: {
        low: r.low,
        high: r.high,
        display: r.display,
        isInterval,
        isCapped,
        beforeCap: r.beforeCap,
        base: r.base,
        observedBase,
        envGap: r.envGap,
        envGapBand,
        known: r.known,
        extra: r.extra,
        coverage: r.coverage,
        pending: r.pending,
        warning: r.warning,
        watch: r.watch,
        redShare: r.redShare,
        draftShare: r.draftShare,
        combinedIncomplete,
        heroLead,
        heroDetail,
        peakL,
        peakG,
        pairMode,
        marketPairs,
        overweightMarkets: marketPairs.filter(x => x.overweight),
        batchDelta: batchDeltaView,
        redAlerts
      },
      categories: {
        headline: catHeadline,
        mode: catMode,
        rows: categoryRows,
        topDepCat,
        incompleteLines,
        showComparisonChart: !compactMode
      },
      comparison: {
        headline: cmpHeadline,
        validCount: validMarketEnv.length,
        missingCount: missingMarketEnv.length,
        missingNames: missingMarketEnv.map(x => x.name),
        minE: validMarketEnv.length ? validMarketEnv[0].E : null,
        maxE: validMarketEnv.length ? validMarketEnv[validMarketEnv.length - 1].E : null,
        median: sampleMedian,
        ownRanked,
        allSorted: validMarketEnv,
        hasPrevComparison,
        risingOwn,
        risingOwnShare,
        outsiderHighlights
      },
      logistics: {
        headline: logHeadline,
        featuredPorts,
        allRows: logisticsAll,
        shownRows: logRowsShown,
        omittedCount: Math.max(0, logisticsAll.length - logRowsShown.length),
        hasAnyTon,
        maxAbsDelta: logMaxAbs,
        oppositePorts
      },
      geopolitics: {
        headline: geoHeadline,
        focus: geoFocus,
        allRows: geoAll,
        shownRows: geoRowsShown,
        omittedCount: Math.max(0, geoAll.length - geoRowsShown.length),
        maxAbsRel: geoMaxAbsRel,
        aboveCount: geoAboveCount,
        higherAbsLowerRel: geoHigherAbsLowerRel
      },
      regulatory: {
        windowStart: wtoStart,
        windowEnd: wtoEnd,
        headline: `${ownProductsSorted.map(p => GOODS_SHORT[p.hs] || p.hs).join('与')}　/　近 30 天监管动态`,
        newsCount: newsCards.length,
        uniqueEventCount: uniqueNewsEvents,
        localMatchedCount: localMatchedNewsCount,
        layers: {
          confirmed: signals.confirmed,
          pending: signals.pending,
          stock: signals.stock,
          drafts: signals.drafts,
          news: newsCards
        },
        pendingChecklist,
        checkActions,
        redAlerts
      },
      appendix: {
        items: r.items.map(x => ({
          iso: x.iso,
          name: nameOf(x.iso),
          hs: x.hs,
          productName: GOODS_SHORT[x.hs] || x.hs,
          weight: x.weight,
          E: x.E,
          L: x.L,
          G: x.G,
          wE: x.wE,
          lo: x.lo,
          hi: x.hi,
          wLo: x.wLo,
          wHi: x.wHi,
          alert: x.alert,
          open: x.open,
          red: x.red
        })),
        beforeCap: r.beforeCap,
        display: r.display,
        cap: r.cap
      }
    }
  }

  return {buildViewModel, noticeScope, GOODS_SHORT, GOODS_FULL}
})()

if (typeof module !== 'undefined') module.exports = DadaReportModel
else globalThis.DadaReportModel = DadaReportModel
