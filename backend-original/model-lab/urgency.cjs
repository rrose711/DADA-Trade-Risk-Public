'use strict'
// Pass a reviewed event as known on asOf. Never pass a proposed date as confirmed.
function day(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return null
  const t=Date.parse(s+'T00:00:00Z')
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s?t/86400000:null
}
function urgency(e,asOf,{recentDays=90}={}){
  const now=day(asOf)
  if(now===null||!Number.isInteger(recentDays)||recentDays<1)throw Error('Invalid date or window')
  const result=(status,U=null,access=false)=>({status,U,access,banAlert:access&&e.ban===true})
  if(e.status==='expired'||e.status==='withdrawn'||e.applicable===false)return result('excluded')
  if(e.direction==='easing')return result('favorable')
  if(e.direction!=='tightening'||e.applicable!==true)return result('review')
  if(e.status==='draft')return result('draft',10)
  if(!['active','adopted'].includes(e.status))return result('review')
  const date=day(e.confirmedEffectiveDate)
  if(date===null)return e.status==='active'?result('active-date-unknown',null,true):result('review')
  const d=date-now
  if(e.status==='active'&&d>0)return result('review')
  if(d<=0){
    if(e.status!=='active')return result('verify-active')
    return -d<recentDays?result('recent',100,true):result('standing',null,true)
  }
  return result('upcoming',d<=30?90:d<=90?75:d<=180?55:d<=365?35:20)
}
module.exports={urgency}
