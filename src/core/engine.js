'use strict'
const DadaEngine = (() => {
  const cap = 25
  const isos = 'USA BRA VNM THA JPN KOR IND SAU DEU FRA ITA ESP NLD DNK EGY ZAF AUS MEX IDN GBR'.split(' ')
  const categories = ['8415','8418','8507','850760']
  const hsOf = x => String(x.hs ?? x.hsCode ?? '')
  const usageOf = x => x.usage ?? x.useCase
  const weightOf = (x,method) => x[method] ?? x.value
  const cutoff = data => data.through.wto ?? data.through.wtoDate
  const number = Number.isFinite
  const safe = url => typeof url === 'string' && /^https:\/\/(?:[\w-]+\.)*wto\.org\//i.test(url) ? url : null
  const day = s => {
    if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(s)) return NaN
    const ms = Date.parse(s)
    return number(ms) && new Date(ms).toISOString().slice(0,10) === s ? ms/86400000 : NaN
  }
  function validatePortfolio(lines, method='share') {
    if (!Array.isArray(lines) || !lines.length || !['share','amount'].includes(method)) throw Error('业务或输入方式无效')
    let total = 0
    const seen = new Map()
    for (const line of lines) {
      const {iso} = line
      const hs = hsOf(line)
      const value = weightOf(line,method)
      if (!isos.includes(iso) || !categories.includes(hs)) throw Error('市场或商品无效')
      if (!number(value) || value<=0) throw Error('须为正数')
      const prior = seen.get(iso) || []
      if (prior.some(h => h.startsWith(hs) || hs.startsWith(h))) throw Error('重复或父子 HS 重叠')
      seen.set(iso,[...prior,hs])
      total += value
    }
    if (!number(total) || (method==='share' && Math.abs(total-100)>1e-8)) throw Error('金额溢出或占比合计非 100%')
    return lines.map(line => ({...line,hs:hsOf(line),weight:weightOf(line,method)/total}))
  }

  function resolveCell(data,line) {
    const hs = hsOf(line)
    const match = row => row.iso===line.iso && hsOf(row)===hs
    const standard = data.standard.find(match)
    const usage = usageOf(line) ?? usageOf(standard || {})
    const answers = line.answers || {}
    let prefix
    if (line.iso==='JPN' && usage==='power-bank-high-energy-density') {
      const bank = answers['jp-is-power-bank']
      const n = answers['jp-cell-energy-density-wh-l']
      prefix = 'JP unanswered'
      if (bank===false || (bank===true && number(n) && n>=0 && n<400)) prefix='JP unit'
      if (bank===true && number(n) && n>=400) prefix='JP qualifying'
    } else if (line.iso==='KOR' && usage==='air-conditioner-eco-refrigerant-outdoor-unit-room') {
      const kc = answers['kr-kc-60335-2-40']
      const eco = answers['kr-eco-refrigerant-outdoor-room']
      prefix = 'KR unanswered'
      if (kc===false || eco===false) prefix='KR installation'
      if (kc===true && eco===true) prefix='KR both'
    } else if (line.iso==='USA' && answers['usa-fcc-optional-label-participation']===false) {
      prefix='US '
    } else if (hs==='8507' && answers['eu-producer-importer-only']===true) {
      prefix='BESS producer'
    }
    if (prefix) {
      const extended = data.extended.find(r=>match(r) && usageOf(r)===usage && r.label.startsWith(prefix))
      if (extended) return extended
    }
    return standard && usageOf(standard)===usage ? standard : null
  }

  // Keep separate histories for distinct duties even when a single notice covers both.
  function classify(events, asOf) {
    const end = day(asOf)
    if(!number(end))throw Error('Invalid cutoff')
    const result = []
    const groups = new Map()
    for (const e of events) {

      if (day(e.visible)>end) continue
      if (e.points!=null && ![0,5,12.5,25].includes(e.points)) throw Error('非法监管档位')
      const vis = day(e.visible)
      if (!number(vis)) {
        result.push({...detail(e,'pending',e.points ?? cap),reason:'可见日期缺失或无效'})
        continue
      }

      const id = e.eventId ?? e.key ?? e.obligationKey
      const key = JSON.stringify([id,e.obligationKey ?? id])
      if (!groups.has(key)) groups.set(key,[])
      groups.get(key).push(e)
    }

    for (const versions of groups.values()) {
      versions.sort((a,b)=>day(a.visible)-day(b.visible))
      const formal = versions.filter(e=>e.stage!=='draft' && e.withdraws!=='draft')
      const active = formal.filter(e=>['adopted','withdrawn'].includes(e.stage))
      const last = active[active.length-1]
      const proposal = versions.filter(e=>e.stage==='draft' || e.withdraws==='draft').slice(-1)[0]
      if (proposal?.stage==='draft' && (!last || day(proposal.visible)>day(last.visible)) && proposal.scope!=='no' && !(day(proposal.expires)<end)) {
        result.push(detail(proposal,'drafts',0))
      }
      const unresolved = formal.filter(e=>!active.includes(e))
      const uncertain = unresolved[unresolved.length-1]
      if (uncertain && (!last || day(uncertain.visible)>day(last.visible)) &&
          unresolved.some(e=>e.visible===uncertain.visible && (e.points!==uncertain.points || e.scope!==uncertain.scope || e.expires!==uncertain.expires))) {
        result.push({...detail(uncertain,'pending',cap),reason:'同日待核版本冲突'})
      } else
      if (uncertain && (!last || day(uncertain.visible)>day(last.visible)) && uncertain.scope!=='no' && !(day(uncertain.expires)<end)) {
        result.push({...detail(uncertain,'pending',uncertain.points ?? cap),reason:'阶段未核'})
      }
      if (!last) continue
      const same = active.filter(e=>day(e.visible)===day(last.visible))
      const signature = ({source,...facts})=>JSON.stringify(facts,Object.keys(facts).sort())
      if (same.some(e=>signature(e)!==signature(last))) {
        result.push({...detail(last,'pending',cap),reason:'同日版本冲突'})
        continue
      }
      if (last.stage==='withdrawn' || last.scope==='no' || day(last.expires)<end) continue
      const points = last.points ?? cap
      const adopted = last.stage==='adopted'
      const applicable = last.scope==='yes' && !last.exemptionUnclear
      const red = adopted && last.change!=='easing' && applicable && safe(last.source) && day(last.effective)<=end &&
        (last.prohibited===true || (last.permitRequired===true && last.permitMet===false))
      const item = detail(last,'pending',points)
      item.red = Boolean(red)
      result.push(item)
      if (!adopted || !safe(last.source) || !number(day(last.visible)) || !item.eventId) {
        item.reason='阶段、来源或可见日期待核'
        continue
      }
      if (!last.exemptionUnclear && (last.change==='unchanged' || (last.change==='easing' && last.scope!=='unknown'))) {
        item.layer='stock'
        continue
      }
      // Do not let an addendum restart the first confirmation window.
      let start=active.length
      while(start && active[start-1].stage!=='withdrawn') start--
      const first = active.slice(start).find(e=>e.stage==='adopted' && e.change==='tightening') ?? last
      const confirmed = day(first.firstConfirmed)
      if (!number(day(last.firstConfirmed)) || day(last.firstConfirmed)>day(last.visible) || !number(confirmed) || confirmed>day(first.visible) || !number(day(first.visible))) {
        item.reason='首次确认日缺失或无效'
        continue
      }
      if (end-confirmed>=90) {
        if (!last.transitionEnd || day(last.transitionEnd)<=end || last.remaining===false) {
          item.layer='stock'
          continue
        }
        if (last.remaining!==true || !number(day(last.transitionEnd))) {
          item.reason='过渡义务待核'
          continue
        }
      }
      if (applicable && last.change==='tightening' && last.severityVerified===true && last.points!=null) {
        item.layer='confirmed'
      } else item.reason='适用范围、方向或强度待核'
    }
    return result
  }
  function detail(e,layer,points) {
    return {...e,eventId:e.eventId ?? e.key ?? e.obligationKey,source:safe(e.source),layer,points}
  }
  function regulatory(data,line,overlay) {
    const row = resolveCell(data,line)
    const reg = row?.regulatory
    const key = line.iso+'/'+hsOf(line)
    const cell = row?.label ? overlay?.cells?.[key+'/'+row.label] : overlay?.cells?.[key]
    const conflict = reg?.score>0 && !reg.eventIds?.length
    const clean = reg?.score===0 && reg.zero===true && !reg.gaps?.length &&
      ['sourceComplete','scopeKnown','parsed','resolved','fresh'].every(k=>reg.gates?.[k]===true)
    const obligations = classify(cell?.events ?? [],cutoff(data))
    const reviewed = Boolean(row && !conflict && (cell ? cell.reviewed===true && Array.isArray(cell.events) : clean))
    const reason = reviewed ? null : conflict ? '旧正分缺关联事件' : '监管依据或适用性未核'
    const confirmed = obligations.filter(e=>e.layer==='confirmed')
    const pending = obligations.filter(e=>e.layer==='pending')
    const lo = Math.max(0,...confirmed.map(e=>e.points))
    const hi = Math.max(reviewed ? lo : cap,...pending.map(e=>e.points))
    return {lo,hi,reason,obligations,open:!reviewed || pending.length>0,
      red:obligations.some(e=>e.red),draft:obligations.some(e=>e.layer==='drafts')}
  }
  function matched(data,layer) {
    const hash = data.sourceMetadata.rawRegulatoryVersion
    return hash && layer?.rawRegulatoryVersion===hash ? layer : null
  }
  function evaluateMarket(data,iso) {
    const market = data.markets.find(m=>m.iso===iso)
    if (!market) throw Error('未知市场')
    const {value:E,L,G}=market.environment
    const months=market.months.slice(-12)
    const products=categories.map(hs=>({hs,...regulatory(data,{iso,hs},matched(data,data.obligations))}))
    return {iso,name:market.name,port:market.port,months,E,L,G,products}
  }

  const fixed = x => x.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:false})
  function display(low,high,open) {
    const l=fixed(low), h=fixed(high)
    if (l!==h) return l+'–'+h
    if (high>low) return l+' 待核（潜在上浮 < 0.01）'
    return l+(open?' 待核（当前不改变分值）':'')
  }
  function summarize(rows) {
    let base=0,envGap=0,known=0,extra=0,pending=0,warning=0,watch=0,redShare=0,draftShare=0
    for (const x of rows) {
      if (x.E===null) envGap+=x.weight
      else base+=x.wE
      known+=x.wLo
      extra+=x.weight*(x.hi-x.lo)
      if (x.open) pending+=x.weight
      if (x.alert>85) warning+=x.weight
      else if (x.alert>75) watch+=x.weight
      if (x.red) redShare+=x.weight
      if (x.draft) draftShare+=x.weight
    }
    const beforeCap=[base+known,base+100*envGap+known+extra]
    const [low,high]=beforeCap.map(x=>Math.min(100,x))
    return {base:envGap?null:base,envGap,coverage:1-envGap,known,extra,beforeCap,low,high,
      display:display(low,high,pending>0||envGap>0),pending,warning,watch,redShare,draftShare}
  }
  function distribution(items,key) {
    const groups = new Map()
    for (const item of items) {
      const id = item[key]
      if (!groups.has(id)) groups.set(id,[])
      groups.get(id).push(item)
    }
    return Array.from(groups,([id,rows])=>{
      const share=rows.reduce((s,x)=>s+x.weight,0)
      const part=summarize(rows)
      const group={[key]:id,share,base:part.base,interval:part.beforeCap}
      if (key==='hs') group.dependency=Object.fromEntries(rows.map(x=>[x.iso,x.weight/share]))
      return group
    })
  }
  function compare(data,previous,markets) {
    if (!previous || previous.sha256!==data.previousHash || previous.sha256===data.sha256) return null
    const changes=[]
    for (const {iso} of markets) {
      const old=previous.markets.find(m=>m.iso===iso)
      const now=data.markets.find(m=>m.iso===iso).environment
      if (!old) continue
      const change={iso}
      for (const k of ['L','G','E']) {
        const value=k==='E'?now.value:now[k]
        if (number(old[k]) && number(value) && old[k]!==value) change[k]=[old[k],value]
      }
      if (Object.keys(change).length>1) changes.push(change)
    }
    return {batchId:previous.batchId,through:previous.through,changes}
  }
  function evaluatePortfolio(data,lines,opts={}) {
    const {method='share',annualAmount,previous=data.previous,obligations=data.obligations}=opts
    const layer=matched(data,obligations)
    const items=validatePortfolio(lines,method).map(line=>{
      const {iso,hs,weight}=line
      const {value:E,L,G}=data.markets.find(m=>m.iso===iso).environment
      for (const v of [E,L,G]) if (v!==null && (!number(v)||v<0||v>100)) throw Error('环境值越界')
      const cell=regulatory(data,line,layer)
      return {iso,hs,weight,E,L,G,alert:Math.max(L??-1,G??-1),...cell,
        wE:E===null?null:weight*E,wLo:weight*cell.lo,wHi:weight*cell.hi}
    })
    const totals=summarize(items)
    const markets=distribution(items,'iso'), products=distribution(items,'hs')
    const convert=(rows,key)=>Object.fromEntries(rows.map(x=>[x[key],annualAmount*x.share]))
    const amountView=number(annualAmount) && annualAmount>0 ? {
      markets:convert(markets,'iso'),products:convert(products,'hs'),warning:annualAmount*totals.warning,
      watch:annualAmount*totals.watch,pending:annualAmount*totals.pending
    } : null
    return {version:'DADA-v2.0',cap,asOf:cutoff(data),batchId:data.batchId,sha256:data.sha256,
      ...totals,items,markets,products,batchDelta:compare(data,previous,markets),amountView}
  }
  function exploreCategory(data,hs,watchedIsos=[]) {
    return data.markets.map(({iso,months})=>{
      const r=evaluatePortfolio(data,[{iso,hs,value:100}])
      const old=months[months.length-2]?.environment
      return {...r,iso,watched:watchedIsos.includes(iso),monthlyChange:number(old)&&r.base!==null?r.base-old:null}
    })
  }

  function extractRegulatorySignals(data,portfolioItems,obligations) {
    const groups={confirmed:[],pending:[],stock:[],drafts:[],news:[]}
    const index=new Map()
    function add(entry,row) {
      const key=JSON.stringify([entry.layer,entry.eventId ?? row.iso+'/'+hsOf(row)])
      if (!index.has(key)) {
        const group={...entry,lines:[],details:[]}
        index.set(key,group)
        groups[entry.layer].push(group)
      }
      const group=index.get(key)
      if(entry.layer==='news'){
        if(!group.matchedHs)group.matchedHs=[]
        if(!group.matchedHs.includes(hsOf(row)))group.matchedHs.push(hsOf(row))
        if(group.issuingMarkets.includes(row.iso))group.local=true
        return
      }
      const id=row.iso+'/'+hsOf(row)
      if (!group.lines.includes(id)) group.lines.push(id)
      group.details.push({...entry,line:id})
    }
    for (const row of portfolioItems) {
      const item=row.obligations ? row : regulatory(data,row,matched(data,obligations ?? data.obligations))
      for (const e of item.obligations) add(e,row)
      if (item.reason && !item.obligations.some(e=>e.layer==='pending')) {
        add({layer:'pending',reason:item.reason,source:null,eventId:null},row)
      }
    }
    const end=day(cutoff(data))
    for (const n of data.news) {
      if (!safe(n.source) || !(day(n.date)<=end && day(n.date)>end-30)) continue
      for (const row of portfolioItems) {
        if (n.matches.some(m=>hsOf(m)===hsOf(row))) add({...n,issuingMarkets:n.markets,symbol:n.symbol,eventId:n.event,layer:'news'},row)
      }
    }
    return groups
  }
  return {validatePortfolio,resolveCell,evaluateMarket,evaluatePortfolio,exploreCategory,extractRegulatorySignals}
})()
if (typeof module!=='undefined') module.exports = DadaEngine
else globalThis.DadaEngine = DadaEngine
