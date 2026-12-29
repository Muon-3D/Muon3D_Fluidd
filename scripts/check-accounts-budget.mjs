import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { brotliCompressSync } from 'node:zlib'
import { addPageAssets } from './accounts-page-assets.mjs'

const dist = new URL('../dist-accounts/', import.meta.url)
const ceilings = { initialJs: 120 * 1024, initialCss: 30 * 1024, lazyChunk: 40 * 1024 }

function readJson (file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

function normalizeJsForBudget (manifest, release) {
  // Match emitted filenames in import specifiers and Vite preload URLs. Strip
  // the default eight-character Vite hash while retaining the name and extension.
  const replacements = new Map([[JSON.stringify(release), '"accounts-budget"']])
  for (const chunk of Object.values(manifest)) {
    for (const file of [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? [])]) {
      const filename = posix.basename(file)
      const normalized = filename.replace(/-[\w-]{8}(?=\.[^.]+$)/, '')
      if (filename !== normalized) replacements.set(filename, normalized)
    }
  }

  const pattern = new RegExp([...replacements.keys()]
    .map(value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|'), 'g')
  return source => source.replace(pattern, value => replacements.get(value))
}

function check ([option, budgetPath, ...extra]) {
  if (option !== undefined && (option !== '--budgets' || !budgetPath || extra.length > 0)) {
    throw new Error('Usage: node scripts/check-accounts-budget.mjs [--budgets <path>]')
  }

  // The initialJs limit allows 50 B above the 36,370 B normalized KAN-10395 baseline.
  const budgets = readJson(budgetPath ?? new URL('../budgets.accounts.json', import.meta.url))
  for (const key of Object.keys(ceilings)) {
    if (!Number.isSafeInteger(budgets[key]) || budgets[key] < 0) {
      throw new Error(`${key} must be a non-negative byte count`)
    }
  }

  const manifest = readJson(new URL('.vite/manifest.json', dist))
  const { release, chunkModules } = readJson(new URL('.vite/accounts-budget.json', dist))
  if (typeof release !== 'string' || !release) throw new Error('Missing Accounts build release')
  const entryKey = 'accounts.html'
  if (!manifest[entryKey]?.isEntry) throw new Error(`Missing entry ${entryKey} in the Vite manifest`)

  const isJs = file => /\.[cm]?js$/.test(file)
  const allJs = new Set(Object.values(manifest).map(chunk => chunk.file).filter(isJs))
  for (const file of allJs) {
    if (!Array.isArray(chunkModules[file])) throw new Error(`Missing Rollup module IDs for ${file}`)
  }

  const sceneOnly = file => {
    const sourceIds = (chunkModules[file] ?? []).filter(id => !id.startsWith('\0'))
    return sourceIds.length > 0 && sourceIds.every(id => /(^|\/)vendor\/muon3d-scenes\//.test(id))
  }

  const initialJs = new Set()
  const initialCss = new Set()
  const visited = new Set()
  function visitStaticImports (key) {
    if (visited.has(key)) return
    visited.add(key)
    const chunk = manifest[key]
    if (!chunk) throw new Error(`Missing static import ${key} in the Vite manifest`)

    if (!sceneOnly(chunk.file)) {
      if (isJs(chunk.file)) initialJs.add(chunk.file)
      if (chunk.file.endsWith('.css')) initialCss.add(chunk.file)
      for (const css of chunk.css ?? []) initialCss.add(css)
    }
    for (const imported of chunk.imports ?? []) visitStaticImports(imported)
  }
  visitStaticImports(entryKey)
  addPageAssets(readFileSync(new URL('index.html', dist), 'utf8'), initialJs, initialCss)

  const normalizeJs = normalizeJsForBudget(manifest, release)
  const brotliBytes = file => brotliCompressSync(readFileSync(new URL(file, dist))).length
  const normalizedJsBytes = file => brotliCompressSync(normalizeJs(readFileSync(new URL(file, dist), 'utf8'))).length
  const totalBytes = (files, measure) => [...files].reduce((bytes, file) => bytes + measure(file), 0)
  const lazyChunks = [...allJs]
    .filter(file => !initialJs.has(file) && !sceneOnly(file))
    .map(file => ({ file, bytes: brotliBytes(file) }))
  const measured = {
    initialJs: totalBytes(initialJs, normalizedJsBytes),
    initialCss: totalBytes(initialCss, brotliBytes),
    lazyChunk: Math.max(0, ...lazyChunks.map(chunk => chunk.bytes))
  }
  console.log(JSON.stringify({ measured, lazyChunks }, null, 2))

  let failed = false
  for (const [file, ids] of Object.entries(chunkModules)) {
    if (ids.some(id => /vuetify|moonraker|(^|\/)src\/store\//i.test(id))) {
      console.error(`Forbidden Vuetify, Moonraker or Control store module in ${file}`)
      failed = true
    }
  }

  function enforce (key, bytes, file = key) {
    const limit = Math.min(budgets[key], ceilings[key])
    if (bytes > limit) {
      console.error(`Over budget: ${file} is ${bytes} B brotli (limit ${limit} B)`)
      failed = true
    }
  }
  enforce('initialJs', measured.initialJs)
  enforce('initialCss', measured.initialCss)
  for (const { file, bytes } of lazyChunks) enforce('lazyChunk', bytes, file)

  return failed ? 1 : 0
}

try {
  process.exitCode = check(process.argv.slice(2))
} catch (error) {
  console.error(`Accounts budget check: ${error.message}`)
  process.exitCode = 2
}
