// Writes a brotli (.br) and a gzip (.gz) copy beside every text and wasm file of a built site, at the best setting,
// so the server can send them as they are instead of packing each answer itself (KAN-13770). Only the hosted Control:
// the copy a printer serves goes without, its archive must stay small.
//
//   node scripts/precompress.mjs <dist>
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const PACKS = /\.(?:js|mjs|css|html|json|svg|wasm|webmanifest|txt)$/
/** Below this a packed copy saves less than one network packet. */
const LEAST = 1024
/** These must always be the ones of the moment: the deploy writes them after this has run. */
const NEVER = new Set(['muon-release.txt'])

const dist = process.argv[2]
if (!dist) {
  console.error('Usage: node scripts/precompress.mjs <dist>')
  process.exit(1)
}

const sum = { files: 0, raw: 0, gz: 0, br: 0 }
const pack = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const at = path.join(dir, entry.name)
    if (entry.isDirectory()) pack(at)
    if (!entry.isFile() || !PACKS.test(entry.name) || NEVER.has(entry.name)) continue
    const raw = readFileSync(at)
    if (raw.length < LEAST) continue
    const gz = gzipSync(raw, { level: 9 })
    const br = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
    writeFileSync(`${at}.gz`, gz)
    writeFileSync(`${at}.br`, br)
    sum.files++
    sum.raw += raw.length
    sum.gz += gz.length
    sum.br += br.length
  }
}
pack(dist)
if (!sum.files) {
  console.error(`precompress: nothing to pack in ${dist}`)
  process.exit(1)
}
const mb = (n) => (n / 1e6).toFixed(1)
console.log(`precompress: ${sum.files} files, ${mb(sum.raw)} MB, gzip ${mb(sum.gz)} MB, brotli ${mb(sum.br)} MB`)
