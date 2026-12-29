'use strict'
function createAtlas(host,data,onSelect){
 const globe=host.querySelector('#sphere'),flat=host.querySelector('#flat'),marks=host.querySelector('#markers')
 const g=globe.getContext('2d'),f=flat.getContext('2d')
 const geography=topojson.feature(data.world,data.world.objects.countries)
 function orient(polygon){
  const shape={type:'Polygon',coordinates:polygon}
  return d3.geoArea(shape)>2*Math.PI?polygon.map(ring=>ring.slice().reverse()):polygon
 }
 for(const {geometry} of geography.features){
  if(geometry.type==='Polygon')geometry.coordinates=orient(geometry.coordinates)
  if(geometry.type==='MultiPolygon')geometry.coordinates=geometry.coordinates.map(orient)
 }
 const world={...geography,features:geography.features.filter(x=>x.geometry)}
 const byId=new Map(data.markets.map(m=>[m.mapId,m]))
 const lines=d3.geoGraticule().step([20,20])()
 const ortho=d3.geoOrthographic().clipAngle(90).precision(.65)
 const plane=d3.geoNaturalEarth1().precision(.5)
 const sphere={type:'Sphere'}
 const initial=[58,22]
 let w=1,h=1,dpr=1,lon=initial[0],lat=initial[1],anchor=initial,zoom=1,flatZoom=1,flatOffset=[0,0]
 let view='globe',selection=null,compare=null,layer='environment',exposure=new Map(),business=new Set()
 let target=null,flatTarget=null,drag=null,hover=null,raf=0
 let morph=0,transition=null,frameOffsets=[[0,0],[0,0]],lastGlobe='',lastFlat=''
 const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.dataset.reduce==='true'
 const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
 const pins=new Map(), positionsByIso=new Map()
 function selectPin(iso,e){
  if(!e.detail&&e.type==='click'){onSelect(iso);return}
  const rect=host.getBoundingClientRect()
  const near=[e.clientX-rect.left,e.clientY-rect.top]
  let closest=iso,distance=Infinity
  for(const [key,p] of positionsByIso){
   if(pins.get(key).hidden)continue
   const radius=Math.hypot(p[0]-near[0],p[1]-near[1])
   if(radius<distance){distance=radius;closest=key}
  }
  onSelect(closest)
 }
 for(const m of data.markets){
  const b=document.createElement('button')
  b.className='pin';b.dataset.iso=m.iso;b.title=m.name+' · '+m.iso;b.setAttribute('aria-label','定位'+m.name)
  const dot=document.createElement('i'), label=document.createElement('span')
  label.textContent=m.name;b.append(dot,label);marks.append(b);pins.set(m.iso,b)
  b.addEventListener('click',e=>{
   if(view!=='globe'||e.pointerType!=='touch')selectPin(m.iso,e)
  })
  b.addEventListener('pointerup',e=>{
   if(view==='globe'&&e.pointerType==='touch'&&drag?.pointerId===e.pointerId&&!drag.moved)selectPin(m.iso,e)
  })
  b.addEventListener('pointerenter',()=>{hover=m.iso;request()})
  b.addEventListener('pointerleave',()=>{hover=null;request()})
  b.addEventListener('focus',request)
  b.addEventListener('blur',request)
 }
 function value(m){
  if(!m)return null
  if(layer==='exposure')return exposure.get(m.iso)??null
  if(layer==='gpr')return m.environment.G
  if(layer==='logistics')return m.environment.L
  return m.environment.value
 }
 const activeMarkets=new Set((data.notices||[]).filter(n=>n.date>=new Date(Date.parse(data.through.wto)-89*86400000).toISOString().slice(0,10)&&n.date<=data.through.wto).flatMap(n=>n.markets||[]))
 const shade=(a,b,t)=>'rgb('+a.map((x,i)=>Math.round(x+(b[i]-x)*t)).join(',')+')'
 function ink(m,dark){
  if(!m)return dark?'#3c3e43':'#d5d6d8'
  if(layer==='regulation')return activeMarkets.has(m.iso)?(dark?'#907963':'#bba88f'):(dark?'#535255':'#c8c9cb')
  const v=value(m)
  if(!Number.isFinite(v))return dark?'#58595e':'#c3c4c7'
  const t=clamp(v/100,0,1)
  return dark?shade([86,87,88],[178,135,91],t):shade([193,194,195],[165,113,74],t)
 }
 const wrapLongitude=degrees=>((degrees%360)+540)%360-180
 const globeRadius=()=>Math.min(w,h)*.465*zoom
 function projections(){
  const r=globeRadius(),cx=w*(w>900?.482:.5),cy=h*.5
  ortho.translate([cx,cy]).scale(r).rotate([-lon,-lat,0])
  plane.fitExtent([[w*.035,h*.075],[w*.965,h*.925]],sphere)
  const [fx,fy]=plane.translate()
  plane.scale(plane.scale()*flatZoom).translate([fx+flatOffset[0],fy+flatOffset[1]])
  return {r,cx,cy}
 }
 function drawMap(ctx,projection,dark,disc){
  ctx.setTransform(dpr,0,0,dpr,0,0)
  ctx.clearRect(0,0,w,h)
  const path=d3.geoPath(projection,ctx)
  ctx.save()
  if(dark){
   const {r,cx,cy}=disc
   ctx.beginPath();ctx.arc(cx,cy,r,0,2*Math.PI);ctx.clip()
   const sea=ctx.createRadialGradient(cx-r*.35,cy-r*.42,r*.02,cx+r*.10,cy+r*.16,r*1.25)
   sea.addColorStop(0,'#292b32');sea.addColorStop(.50,'#1c1e23');sea.addColorStop(1,'#0b0c10')
   ctx.fillStyle=sea;ctx.fillRect(cx-r,cy-r,r*2,r*2)
  }
  ctx.beginPath();path(lines)
  ctx.strokeStyle=dark?'#bbbcc215':'#a0a0a228';ctx.lineWidth=.65;ctx.stroke()
  ctx.lineJoin='round'
  for(const feature of world.features){
   const m=byId.get(feature.id)
   ctx.beginPath();path(feature)
   ctx.fillStyle=ink(m,dark);ctx.fill()
   ctx.lineWidth=dark?(m ? .8 : .7):.65;ctx.strokeStyle=dark?(m?'#e0d7c558':'#9ba0a650'):'#f4f3f0';ctx.stroke()
  }
  if(dark){
   const {r,cx,cy}=disc
   const light=ctx.createRadialGradient(cx-r*.40,cy-r*.42,0,cx-r*.16,cy-r*.10,r*1.29)
   light.addColorStop(0,'#ede1d038');light.addColorStop(.47,'#e6ddce0c')
   light.addColorStop(.76,'#0c101b2b');light.addColorStop(1,'#070810ad')
   ctx.fillStyle=light;ctx.fillRect(cx-r,cy-r,r*2,r*2)
  }
  for(const feature of world.features){
   const iso=byId.get(feature.id)?.iso
   if(!iso||![selection,compare,hover].includes(iso))continue
   ctx.beginPath();path(feature)
   ctx.strokeStyle=iso===compare?(dark?'#9cb8cb':'#52798e'):(dark?'#f0d5af':'#8d5531')
   ctx.lineWidth=iso===hover?1.25:1.7;ctx.stroke()
  }
  ctx.restore()
  if(dark){
   ctx.beginPath();ctx.arc(disc.cx,disc.cy,disc.r-.4,0,2*Math.PI)
   ctx.strokeStyle='#b7b9c358';ctx.lineWidth=.85;ctx.stroke()
  }
 }
 function request(){if(!raf)raf=requestAnimationFrame(draw)}
 const ease=p=>1-(1-p)**3
 const smooth=p=>p*p*(3-2*p)
 const mix=(a,b,t)=>a+(b-a)*t
 const depthOf=m=>DadaModel.project(...m.coordinate,lon,lat).z
 // Match the initial camera drift in P3.1 V2, independent of display refresh rate.
 let drifting=true,previousTick=null
 function pauseSpin(){drifting=false}
 function draw(t){
  if(!host.isConnected)return
  raf=0
  let animate=false
  if(drifting&&!reduced()&&view==='globe'&&!drag&&!transition&&!target){
   if(previousTick!==null)lon=wrapLongitude(lon+(t-previousTick)*.045/32)
   previousTick=t
   animate=true
  }else previousTick=null
  if(target){
   target.start??=t
   const p=reduced()?1:clamp((t-target.start)/target.duration,0,1),e=ease(p)
   lon=mix(target.from[0],anchor[0],e)
   lat=mix(target.from[1],anchor[1],e)
   zoom=mix(target.from[2],target.zoom,e)
   if(p===1)target=null;else animate=true
  }
  if(flatTarget){
   flatTarget.start??=t
   const p=reduced()?1:clamp((t-flatTarget.start)/flatTarget.duration,0,1),e=ease(p)
   flatOffset=flatTarget.from.map((v,i)=>mix(v,flatTarget.to[i],e))
   flatZoom=mix(flatTarget.fromZoom,flatTarget.zoom,e)
   if(p===1)flatTarget=null;else animate=true
  }
  if(transition){
   transition.start??=t
   const p=reduced()?1:clamp((t-transition.start)/680,0,1)
   morph=mix(transition.from,transition.to,smooth(p))
   if(p===1){transition=null;host.classList.remove('switching')}else animate=true
  }
  const disc=projections()
  const focused=data.markets.find(m=>m.iso===selection)
  const p3=focused&&depthOf(focused)>.10?ortho(focused.coordinate):null
  const p2=p3?plane(focused.coordinate):null
  const delta=p3&&p2?p2.map((v,i)=>v-p3[i]):[0,0]
  frameOffsets=[delta.map(v=>v*morph),delta.map(v=>v*(morph-1))]
  const shared=[layer,selection,compare,hover,w,h,dpr].join(':')
  const globeKey=[shared,lon,lat,zoom].join(':'),flatKey=[shared,flatZoom,...flatOffset].join(':')
  if(morph<1&&lastGlobe!==globeKey){drawMap(g,ortho,true,disc);lastGlobe=globeKey}
  if(morph>0&&lastFlat!==flatKey){drawMap(f,plane,false,disc);lastFlat=flatKey}
  for(const [i,canvas] of [globe,flat].entries()){
   canvas.style.opacity=String(i?morph:1-morph)
   canvas.style.transform='translate('+frameOffsets[i][0]+'px,'+frameOffsets[i][1]+'px)'
  }
  const occupied=[]
  const order=data.markets.slice().sort((a,b)=>priority(b.iso)-priority(a.iso))
  function priority(iso){return document.activeElement===pins.get(iso)?6:iso===selection?5:iso===compare?4:iso===hover?3:business.has(iso)?2:0}
  for(const m of order){
   const b=pins.get(m.iso),depth=depthOf(m),destination=plane(m.coordinate)
   const origin=depth>0?ortho(m.coordinate):destination
   const p=origin.map((v,i)=>mix(v,destination[i],morph))
   positionsByIso.set(m.iso,p)
   const limb=smooth(clamp(depth/.30,0,1))
   const show=depth>0?Math.max(limb,morph):smooth(clamp((morph-.38)/.62,0,1))
   b.hidden=show<.015||p[0]<10||p[0]>w-10||p[1]<10||p[1]>h-10
   b.style.opacity=String(show)
   const desired=priority(m.iso)>0||['USA','BRA','GBR','DEU','FRA','ZAF','IND','JPN','AUS','SAU','KOR','VNM','MEX','IDN'].includes(m.iso)
   const label=desired&&!b.hidden&&placeLabel(b,m.name,p,occupied,priority(m.iso)>=3)
   b.classList.toggle('named',label);b.classList.toggle('active',m.iso===selection)
   b.classList.toggle('compared',m.iso===compare);b.classList.toggle('in-business',business.has(m.iso))
   b.classList.toggle('hot',[m.environment.L,m.environment.G].some(v=>Number.isFinite(v)&&v>data.maxAlert.threshold))
   b.style.transform='translate('+p[0]+'px,'+p[1]+'px) translate(-50%,-50%)'
  }
  if(animate)request()
 }
 function placeLabel(pin,name,[x,y],occupied,priority){
  const width=Array.from(name).length*12+6,height=18
  const slots=[[8,-10],[-width-8,-10],[8,2],[-width-8,2],[-width/2,-height-8]]
  const preferred=pin.dataset.slot===undefined?0:Number(pin.dataset.slot)
  const order=[preferred,...slots.map((_,i)=>i).filter(i=>i!==preferred)]
  const fits=i=>{
   const [dx,dy]=slots[i],px=x+dx,py=y+dy
   return px>4&&px+width<w-4&&py>4&&py+height<h-4
  }
  const collision=i=>{
   const [dx,dy]=slots[i],px=x+dx,py=y+dy
   return occupied.some(([a,b,c,d])=>px<a+c+3&&a<px+width+3&&py<b+d+2&&b<py+height+2)
  }
  const index=order.find(i=>fits(i)&&!collision(i))??(priority?order.find(fits):undefined)
  if(index===undefined)return false
  const [dx,dy]=slots[index]
  pin.dataset.slot=index
  pin.style.setProperty('--label-x',dx+'px')
  pin.style.setProperty('--label-y',dy+'px')
  occupied.push([x+dx,y+dy,width,height])
  return true
 }
 function stop(){target=null;flatTarget=null}
 function fly(next,nextZoom=1,duration=760){
  anchor=next
  target={from:[lon,lat,zoom],zoom:nextZoom,duration}
 }
 function pan(next,nextZoom=flatZoom,duration=620){
  flatTarget={from:flatOffset.slice(),to:next,fromZoom:flatZoom,zoom:nextZoom,duration}
 }
 function focus(iso){
  pauseSpin()
  const m=data.markets.find(r=>r.iso===iso)
  if(!m)return
  stop()
  const next=lon+wrapLongitude(m.coordinate[0]-lon)
  fly([next,clamp(m.coordinate[1],-70,70)])
  if(view==='flat'&&flatZoom>1){
   const p=plane(m.coordinate)
   pan([flatOffset[0]+w/2-p[0],flatOffset[1]+h/2-p[1]])
  }
  request()
 }
 function hit(e){
  const rect=host.getBoundingClientRect(),onSphere=morph<.5,offset=frameOffsets[onSphere?0:1]
  const p=[e.clientX-rect.left-offset[0],e.clientY-rect.top-offset[1]]
  if(onSphere){const {cx,cy,r}=projections();if(Math.hypot(p[0]-cx,p[1]-cy)>r)return null}
  const point=(onSphere?ortho:plane).invert(p)
  if(!point||!point.every(Number.isFinite))return null
  return byId.get(world.features.find(x=>byId.has(x.id)&&d3.geoContains(x,point))?.id)?.iso||null
 }
 function scaleMap(factor,immediate=false){
  pauseSpin()
  if(view==='globe'){
   const next=clamp((target?.zoom??zoom)*factor,.76,2.1)
   if(immediate){target=null;zoom=next}
   else fly([lon,lat],next,260)
  }else{
   const next=clamp((flatTarget?.zoom??flatZoom)*factor,1,2.75)
   pan(next===1?[0,0]:flatOffset,next,200)
  }
  request()
 }
 host.addEventListener('wheel',e=>{
  if(!e.deltaY)return
  e.preventDefault()
  scaleMap(e.deltaY<0?1.09:.92,true)
 },{passive:false})
 const fingers=new Map()
 const distance=()=>{
  const [a,b]=fingers.values()
  return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)
 }
 let span=0
 host.addEventListener('pointerdown',e=>{
  if(view!=='globe'||e.pointerType!=='touch')return
  fingers.set(e.pointerId,e)
  if(fingers.size===2){
   drag=null
   host.classList.remove('dragging')
   span=distance()
   host.setPointerCapture(e.pointerId)
  }
 })
 host.addEventListener('pointermove',e=>{
  if(!fingers.has(e.pointerId))return
  fingers.set(e.pointerId,e)
  if(fingers.size===2){
   const next=distance()
   if(span&&next)scaleMap(next/span,true)
   span=next
  }
 })
 for(const event of ['pointerup','pointercancel','lostpointercapture']){
  host.addEventListener(event,e=>fingers.delete(e.pointerId))
 }
 host.addEventListener('dragstart',e=>e.preventDefault())
 host.addEventListener('pointerdown',e=>{
  if(e.button!==0||drag||fingers.size>1)return
  pauseSpin()
  const fromPin=Boolean(e.target.closest('button'))
  if(fromPin&&view!=='globe')return
  stop();drag={pointerId:e.pointerId,fromPin,x:e.clientX,y:e.clientY,lon,lat,offset:flatOffset.slice(),radius:globeRadius(),moved:false}
  if(!fromPin)host.setPointerCapture(e.pointerId)
 })
 host.addEventListener('pointermove',e=>{
  if(!drag){
   if(e.pointerType==='touch'||e.target.closest('button'))return
   const next=hit(e);if(next!==hover){hover=next;request()}return
  }
  if(drag.pointerId!==e.pointerId)return
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y
  drag.moved ||= Math.abs(dx)+Math.abs(dy)>4
  if(!drag.moved)return
  if(drag.fromPin&&!host.hasPointerCapture(e.pointerId))host.setPointerCapture(e.pointerId)
  if(view==='globe'){
   // A swipe across the globe's diameter turns it 180° at any zoom.
   lon=wrapLongitude(drag.lon-dx*90/drag.radius)
   lat=clamp(drag.lat+dy*.16,Math.max(-78,anchor[1]-15),Math.min(78,anchor[1]+15))
  }else if(flatZoom>1){
   flatOffset=[clamp(drag.offset[0]+dx,-w*flatZoom/2,w*flatZoom/2),clamp(drag.offset[1]+dy,-h*flatZoom/2,h*flatZoom/2)]
  }
  host.classList.add('dragging');request()
 })
 host.addEventListener('pointerup',e=>{
  if(drag?.pointerId!==e.pointerId)return
  const click=!drag.moved&&!drag.fromPin;drag=null;host.classList.remove('dragging')
  if(click){const iso=hit(e);if(iso)onSelect(iso)}
 })
 host.addEventListener('pointercancel',e=>{if(drag?.pointerId===e.pointerId){drag=null;host.classList.remove('dragging')}})
 host.addEventListener('pointerleave',()=>{hover=null;request()})
 const observer=new ResizeObserver(()=>{
  if(!host.isConnected){observer.disconnect();return}
  const rect=host.getBoundingClientRect();w=rect.width;h=rect.height;dpr=Math.min(window.devicePixelRatio||1,1.75)
  lastGlobe='';lastFlat=''
  for(const canvas of [globe,flat]){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
  request()
 })
 observer.observe(host)
 return {
  set({mode,iso,other,dimension,move=false,positions,values}){
   const changed=mode!==view
   selection=iso;compare=other;layer=dimension
   if(positions)business=positions
   if(values)exposure=values
   lastGlobe='';lastFlat=''
   if(changed){
    pauseSpin();view=mode;host.classList.add('switching')
    transition={from:morph,to:view==='flat'?1:0}
   }
   host.dataset.view=view
   const selected=data.markets.find(m=>m.iso===selection)
   if(move||changed&&view==='globe'&&selected&&depthOf(selected)<.12)focus(iso)
   request()
  },
  zoom(step){
   if(view==='globe')scaleMap(1.18**step)
   else{
    const next=clamp((flatTarget?.zoom??flatZoom)+step*.35,1,2.75)
    pan(next===1?[0,0]:flatOffset,next,260)
    request()
   }
  },
  focus,
  reset(){pauseSpin();stop();fly([lon+wrapLongitude(initial[0]-lon),initial[1]]);pan([0,0],1);request()}
 }
}

