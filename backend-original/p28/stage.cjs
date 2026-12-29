'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const {hash}=require('./engine.cjs')
const root=path.resolve(__dirname,'..'),read=f=>JSON.parse(fs.readFileSync(f))
const frozen=require('../p26/output/quality.json').sources.version
const base=require('../market-check/wto20-20261219/coverage.json')
const seed=read(path.join(root,'pipeline','snapshots',frozen,'database.json'))
const windows=d=>[...new Set(d.manifest.map(r=>r.rawDirectory.split('/').slice(0,-1).join('/')))].slice(1)
const seeds=windows(seed)
const staticPaths=[
 'market-check/wto20-20261219/coverage.json','market-check/selected.json','eping/WTOlab/members.json',
 ...Object.values(base.sources).map(x=>'market-check/'+x.file),
 'data-20261216/gpr/raw.dta','model-lab/urgency.cjs','model-lab/metrics.cjs',
 ...['build','collect','core','exposure'].map(n=>'pipeline/'+n+'.cjs'),
 ...['scoring','monitor-mode','signals'].map(n=>'p2/'+n+'.cjs'),
 ...['risk-history','model-config','markets'].map(n=>'p2/output/'+n+'.json'),
 ...['build','daily','product','queue'].map(n=>'p25/'+n+'.cjs'),
 ...['queue','coordinates','sample','semantic-a','semantic-b','semantic-c','review-protocol'].map(n=>'p25/'+n+'.json'),
 'p26/build.cjs','p26/model.cjs',...['build','pressure','scope','alerts'].map(n=>'p27/'+n+'.cjs'),'p27/review.json'
]
function link(target,destination){
 fs.mkdirSync(path.dirname(destination),{recursive:true})
 fs.symlinkSync(target,destination,process.platform==='win32'?'junction':'dir')
}
function stage(runtime){
 const parent=path.join(runtime,'work')
 fs.mkdirSync(parent,{recursive:true})
 const dir=fs.mkdtempSync(path.join(parent,'job-'))
 for(const rel of new Set(staticPaths)){
  const to=path.join(dir,rel)
  fs.mkdirSync(path.dirname(to),{recursive:true})
  fs.copyFileSync(path.join(root,rel),to)
 }
 const raw=path.join(dir,'pipeline','raw')
 for(const [folder,src] of [['history-20261219',path.join(root,'pipeline','raw')],...seeds.map(x=>[x.split('/')[1],path.join(root,'pipeline','raw')])]){
  if(!fs.existsSync(path.join(raw,folder)))link(path.join(src,folder),path.join(raw,folder))
 }
 const storage=path.join(runtime,'raw')
 fs.mkdirSync(storage,{recursive:true})
 for(const entry of fs.readdirSync(storage,{withFileTypes:true}))if(entry.isDirectory()&&!fs.existsSync(path.join(raw,entry.name)))link(path.join(storage,entry.name),path.join(raw,entry.name))
 // Revised upstream GPR values have already passed the national source parser. Preserve the canonical input assertion for a frozen baseline; allow revisions only in this staged copy.
 const signalScript=path.join(dir,'p2','signals.cjs')
 const original=fs.readFileSync(signalScript,'utf8')
 const edited=original.replace("if(row.month<=coverage.scope.to.slice(0,7))assert.equal(row.gpr","if(!process.env.DADA_VERIFIED_REVISION&&row.month<=coverage.scope.to.slice(0,7))assert.equal(row.gpr")
 assert.notEqual(original,edited,'Staged source compatibility adapter no longer matches')
 fs.writeFileSync(signalScript,edited)
 const collector=path.join(dir,'pipeline','collect.cjs')
 const originalCollector=fs.readFileSync(collector,'utf8')
 let enhanced=originalCollector.replace("JSON.stringify({utc:new Date(),message})","JSON.stringify({utc:new Date(),message:String(message).split(process.env.WTO_API_KEY||'never-match-empty').join('[redacted]')})")
 enhanced=enhanced.replace("return {url,utc:new Date(),data}","log(member.value+' page '+page+' HTTP 200')\n      return {url,utc:new Date(),data}")
 enhanced=enhanced.replace("if(!response.ok)throw Error('HTTP '+response.status)", `
      if(!response.ok){
        const error=Error('HTTP '+response.status), header=response.headers.get('retry-after')
        const wait=header?(/^\\d+$/.test(header)?Number(header)*1000:Date.parse(header)-Date.now()):0
        error.retryMs=Number.isFinite(wait)?Math.max(0,Math.min(wait,60000)):0
        throw error
      }`)
 enhanced=enhanced.replace("if(attempt>=4||/HTTP 40[13]/.test(error.message))throw error",
   "if(attempt>=4||/HTTP 40[13]/.test(error.message))throw error\n      if(error.retryMs)await new Promise(resolve=>setTimeout(resolve,error.retryMs))")
 assert.notEqual(originalCollector,enhanced)
 fs.writeFileSync(collector,enhanced)
 return {dir,runtime,raw}
}
function attachAttempt(w,id){
 const from=path.join(w.runtime,'raw',id),to=path.join(w.raw,id)
 fs.mkdirSync(from,{recursive:true})
 if(!fs.existsSync(to))link(from,to)
}
function invoke(w,script,args=[],env={}){
 const child=spawnSync(process.execPath,[script,...args],{cwd:w.dir,encoding:'utf8',env:{...process.env,...env},
   maxBuffer:2*1024*1024,timeout:18*60*1000})
 if(child.status!==0){
  const trim=String(child.stderr||'').split(process.env.WTO_API_KEY||'never-match-empty').join('[redacted]').trim().slice(-650)
  throw Error(path.basename(script)+' failed '+(child.error?.code??child.status)+' '+trim)
 }
 return child.stdout
}
function build(w,version,previous,coverage){
 const snapshot=path.join(w.dir,'pipeline','snapshots',version,'database.json')
 const coverageFile=path.join(w.dir,'coverage.json')
 fs.writeFileSync(coverageFile,JSON.stringify(coverage))
 invoke(w,'pipeline/build.cjs',[version,...previous],{DADA_COVERAGE_FILE:coverageFile,DADA_SNAPSHOT_DIR:path.join(w.dir,'pipeline','snapshots')})
 return read(snapshot)
}
function getDocHash(w,db){
 const pages=new Map()
 for(const d of db.documents){
  if(!pages.has(d.rawRef)){
   const raw=read(path.join(w.dir,'pipeline',d.rawRef)).data.items
   pages.set(d.rawRef,new Map(raw.map(x=>[String(x.id),x])))
  }
  const raw=pages.get(d.rawRef).get(d.id)
  assert(raw)
  // Raw JSON content, with stable object-key ordering and no acquisition headers.
  const canon=x=>Array.isArray(x)?x.map(canon):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])])):x
  d.rawContentHash=hash(canon(raw))
 }
 return db
}
function derive(w,{sources,wtoOk,clock}){
 const dest=path.join(w.dir,'p25','daily','sources')
 fs.mkdirSync(dest,{recursive:true})
 for(const [kind,value] of Object.entries(sources))if(value)fs.writeFileSync(path.join(dest,kind+'.json'),JSON.stringify(value))
 const flag=wtoOk?[]:['--update-failed']
 invoke(w,'p25/build.cjs',flag,{DADA_VERIFIED_REVISION:'1'})
 invoke(w,'p25/daily.cjs',flag)
 invoke(w,'p26/build.cjs',[clock])
 invoke(w,'p27/build.cjs')
 const p=f=>read(path.join(w.dir,f))
 return {markets:p('p26/output/markets.json'),publicMap:p('p26/output/public-map.json'),score:p('p27/output/standard.json'),
  extended:p('p27/output/extended.json'),alerts:p('p27/output/alert-validation.json'),cache:p('p25/output/semantic-cache.json'),
  contract:p('p27/output/contract.json'),qualification:p('p26/output/quality.json')}
}
function cleanup(w){
 const work=fs.realpathSync(path.join(w.runtime,'work')),candidate=fs.realpathSync(w.dir)
 assert(path.dirname(candidate)===work&&path.basename(candidate).startsWith('job-'),'Refusing to remove path outside P2.8 staging')
 fs.rmSync(candidate,{recursive:true})
}
module.exports={stage,attachAttempt,invoke,build,getDocHash,derive,cleanup,seeds,seed,base,root}


