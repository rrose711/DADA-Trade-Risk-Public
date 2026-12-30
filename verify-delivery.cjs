'use strict'
// Read-only checks for the December course release. No external services or writes.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const read = file => fs.readFileSync(path.join(__dirname, file))
const digest = file => createHash('sha256').update(read(file)).digest('hex')
const json = file => JSON.parse(read(file))
const hex = /^[0-9a-f]{64}$/
const receipts = 'data/update-receipts.json'
const {daily, weekly} = json(receipts)
const context = json('data/public-context.json')
const snapshot = json('data/public-snapshot.json')

assert.equal(digest('index.html'), 'a9f2c271035f7d6ba4331b76ea100914100ea3bbef402b594abce994c5e30544', 'Unexpected public page bytes')
assert.equal(digest('data/public-snapshot.json'), context.sha256)
assert.equal(snapshot.sourceMetadata.batchId, context.batchId)
assert.equal(context.previous.sha256, context.previousHash)
assert.equal(context.previous.through.wto, '2026-12-25')
assert.equal(daily.length, 10)
assert.equal(weekly.length, 4)
for (const row of [...daily, ...weekly]) assert.match(row.recordSha256, hex)
assert.equal(new Set([...daily,...weekly].map(r=>r.recordSha256)).size, 14)
daily.forEach((row, i) => {
  const day = 20 + i
  assert.equal(row.start.slice(0, 10), '2026-12-' + day)
  assert.equal(row.trigger, 'scheduled')
  assert.equal(row.failed, [21,25].includes(day) ? 1 : 0)
  if (row.failed) {
    assert.equal(row.added, null)
    assert.equal(row.revised, null)
  } else {
    assert.equal(row.wto, 'ok')
    assert.equal(row.through, '2026-12-' + (day - 1))
    assert.equal(row.added, day===23 ? 21 : 0)
    assert.equal(row.revised, day===23 ? 2 : day===24 ? 1 : 0)
  }
})
assert.deepEqual(weekly.map(x=>x.state), ['retained','published','duplicate','duplicate'])
for (const row of [weekly[0], weekly[3]]) {
  assert.match(row.before, hex)
  assert.equal(row.after, row.before)
}
assert(weekly[0].start < daily[8].start && daily[8].start < weekly[1].start)
assert(weekly[1].start < daily[9].start && daily[9].start < weekly[2].start)
assert.equal(daily[8].through, snapshot.through.wto)
for (const row of weekly.slice(1)) {
  assert.equal(row.contract, row.state)
  assert.equal(row.batchId, context.batchId)
  assert.equal(row.originalSnapshotHash, context.originalSnapshotHash)
  assert.equal(row.previousHash, context.previousHash)
  assert.deepEqual(row.through, snapshot.through)
}
assert.equal(weekly[3].manualCheck, true)
assert.equal(weekly[3].app, 'unchanged')
assert.equal(digest(receipts), '47458e4ed4cf45c316b94b88986b55e9678c1216e8a9b6e0a2c6efc12ea57334', 'Receipt file changed')
console.log('Public page and snapshot match. 10 collections, 4 publication checks, 2 failures documented.')

const docs = ['README.md','REVIEW.md','UPDATE_EVIDENCE.md','PROMPT_LOG.md','MODEL.md','BACKEND_REVIEW.md','AI_USAGE.md']
let links = 0
for (const file of docs) {
  const markdown = read(file).toString('utf8')
  assert(markdown.trim(), file)
  for (const [,target] of markdown.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^https?:|^#/.test(target)) continue
    const relative = target.split('#')[0]
    assert(!path.isAbsolute(relative) && !relative.split(/[\\/]/).includes('..'), target)
    assert(fs.existsSync(path.join(__dirname,relative)), file+' missing '+relative)
    links++
  }
}
console.log(docs.length+' documents, '+links+' local links checked. No live collection or deployment performed.')
