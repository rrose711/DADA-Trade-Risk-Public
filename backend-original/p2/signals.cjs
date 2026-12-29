'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { marketHistory, percentile, robust } = require('../model-lab/metrics.cjs')
const coverage = require('../market-check/wto20-20261219/coverage.json')

const methods = ['absolute', 'relative', 'dual']
const candidateLevels = [70, 80, 90]
const ARCHIVE = 'data-20261216/gpr/raw.dta'
const PORT_ARCHIVE = 'market-check/wto20-20261219/coverage.json'
const fraction = (numerator, denominator) => denominator > 0 ? numerator / denominator : null
const monthDate = (year, month) => new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7)

function precedingMonth(month, count) {
  const [y, m] = month.split('-').map(Number)
  return monthDate(y, m - 1 - count)
}

function gprArchive() {
  const dta = fs.readFileSync(path.join(__dirname, '..', ARCHIVE))
  function section(name) {
    const opening = '<' + name + '>'
    const found = dta.indexOf(opening)
    assert(found >= 0, name)
    const start = found + opening.length
    const end = dta.indexOf('</' + name + '>', start)
    assert(end >= start, name)
    return dta.subarray(start, end)
  }
  const names = section('varnames')
  const cases = section('data')
  const types = section('variable_types')
  assert(types.every((b, i) => b === (i % 2 === 0 ? 247 : 255)))
  const variables = types.length / 2
  const nameWidth = 129
  assert.equal(names.length, variables * nameWidth)
  const columns = Array.from({length: variables}, (_, i) =>
    names.toString('utf8', i * nameWidth, (i + 1) * nameWidth).split('\0')[0])
  assert.equal(columns[0], 'month')
  return (iso, month) => {
    const [year, mm] = month.split('-').map(Number)
    const index = (year - 1900) * 12 + mm - 1
    const base = index * variables * 4
    const column = columns.indexOf('GPRC_' + iso)
    assert(column > 0, 'Missing country GPRC ' + iso)
    assert.equal(cases.readFloatLE(base), (year - 1960) * 12 + mm - 1)
    const value = cases.readFloatLE(base + 4 * column)
    return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null
  }
}

function groupMarkets(rows) {
  const result = new Map()
  for (const row of rows) {
    if (!result.has(row.iso)) result.set(row.iso, [])
    result.get(row.iso).push(row)
  }
  for (const series of result.values()) {
    series.sort((a,b) => a.month.localeCompare(b.month))
    assert.equal(new Set(series.map(x=>x.month)).size,series.length)
  }
  return result
}

function nearestRank(sample, level) {
  const sorted = [...sample].sort((a,b) => a-b)
  return sorted[Math.ceil(sorted.length * level / 100) - 1]
}

function rollingThresholds(rows, field, config) {
  const {absolute, relativePercentile, lookback, minimum} = config
  assert(Number.isFinite(absolute) && absolute >= 0 && absolute <= 100)
  assert(relativePercentile > 0 && relativePercentile <= 100)
  assert(Number.isInteger(lookback) && Number.isInteger(minimum) && minimum > 0 && lookback >= minimum)
  return [...groupMarkets(rows).values()].flatMap(series=>series.map((row,i)=>{
    const sample = series.slice(0,i).filter(x=>x.month>=precedingMonth(row.month,lookback)).map(x=>x[field]).filter(Number.isFinite)
    const cutoff = sample.length >= minimum ? nearestRank(sample,relativePercentile) : null
    const score = row[field]
    const fixed = Number.isFinite(score) ? score >= absolute : null
    const relative = fixed !== null && cutoff !== null ? score > 0 && score >= cutoff : null
    return {month:row.month,iso:row.iso,absolute:fixed,relative,dual:relative===null?null:fixed||relative,prior:sample.length,cutoff}
  }))
}

function outcome(field,current,next) {
  if (!next) return null
  if (field.startsWith('L')) return next.portDualDecline
  return Number.isFinite(next.gpr) && Number.isFinite(current.gprBaseline)
    ? next.gpr > current.gprBaseline : null
}

function summarize(items, method) {
  const available = items.filter(x=>typeof x[method]==='boolean')
  const labeled = available.filter(x=>typeof x.label==='boolean')
  const alerts = available.filter(x=>x[method])
  const evaluatedAlerts = labeled.filter(x=>x[method])
  const positives = labeled.filter(x=>x.label)
  const hits = evaluatedAlerts.filter(x=>x.label).length
  const falsePositive = evaluatedAlerts.length-hits
  const falseNegative = positives.length-hits
  return {
    scored:available.length, labeled:labeled.length, actual:positives.length,
    alerts:alerts.length, evaluatedAlerts:evaluatedAlerts.length, hits, falsePositive, falseNegative,
    precision:fraction(hits,evaluatedAlerts.length),recall:fraction(hits,positives.length),
    triggerRate:fraction(alerts.length,available.length), baseRate:fraction(positives.length,labeled.length)
  }
}

function evaluateThresholds(rows, field, config, excludeDependentPort=false) {
  const selected = excludeDependentPort
    ? rows.map(x=>x.nearlyFixedTonsPerCall?{...x,[field]:null}:x)
    : rows
  const signals = rollingThresholds(selected,field,config)
  const index = new Map(rows.map(x=>[x.iso+x.month,x]))
  const items = signals.map(x=>{
    const current = index.get(x.iso+x.month)
    const next = index.get(x.iso+precedingMonth(x.month,-1))
    return {...x,label:outcome(field,current,next)}
  })
  const matched = items.filter(x=>methods.every(m=>typeof x[m]==='boolean'))
  return {
    field,config,excludeDependentPort,
    available:Object.fromEntries(methods.map(m=>[m,summarize(items,m)])),
    matched:Object.fromEntries(methods.map(m=>[m,summarize(matched,m)]))
  }
}

function summarizeLeadIn(series, i) {
  const trailing = series.slice(Math.max(0,i-12),i)
  const baseline = key=> {
    const sorted = trailing.map(x=>x[key]).filter(Number.isFinite).sort((a,b)=>a-b)
    if(sorted.length!==12)return null
    return (sorted[5]+sorted[6])/2
  }
  const row=series[i]
  const component=(key,method)=>{
    if(row.L===null)return null
    if(row[key]>=0)return 0
    return method(trailing.map(x=>-x[key]),-row[key])
  }
  const rank=(sample,current)=>Math.max(0,2*(percentile(sample,current)-50))
  return {
    portCallYoyBaseline:baseline('yoyCalls'),portTonYoyBaseline:baseline('yoyTons'),
    portCallSignal:component('yoyCalls',rank),portTonSignal:component('yoyTons',rank),
    portCallRobust:component('yoyCalls',robust),portTonRobust:component('yoyTons',robust),
    portIndicatorGroups:row.nearlyFixedTonsPerCall?1:row.L===null?null:2
  }
}

function buildSignals(monthRows=coverage.marketMonths){
  const gpr = gprArchive()
  const grouped = groupMarkets(monthRows)
  const rows = [...grouped].flatMap(([iso, group])=>{
    assert(group.every((x,i)=>i===0||precedingMonth(x.month,1)===group[i-1].month))
    const {month: firstMonth} = group[0]
    const leadIn = Array.from({length:36},(_,i)=>{
      const month = precedingMonth(firstMonth,36-i)
      return {iso,month,gpr:gpr(iso,month),portCalls:null,portTons:null}
    })
    for (const row of group) if(row.month<=coverage.scope.to.slice(0,7))assert.equal(row.gpr,gpr(iso,row.month),'GPR vintage mismatch '+iso+' '+row.month)
    const series = marketHistory([...leadIn,...group])
    return series.flatMap((row,i)=>{
      if(i<leadIn.length)return []
      const {local,eu,...values} = row
      return [{...values,...summarizeLeadIn(series,i),
        logisticsQuality:row.nearlyFixedTonsPerCall?'dependent-tonnage-proxy':row.L===null?'insufficient-history':'observed'
      }]
    })
  })
  const comparisons = ['L','Lrobust','G','Grobust'].flatMap(field=>candidateLevels.flatMap(level=>{
    const config={absolute:level,relativePercentile:level,lookback:12,minimum:6}
    const main=evaluateThresholds(rows,field,config)
    return field.startsWith('L')?[main,evaluateThresholds(rows,field,config,true)]:[main]
  }))
  return {rows,validation:{
    sources:{port:PORT_ARCHIVE,gpr:ARCHIVE,gprLeadInMonths:36},
    vintage:'Retrospective source snapshot; monthly release vintages, publication lag and subsequent revisions were not replayed.',
    alertRules:{absolute:'shared score cutoff by dimension',relative:'positive score at or above nearest-rank percentile of prior market scores',dual:'absolute or relative, with both tracks available'},
    proxyLabels:{L:'next-month simultaneous declines in annual port calls and estimated imports',G:'next-month country GPRC exceeds the historical median known to the scoring month'},
    validationUnit:'market-month, statistically dependent across markets and over time; UTC calendar months',
    comparisons
  }}
}

module.exports={buildSignals,evaluateThresholds,rollingThresholds}


