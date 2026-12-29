const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { scope, sources } = require('../market-check/wto20-20261219/coverage.json')
const members = require('../eping/WTOlab/members.json')
const [from = scope.from, to = scope.to, run = 'history-20261219'] = process.argv.slice(2)
const validDate = text => /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(text).toISOString().slice(0,10) === text
assert(validDate(from) && validDate(to) && from <= to)
assert(/^[a-z0-9-]+$/.test(run))
assert(process.env.WTO_API_KEY, 'WTO credential unavailable')
const directory = path.join(__dirname,'raw',run,from+'_'+to)
fs.mkdirSync(directory,{recursive:true})
const read = file => JSON.parse(fs.readFileSync(file))
function save(file, data){
  const tmp = file+'.'+process.pid+'.tmp'
  fs.writeFileSync(tmp,JSON.stringify(data))
  fs.renameSync(tmp,file)
}
function log(message){
  fs.appendFileSync(path.join(directory,'log.ndjson'),JSON.stringify({utc:new Date(),message})+'\n')
}
async function fetchPage(member,page){
  const args = new URLSearchParams({language:1,countryIds:member.value,distributionDateFrom:from,distributionDateTo:to,page,pageSize:100})
  const url = 'https://api.wto.org/eping/notifications/search?'+args
  for(let attempt=1;;attempt++){
    try{
      await new Promise(resolve=>setTimeout(resolve,400*attempt*attempt))
      const response = await fetch(url,{headers:{'Ocp-Apim-Subscription-Key':process.env.WTO_API_KEY},redirect:'error',signal:AbortSignal.timeout(45000)})
      if(!response.ok)throw Error('HTTP '+response.status)
      const data = await response.json()
      assert(data.currentPage===page && data.pageSize===100 && Number.isInteger(data.totalCount) && data.totalCount>=0 && Array.isArray(data.items),'Bad page metadata')
      return {url,utc:new Date(),data}
    }catch(error){
      log(member.value+' page '+page+' attempt '+attempt+' '+error.message)
      if(attempt>=4||/HTTP 40[13]/.test(error.message))throw error
    }
  }
}
const fingerprint = page => JSON.stringify(page.data.items.map(x=>[x.id,x.distributionDate,x.documentSymbol]))
async function collect(id){
  const member = members.find(m=>m.value===id)
  assert(member)
  const dir = path.join(directory,id)
  fs.mkdirSync(dir,{recursive:true})
  const done = path.join(dir,'complete.json')
  if(fs.existsSync(done))return read(done)
  const pageFile = i => path.join(dir,'page-'+i+'.json')
  const first = await fetchPage(member,1)
  if(fs.existsSync(pageFile(1))){
    const cached = read(pageFile(1))
    assert(cached.data.totalCount===first.data.totalCount && fingerprint(cached)===fingerprint(first),'Source changed during resume. Use a new run name.')
  }else save(pageFile(1),first)
  const total = first.data.totalCount, pages = Math.max(1,Math.ceil(total/100)), ids = new Set()
  for(let i=1;i<=pages;i++){
    const file = pageFile(i)
    const raw = fs.existsSync(file)?read(file):await fetchPage(member,i)
    const {data} = raw
    assert(data.currentPage===i && data.totalCount===total && data.items.length===Math.max(0,Math.min(100,total-(i-1)*100)),'Page changed or incomplete')
    for(const row of data.items){
      const date = row.distributionDate?.slice(0,10)
      assert(row.notifyingMember===member.text && row.notifyingMemberCode===id && date>=from && date<=to && row.id!=null && row.documentSymbol && row.area && row.notificationType,'Unexpected member, date or schema')
      assert(!ids.has(String(row.id)),'Duplicate pagination ID')
      ids.add(String(row.id))
    }
    if(!fs.existsSync(file))save(file,raw)
  }
  if(pages>1){
    const latest = await fetchPage(member,1)
    assert(latest.data.totalCount===total && fingerprint(latest)===fingerprint(first),'Source changed while paging')
  }
  const result = {id,member:member.text,from,to,total,pages,utc:new Date()}
  save(done,result)
  log(id+' completed '+total)
  console.log(id,total)
  return result
}
async function main(){
  const pending = Object.keys(sources), results = [], failures = []
  await Promise.all(Array.from({length:3},async()=>{
    while(pending.length){
      const id = pending.shift()
      try{ results.push(await collect(id)) }
      catch(error){failures.push(id);log(id+' failed '+error.message);console.error(id,error.message)}
    }
  }))
  assert(!failures.length,'Incomplete sources '+failures.join(', '))
  save(path.join(directory,'manifest.json'),results.sort((a,b)=>a.id.localeCompare(b.id)))
}
main().catch(error=>{console.error(error.message);process.exitCode=1})

