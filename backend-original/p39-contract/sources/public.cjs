'use strict'
const {createHash}=require('node:crypto')
function ordered(x){
 if(Array.isArray(x))return x.map(ordered)
 if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>[k,ordered(x[k])]))
 return x
}
function fingerprint(n){
 return createHash('sha256').update(JSON.stringify(ordered(n))).digest('hex')
}
// Entire, unchanged published object. Do not infer from a title, a country, or a symbol.
const entries=require('./captions.json')
function describe(n){
 if(!n||typeof n!=='object'||Array.isArray(n))return null
 try{
  const value=entries[fingerprint(n)]
  return value?{summary:value.summary,conditions:value.conditions}:null
 }catch{return null}
}
module.exports={describe,fingerprint}
