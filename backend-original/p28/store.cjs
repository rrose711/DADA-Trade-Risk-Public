'use strict'
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const assert=require('node:assert/strict')
const {createHash,randomUUID}=require('node:crypto')
const LANES=['regulatory','monthly']
const STATUS_FILES=['manifest.json','update-status.json','source-health.json','update-summary.json','data-quality.json']
const PUBLIC_VERSION=/^versions\/(regulatory|monthly)-[a-f0-9]{64}\.json$/
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
function atomicBytes(file,bytes){
 fs.mkdirSync(path.dirname(file),{recursive:true})
 const temp=file+'.'+process.pid+'.'+randomUUID()+'.tmp'
 try{
  const fd=fs.openSync(temp,'wx')
  try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  fs.renameSync(temp,file)
 }finally{
  try{fs.unlinkSync(temp)}catch(error){if(error.code!=='ENOENT')throw error}
 }
}
function atomic(file,value){atomicBytes(file,JSON.stringify(value,null,2)+'\n')}
function discardInterruptedWrites(dir){
 const removed=[]
 for(const relative of ['', 'versions']){
  const folder=path.join(dir,relative)
  if(!fs.existsSync(folder))continue
  assert(fs.lstatSync(folder).isDirectory(),'Publication path must be a regular directory')
  for(const name of fs.readdirSync(folder)){
   const match=/^(.*\.json)\.([1-9]\d*)\.[a-f0-9-]{36}\.tmp$/.exec(name)
   if(!match||!(relative?PUBLIC_VERSION.test(relative+'/'+match[1]):STATUS_FILES.includes(match[1])))continue
   const pid=Number(match[2])
   if(!Number.isInteger(pid)||pid>2147483647||alive(pid))continue
   const file=path.join(folder,name)
   if(fs.lstatSync(file).isFile()){
    fs.unlinkSync(file)
    removed.push(relative?relative+'/'+name:name)
   }
  }
 }
 return removed
}
function scanPublic(value){
 function visit(item,where){
  if(item===null||typeof item==='boolean')return
  if(typeof item==='number'){assert(Number.isFinite(item),'Non-finite public number at '+where);return}
  if(typeof item==='string'){
   const decoded=item.replace(/%[0-9a-f]{2}/gi,x=>String.fromCharCode(parseInt(x.slice(1),16)))
   assert(!/(?:^|[\s"'(])(?:file:\/\/|[a-z]:[\\/]|\\\\|\/(?:home|Users|mnt|tmp|var|private)\/|(?:\.{1,2}\/)*(?:pipeline\/raw|raw\/|p28\/runtime|runtime\/|\.git\/))/i.test(decoded),
     'Internal path in public field '+where)
   assert(!/\b(?:Bearer|Basic)\s+[A-Za-z0-9_+/.=-]{12,}|\b(?:gh[pousr]_[a-z0-9_]{10,}|github_pat_[a-z0-9_]+|sk-[a-z0-9_-]{12,})|-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(decoded),
     'Secret-like value in public field '+where)
   assert(!/https?:\/\/[^\/\s]+:[^\/\s]+@/i.test(decoded),'URL credentials in public field '+where)
   assert(!/[?&](?:api[-_]?key|key|token|sig|signature|access[-_]?token|password|credential|subscription[-_]?key|ocp[-_]?apim[-_]?subscription[-_]?key|authorization|x-amz-[\w-]+)=/i.test(decoded),
     'Sensitive URL query in public field '+where)
   return
  }
  assert(item&&typeof item==='object'&&(Array.isArray(item)||[Object.prototype,null].includes(Object.getPrototypeOf(item))),'Invalid public value at '+where)
  if(Array.isArray(item))for(let i=0;i<item.length;i++)assert(Object.hasOwn(item,i),'Sparse public array at '+where)
  for(const [key,child] of Object.entries(item)){
   assert(!/^(?:__proto__|constructor|prototype|rawRef|rawPath|rawFile|rawDirectory|runtimePath|checkpointPath|headers|credentials?|authorization|password|secret|api[-_]?key|WTO_API_KEY|subscription[-_]?key|Ocp-Apim-Subscription-Key|access[-_]?token|refresh[-_]?token)$/i.test(key),'Forbidden public field '+key)
   visit(child,where+'.'+key)
  }
 }
 visit(value,'$')
}
function canonical(value){
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']'
 if(value!==null&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}'
 return JSON.stringify(value)
}
const payloadBytes=payload=>Buffer.from(canonical(payload)+'\n')
function validateEntry(lane,entry){
 assert(LANES.includes(lane),'Unknown publication lane')
 assert(entry&&/^[a-f0-9]{64}$/.test(entry.sha256)&&entry.file==='versions/'+lane+'-'+entry.sha256+'.json'&&PUBLIC_VERSION.test(entry.file),
  'Invalid '+lane+' version entry')
 assert(Number.isFinite(Date.parse(entry.publishedAt)),'Invalid version timestamp')
}
function readManifest(dir){
 const file=path.join(dir,'manifest.json')
 if(!fs.existsSync(file))return {schema:1,lanes:{}}
 assert(fs.lstatSync(file).isFile(),'Publication manifest must be a regular file')
 const m=read(file);assert.equal(m.schema,1);assert(m.lanes&&typeof m.lanes==='object')
 if(m.status!==undefined)scanPublic(m.status)
 for(const [lane,version] of Object.entries(m.lanes)){
  validateEntry(lane,version.current);assert(Array.isArray(version.history))
  for(const entry of version.history)validateEntry(lane,entry)
  const hashes=[version.current,...version.history].map(e=>e.sha256)
  assert.equal(new Set(hashes).size,hashes.length,'Duplicate published version')
 }
 return m
}
function readVersion(dir,lane,entry){
 validateEntry(lane,entry)
 assert(fs.lstatSync(path.join(dir,'versions')).isDirectory(),'Versions path must be a regular directory')
 const file=path.join(dir,entry.file)
 assert(fs.lstatSync(file).isFile(),'Published payload must be a regular file')
 const bytes=fs.readFileSync(file)
 assert.equal(digest(bytes),entry.sha256,'Published payload integrity check failed')
 const payload=JSON.parse(bytes);scanPublic(payload)
 return payload
}
function load(dir,lane,{fallback=true}={}){
 assert(LANES.includes(lane),'Unknown publication lane')
 return resolveLane(dir,lane,readManifest(dir).lanes[lane],fallback)
}
function resolveLane(dir,lane,info,fallback=true){
 if(!info)return null
 const entries=[info.current,...(fallback?info.history:[])]
 for(const [i,entry] of entries.entries()){
  try{return {payload:readVersion(dir,lane,entry),entry,fallback:i!==0}}
  catch(error){if(!fallback)throw error}
 }
 throw Error('No valid '+lane+' publication')
}
function retained(entries){
 const recent=new Set(entries.slice(0,7))
 const months=new Set()
 for(const entry of entries){
  const key=entry.publishedAt.slice(0,7)
  if(!months.has(key)){months.add(key);recent.add(entry)}
 }
 return entries.filter(e=>recent.has(e))
}
function publish(dir,payloads,{now=new Date(),validate=()=>{},prepareStatus}={}){
 const date=new Date(now)
 assert(Number.isFinite(+date),'Invalid publication time')
 const old=readManifest(dir),next=structuredClone(old),planned=[]
 for(const [lane,payload] of Object.entries(payloads)){
  assert(LANES.includes(lane),'Unknown publication lane')
  assert(payload&&typeof payload==='object'&&!Array.isArray(payload)&&Object.keys(payload).length,'Publication payload must be a nonempty object')
  scanPublic(payload)
  validate(lane,payload)
  const bytes=payloadBytes(payload)
  const sha256=digest(bytes),file='versions/'+lane+'-'+sha256+'.json'
  const previous=old.lanes[lane]
  const changed=previous?.current.sha256!==sha256
  const entry=changed?{file,sha256,publishedAt:date.toISOString()}:previous.current
  const previousEntries=previous?[previous.current,...previous.history]:[]
  const history=[]
  for(const item of previousEntries){
   if(item.sha256===sha256)continue
   try{readVersion(dir,lane,item);history.push(item)}catch{}
  }
  next.lanes[lane]={current:entry,history:retained([entry,...history]).slice(1)}
  planned.push({lane,bytes,entry})
 }
 // All proposed lanes pass validation before a referenced output can be written.
 const versions=path.join(dir,'versions')
 if(fs.existsSync(versions))assert(fs.lstatSync(versions).isDirectory(),'Versions path must be a regular directory')
 for(const {lane,bytes,entry} of planned){
  try{readVersion(dir,lane,entry)}
  catch{atomicBytes(path.join(dir,entry.file),bytes);readVersion(dir,lane,entry)}
 }
 if(prepareStatus){
  const effective=Object.fromEntries(LANES.map(lane=>[lane,resolveLane(dir,lane,next.lanes[lane])]))
  const status={...prepareStatus(effective),versions:Object.fromEntries(Object.entries(effective)
   .filter(([,resolved])=>resolved).map(([lane,resolved])=>[lane,resolved.entry]))}
  scanPublic(status)
  next.status=status
 }
 if(JSON.stringify(old)!==JSON.stringify(next)||!fs.existsSync(path.join(dir,'manifest.json')))atomic(path.join(dir,'manifest.json'),next)
 return next
}
function owner(file){
 try{return read(file)}
 catch(error){if(error.code==='ENOENT')return null;return {unknown:true}}
}
function alive(pid){
 try{process.kill(pid,0);return true}
 catch(error){if(error.code==='ESRCH')return false;return true}
}
function lock(dir){
 fs.mkdirSync(dir,{recursive:true})
 const file=path.join(dir,'.update.lock')
 const me={pid:process.pid,hostname:os.hostname(),token:randomUUID(),createdAt:new Date().toISOString()}
 let reclaimed=false
 function claim(filePath){
  const candidate=filePath+'.'+me.token+'.candidate'
  try{
   fs.writeFileSync(candidate,JSON.stringify(me),{flag:'wx'})
   fs.linkSync(candidate,filePath)
  }finally{
   try{fs.unlinkSync(candidate)}catch(error){if(error.code!=='ENOENT')throw error}
  }
 }
 function take(){
  try{claim(file);return}
  catch(error){if(error.code!=='EEXIST')throw error}
  const current=owner(file)
  if(current===null){claim(file);return}
  const stale=x=>x?.hostname===me.hostname&&Number.isInteger(x.pid)&&x.pid>0&&typeof x.token==='string'&&!alive(x.pid)
  if(!stale(current))throw Error('Update lock is held or cannot be safely reclaimed')
  // SQLite's OS-backed write lock is released even when a recovery process is killed.
  const {DatabaseSync}=require('node:sqlite')
  const recovery=new DatabaseSync(file+'.recovery.sqlite')
  try{
   try{recovery.exec('BEGIN IMMEDIATE')}catch(error){
    if(error.errcode===5)throw Error('Update lock recovery is already in progress')
    throw error
   }
   const latest=owner(file)
   if(latest?.token!==current.token||!stale(latest))throw Error('Update lock changed during recovery')
   fs.unlinkSync(file)
   claim(file)
   reclaimed=true
  }finally{recovery.close()}
 }
 take()
 const release=()=>{if(owner(file)?.token===me.token)fs.unlinkSync(file)}
 release.reclaimed=reclaimed
 return release
}
function lockPublication(dir){
 return lock(path.join(path.dirname(dir),'.'+path.basename(dir)+'-p28-lock'))
}
function compact(dir){
 const m=readManifest(dir)
 const active=new Set()
 for(const [lane,pointer] of Object.entries(m.lanes)){
  // Verify the whole retained inventory before deleting any derived file.
  for(const item of [pointer.current,...pointer.history]){
   readVersion(dir,lane,item)
   active.add(item.file)
  }
 }
 const versions=path.join(dir,'versions'),removed=[]
 assert(active.size&&fs.lstatSync(versions).isDirectory())
 for(const name of fs.readdirSync(versions)){
  const relative='versions/'+name,file=path.join(versions,name)
  if(!PUBLIC_VERSION.test(relative)||active.has(relative)||!fs.lstatSync(file).isFile())continue
  fs.unlinkSync(file)
  removed.push(relative)
 }
 return removed
}
module.exports={compact,atomic,discardInterruptedWrites,digest,payloadHash:payload=>digest(payloadBytes(payload)),scanPublic,publish,load,lock,lockPublication,readManifest,readVersion,LANES,STATUS_FILES,PUBLIC_VERSION}


