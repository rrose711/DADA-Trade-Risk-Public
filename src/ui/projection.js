'use strict'
const DadaModel=(()=>{
  const rad=Math.PI/180
  function project(lon,lat,centerLon,centerLat){
    const d=(lon-centerLon)*rad,p=lat*rad,c=centerLat*rad
    return {x:Math.cos(p)*Math.sin(d),y:Math.sin(p)*Math.cos(c)-Math.cos(p)*Math.cos(d)*Math.sin(c),
      z:Math.sin(p)*Math.sin(c)+Math.cos(p)*Math.cos(d)*Math.cos(c)}
  }
  function unproject(x,y,lon,lat){
    const z=Math.sqrt(Math.max(0,1-x*x-y*y)),c=lat*rad
    return [lon+Math.atan2(x,z*Math.cos(c)-y*Math.sin(c))/rad,Math.asin(Math.max(-1,Math.min(1,y*Math.cos(c)+z*Math.sin(c))))/rad]
  }
  return {project,unproject}
})()