'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const base=require('../market-check/wto20-20261219/coverage.json')
const monthlyFile=path.join(__dirname,'daily','monthly-coverage.json')
function extend(existing,sources,until){
 if(sources.portwatch?.status!=='ok'||sources.gpr?.status!=='ok')return existing
 const expected=existing.scope.targets.split(' ')
 const rows=existing.marketMonths.slice()
 let latest=rows.map(x=>x.month).sort().at(-1)
 for(;;){
  const [y,m]=latest.split('-').map(Number), next=new Date(Date.UTC(y,m,1)).toISOString().slice(0,7)
  const monthEnd=new Date(Date.UTC(y,m+1,0)).toISOString().slice(0,10)
  if(monthEnd>until)break
  const ports=sources.portwatch.rows?.filter(r=>r.year+'-'+String(r.month).padStart(2,'0')===next)||[]
  const values=sources.gpr.monthlyRows?.find(x=>x.month===next)?.values
  if(!sources.gpr.completeMonths.includes(next)||!sources.portwatch.completeMonths.includes(next)||!values||ports.length!==expected.length)break
  const days=Number(monthEnd.slice(-2))
  const newRows=expected.map(iso=>{
   const r=ports.find(x=>x.ISO3===iso)
   assert(r&&r.portid===sources.portwatch.portMapping[iso]&&r.days===days&&r.callN===days&&r.tonN===days)
   assert(Number.isFinite(values[iso])&&values[iso]>=0&&values[iso]<=100)
   assert(Number.isFinite(r.calls)&&r.calls>=0&&Number.isFinite(r.tons)&&r.tons>=0)
   return {iso,month:next,portCalls:r.calls,portTons:r.tons,gpr:values[iso]}
  })
  rows.push(...newRows)
  latest=next
 }
 return rows.length>existing.marketMonths.length?{...existing,marketMonths:rows}:existing
}
function prepare(sources,until){
 const previous=fs.existsSync(monthlyFile)?JSON.parse(fs.readFileSync(monthlyFile,'utf8')):base
 const next=extend(previous,sources,until)
 if(next!==previous){
  const temp=monthlyFile+'.'+process.pid+'.tmp'
  fs.writeFileSync(temp,JSON.stringify(next))
  fs.renameSync(temp,monthlyFile)
 }
 return {file:fs.existsSync(monthlyFile)?monthlyFile:null,inserted:next.marketMonths.length-previous.marketMonths.length}
}
module.exports={extend,prepare}
