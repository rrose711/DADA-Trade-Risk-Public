'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const bundle = require('../../p351-contract/bundle.cjs')

function previousSummary(hash, readFile,rootDir) {
  if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) return null
  try {
    const bytes = readFile(path.join(rootDir, 'bundles', hash, 'data.json'))
    if (createHash('sha256').update(bytes).digest('hex') !== hash) return null
    const previous = JSON.parse(bytes.toString('utf8'))
    bundle.screen(previous)
    const markets = previous.markets.map(({iso,environment}) => ({
      iso, L:environment.L, G:environment.G, E:environment.value
    }))
    return {sha256:hash, batchId:previous.sourceMetadata.batchId, through:previous.through, markets}
  } catch {
    return null
  }
}

// adapt accepts the same verified pair as current(), including for offline replay.
function adapt({manifest,data}, {rootDir=bundle.rootDir,obligations, readFile=fs.readFileSync}={}) {
  const {batchId,sha256,previousHash} = manifest
  if (batchId !== data.sourceMetadata.batchId) throw Error('Batch mismatch')
  const previous = previousHash === sha256 ? null : previousSummary(previousHash,readFile,rootDir)
  const version = data.sourceMetadata.rawRegulatoryVersion
  const matched = version && obligations?.rawRegulatoryVersion === version
  return {...data, batchId,sha256,previousHash,previous, obligations:matched ? obligations : null}
}

function current(options) {
  return adapt(bundle.current(),options)
}
module.exports = {current,adapt}