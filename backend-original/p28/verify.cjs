'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {scanPublic,readManifest,readVersion,digest,LANES,STATUS_FILES,PUBLIC_VERSION}=require('./store.cjs')
function verify(dir=path.join(__dirname,'output'),{fallback=false}={}){
 const names=fs.readdirSync(dir)
 assert(names.includes('manifest.json'),'Missing public manifest')
 const manifest=readManifest(dir)
 const referenced=new Set(), unavailable=[]
 for(const lane of LANES){
  const state=manifest.lanes[lane]
  assert(state,'Missing '+lane+' publication')
  for(const entry of [state.current,...state.history]){
   referenced.add(entry.file)
   try{readVersion(dir,lane,entry)}
   catch(error){if(!fallback)throw error;unavailable.push(entry.file)}
  }
  assert([state.current,...state.history].some(x=>!unavailable.includes(x.file)), 'No valid '+lane+' publication')
  const effective=manifest.status?.versions?.[lane]
  if(effective)assert([state.current,...state.history].some(x=>x.sha256===effective.sha256&&x.file===effective.file),
   'Committed status references an unknown '+lane+' version')
 }
 const status=manifest.status?.views?.['update-status'],summary=manifest.status?.views?.['update-summary']
 if(status&&status.state!=='failed'){
  assert.equal(status.runId,manifest.status.dataRunId,'Committed status did not match the data run')
  assert.equal(summary.runId,manifest.status.dataRunId,'Committed summary did not match the data run')
 }
 for(const name of names){
  const file=path.join(dir,name),kind=fs.lstatSync(file)
  if(name==='versions'){
   assert(kind.isDirectory(),'Version path must be a regular directory')
   for(const p of fs.readdirSync(file)){
    assert(PUBLIC_VERSION.test('versions/'+p)&&fs.lstatSync(path.join(file,p)).isFile(),'Unexpected public version file')
    if(unavailable.includes('versions/'+p))continue
    const bytes=fs.readFileSync(path.join(file,p))
    assert.equal(digest(bytes),p.slice(p.lastIndexOf('-')+1,-5),'Unexpected public content hash')
    scanPublic(JSON.parse(bytes))
   }
  }else{
   assert(STATUS_FILES.includes(name)&&kind.isFile(),'Unexpected public file '+name)
   scanPublic(JSON.parse(fs.readFileSync(file,'utf8')))
  }
 }
 return {lanes:Object.keys(manifest.lanes),referencedVersions:referenced.size,unavailable}
}
if(require.main===module)try{console.log(JSON.stringify(verify(process.argv[2])))}catch(error){console.error(error.message);process.exitCode=1}
module.exports={verify}

