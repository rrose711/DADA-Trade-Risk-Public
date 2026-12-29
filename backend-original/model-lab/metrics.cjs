const DEFAULT_WEIGHTS = {T: 0.4, L: 0.4, G: 0.2}
const isNumber = Number.isFinite
const positive = x => isNumber(x) && x > 0
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length

function percentile(history, current) {
  if (!history.length || !isNumber(current)) return null
  const below = history.filter(x => x < current).length
  const equal = history.filter(x => x === current).length
  return 100 * (below + equal / 2) / history.length
}

function median(history) {
  const sorted = [...history].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function robust(history, current) {
  if (!history.length || !isNumber(current)) return null
  const center = median(history)
  const scale = 1.4826 * median(history.map(x => Math.abs(x - center)))
  if (scale === 0) return null
  return Math.min(100, Math.max(0, (current - center) / scale * 25))
}

function fromPercentile(history, current) {
  const p = percentile(history, current)
  return p === null ? null : Math.max(0, 2 * (p - 50))
}

function paired(a,b) {
  return [a,b].every(isNumber) ? mean([a,b]) : null
}

function relativeChange(now, prior) {
  return isNumber(now) && now >= 0 && positive(prior) ? now / prior - 1 : null
}

function marketHistory(rows) {
  const byMonth = new Map(rows.map(row => [row.month, row]))
  const dated = rows.map(row => {
    const lastYear = String(Number(row.month.slice(0,4))-1)+row.month.slice(4)
    const prior = byMonth.get(lastYear)
    return {...row, yoyCalls: relativeChange(row.portCalls,prior?.portCalls),
      yoyTons: relativeChange(row.portTons,prior?.portTons)}
  })
  return dated.map((row,i) => {
    const trailing = dated.slice(Math.max(0,i-12),i)
    const callHistory=trailing.map(x=>x.yoyCalls).filter(isNumber).map(x=>-x)
    const tonHistory=trailing.map(x=>x.yoyTons).filter(isNumber).map(x=>-x)
    const ratios=[...trailing,row].filter(x=>positive(x.portCalls)&&positive(x.portTons)).map(x=>x.portTons/x.portCalls)
    const nearlyFixedTonsPerCall=ratios.length===13&&(Math.max(...ratios)-Math.min(...ratios))/median(ratios)<0.0001
    const gprHistory=dated.slice(Math.max(0,i-36),i).map(x=>x.gpr).filter(isNumber)
    const portReady = callHistory.length===12 && tonHistory.length===12 && [row.yoyCalls,row.yoyTons].every(isNumber)
    const gprReady = gprHistory.length>=24 && isNumber(row.gpr)
    const portScore = method => portReady ? paired(
      row.yoyCalls<0 ? method(callHistory,-row.yoyCalls) : 0,
      row.yoyTons<0 ? method(tonHistory,-row.yoyTons) : 0
    ) : null
    return {
      ...row, L:portScore(fromPercentile), Lrobust:portScore(robust),
      G:gprReady?fromPercentile(gprHistory,row.gpr):null,
      Grobust:gprReady?robust(gprHistory,row.gpr):null,
      gprBaseline:gprReady?median(gprHistory):null,
      nearlyFixedTonsPerCall,
      gprPriorMonths:gprHistory.length, portPriorMonths:Math.min(callHistory.length,tonHistory.length),
      portDualDecline: [row.yoyCalls,row.yoyTons].every(isNumber) ? row.yoyCalls<0 && row.yoyTons<0 : null
    }
  })
}

function enterprise(marketScores, amounts, weights=DEFAULT_WEIGHTS) {
  const dimensions=Object.keys(DEFAULT_WEIGHTS)
  if(Object.keys(weights).length!==dimensions.length||dimensions.some(k=>!Object.hasOwn(weights,k)||!isNumber(weights[k])||weights[k]<0)||
     Math.abs(dimensions.reduce((sum,k)=>sum+weights[k],0)-1)>1e-9){
    throw new Error('Invalid weights for T, L and G')
  }
  const entries=Object.entries(amounts)
  if (!entries.length || entries.some(([,v])=>!isNumber(v)||v<0)) throw new Error('Market amounts must be finite and nonnegative')
  const total=entries.reduce((n,[,v])=>n+v,0)
  if (!positive(total)) throw new Error('Total market amount must be finite and positive')
  let covered=0, weighted=0
  const missing=[]
  for(const [iso,amount] of entries.filter(([,v])=>v>0)){
    const value=marketScores[iso]
    if(!value || !dimensions.every(k=>isNumber(value[k])&&value[k]>=0&&value[k]<=100)){
      missing.push(iso)
      continue
    }
    weighted+=amount*Object.entries(weights).reduce((n,[k,w])=>n+value[k]*w,0)
    covered+=amount
  }
  const coveredScore=covered ? weighted/covered : null
  return {score:missing.length?null:coveredScore,coverage:covered/total,coveredScore,missing}
}

module.exports={percentile,robust,marketHistory,enterprise}


