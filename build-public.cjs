'use strict'
const fs = require('node:fs')
const path = require('node:path')
const root = __dirname
const read = p => fs.readFileSync(path.join(root,p),'utf8')
const json = value => JSON.stringify(value).replace(/[<>\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
const vendor = ['d3','topojson-client'].map(n=>'/*'+read('vendor/'+n+'-LICENSE.txt')+'*/\n'+read('vendor/'+n+'.min.js'))
const assets = 'const REPORT_CSS='+json(read('src/report/report.css'))+';\nconst PUBLIC_CAPTIONS='+json(JSON.parse(read('data/public-captions.json')))+';'
const modules = ['core/engine.js','ui/projection.js','ui/atlas.js','report/viewmodel.js','report/charts.js','report/document.js','ui/board.js'].map(p=>read('src/'+p))
const runtime = [...vendor,assets,...modules].join('\n;\n')
let html = read('src/template.html')
for (const p of ['src/ui/style.css','data/public-snapshot.json','data/public-context.json']) html=html.replace('{{'+p+'}}',()=>read(p))
html=html.replace('{{runtime}}',()=>runtime)
if (/<\/script/i.test(runtime)) throw new Error('Unexpected closing script')
fs.writeFileSync(path.join(root,'index.html'),html)
