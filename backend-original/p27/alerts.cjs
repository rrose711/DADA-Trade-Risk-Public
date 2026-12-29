'use strict'

const assert = require('node:assert/strict')
const history = require('../p26/output/public-map.json').history
const thresholdsDefault = [70,75,80,85,90,95]
const dimensions = ['T','L','G']
const validScore = score => Number.isFinite(score) && score >= 0 && score <= 100
const validMonth = month => typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
const monthNumber = month => Number(month.slice(0,4)) * 12 + Number(month.slice(5))
const key = row => row.iso+':'+row.month
const chronological = (a,b) => a.iso.localeCompare(b.iso) || a.month.localeCompare(b.month)
const overThreshold = (score, threshold) => validScore(score) && score > threshold
const positiveRatio = (numerator,denominator) => denominator ? numerator/denominator : null

function duration(rows, threshold) {
  const runs = []
  let previous
  for (const row of rows) {
    if (!overThreshold(row.score,threshold)) continue
    const continues = previous && previous.iso===row.iso && monthNumber(previous.month)+1===monthNumber(row.month)
    if (continues) {
      const current = runs.at(-1)
      current.end = row.month
      current.months++
    } else {
      runs.push({iso:row.iso,start:row.month,end:row.month,months:1})
    }
    previous=row
  }
  const histogram = {}
  for (const run of runs) histogram[run.months] = (histogram[run.months]||0)+1
  return {
    episodes:runs.length,
    longest:runs.length ? Math.max(...runs.map(x=>x.months)) : null,
    meanMonths:positiveRatio(runs.reduce((sum,x)=>sum+x.months,0),runs.length),
    histogram,runs,
  }
}

function stats(rows, threshold) {
  const eligible = rows.filter(x=>validScore(x.score)).length
  const alerts = rows.filter(x=>overThreshold(x.score,threshold)).length
  return {total:rows.length,eligible,missing:rows.length-eligible,alerts,
    alertRate:positiveRatio(alerts,eligible),duration:duration(rows,threshold)}
}

function perMarket(rows, markets, threshold) {
  return Object.fromEntries(markets.map(iso=>[iso,stats(rows.filter(x=>x.iso===iso),threshold)]))
}

function checkRow(row) {
  assert(row && typeof row.iso==='string' && /^[A-Z]{3}$/.test(row.iso),'Invalid market')
  assert(validMonth(row.month),'Invalid observation month')
}

function validateScores(row, fields) {
  for (const field of fields) {
    assert(row[field]==null || validScore(row[field]),'Invalid score '+field+' '+key(row))
  }
}

function buildAlerts(rows=history, {thresholds=thresholdsDefault,baseline=85,tradeRows=[]}={}) {
  assert(Array.isArray(rows) && Array.isArray(tradeRows) && Array.isArray(thresholds))
  assert(validScore(baseline) && thresholds.every(validScore),'Invalid threshold')
  const levels = [...new Set([...thresholds,baseline])].sort((a,b)=>a-b)
  const observations = [...rows].sort(chronological)
  const observationsByKey = new Map()
  for (const row of observations) {
    checkRow(row)
    validateScores(row,dimensions)
    assert(!observationsByKey.has(key(row)),'Duplicate market-month '+key(row))
    observationsByKey.set(key(row),row)
  }
  const markets = [...new Set(observations.map(x=>x.iso))]
  const byDimension = Object.fromEntries(dimensions.map(d=>[d,observations.map(row=>({
    iso:row.iso,month:row.month,score:row[d]??null,dimension:d,scope:null,
    ...(d==='L' && row.logisticsQuality ? {quality:row.logisticsQuality}:{}),
  }))]))
  const byScope = new Map()
  for (const row of tradeRows) {
    checkRow(row)
    validateScores(row,['T'])
    assert(typeof row.scope==='string' && row.scope.trim().length>0,'Trade scope required')
    assert(observationsByKey.has(key(row)),'Trade row lies outside observed market-month grid')
    if(!byScope.has(row.scope))byScope.set(row.scope,new Map())
    const index=byScope.get(row.scope)
    assert(!index.has(key(row)),'Duplicate scoped trade market-month')
    index.set(key(row),row)
  }
  for (const [scope, index] of byScope) {
    const scoped = observations.map(row=>({
      iso:row.iso,month:row.month,dimension:'T',scope,score:index.get(key(row))?.T??null,
    }))
    byScope.set(scope, scoped)
  }

  const comparisons = levels.map(threshold=>{
    const marketDimensions = dimensions.map(d=>perMarket(byDimension[d],markets,threshold))
    return {
      threshold,
      dimensions:Object.fromEntries(dimensions.map(d=>[d,stats(byDimension[d],threshold)])),
      byMarket:Object.fromEntries(markets.map(iso=>[iso,Object.fromEntries(dimensions.map((d,i)=>[d,marketDimensions[i][iso]]))])),
      tradeByScope:Object.fromEntries([...byScope].map(([scope, panel])=>[scope,{
        overall:stats(panel,threshold),byMarket:perMarket(panel,markets,threshold),
      }])),
    }
  })
  const baselineAlerts = [...Object.values(byDimension),...byScope.values()].flat()
    .filter(row=>overThreshold(row.score,baseline))
    .sort((a,b)=>chronological(a,b) || a.dimension.localeCompare(b.dimension) || (a.scope||'').localeCompare(b.scope||''))
  const latestMonth = observations.reduce((last,x)=>last===null || x.month>last ? x.month:last,null)
  return {
    baseline,comparison:'>',markets,latestMonth,baselineAlerts,
    latestAlerts:baselineAlerts.filter(x=>x.month===latestMonth),
    denominator:'Eligible 0–100 scores for each reported dimension and explicit trade scope in the observed market-month grid. Missing values are excluded from rates.',
    durationUnit:'Observed consecutive calendar months above the threshold within one market and one dimension or trade scope.',
    comparisons,
  }
}

module.exports = {buildAlerts}
