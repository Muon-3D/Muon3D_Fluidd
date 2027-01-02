// Checks what a browser downloads before it can show two pages. Run after `vite build`.
//
//   node tools/check-setup-budget.cjs [dist]
//
// 1. /setup, the first-run setup page (specs/m1-first-run-setup/05-phone-setup-page.md §2 in Muon-3D/OrcaSlicer): the
//    entry and the app, plus the setup chunk and everything that chunk imports statically.
// 2. The list of printers on the hosted Control (KAN-13770): the entry, the app, and the files the page itself names for
//    the address `/`.
//
// Fails when a total is over its budget, or when a page pulls in code it must never wait for: Monaco, the 3D printer
// model, charts, the G-code viewer or the camera player. The budgets sit just above today's sizes on purpose: what the
// first page needs should only grow when somebody decides that it does. Load a new part when it is used instead
// (src/components/layout/late.ts, or a route of its own); if the page really needs it, raise the number in the same change.
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

// 672 with KAN-13103 (it was 670): /setup asks who is at its address before a Wi-Fi password goes and before the page moves
// on, and says what to do at a wrong address. Measured 667.8 KB on a Mac, which is about 670.8 KB on GitHub's machines.
// 674 with KAN-15082: the header knows from the first frame whether a printer's page only connects, and the page is watched
// for anything that asks. Measured 670.1 KB on a Mac, 673 KB on GitHub's machines.
const SETUP_BUDGET_KB = 674
const PRINTERS_BUDGET_KB = 740
const FORBIDDEN = [/monaco/i, /look-viewer/i, /echarts/i, /GcodePreview/i, /Hlsstream/i, /muon_link_web/i]

const dist = path.resolve(process.argv[2] || 'dist')
const assets = path.join(dist, 'assets')
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')

// Vite writes absolute asset paths (base '/'); older builds wrote ./assets/.
const entry = [...html.matchAll(/(?:src|href)="(?:\.)?\/(assets\/[^"]+\.(?:js|css))"/g)].map(m => m[1])
const setupChunk = fs.readdirSync(assets).find(f => /^Setup-[\w-]+\.js$/.test(f))
if (!setupChunk) {
  console.error('No Setup-*.js chunk in dist/assets: is /setup still a lazy route?')
  process.exit(1)
}

// Static imports only; a dynamic import() loads later, on demand.
const staticImports = (file) => {
  const code = fs.readFileSync(path.join(dist, file), 'utf8')
  return [...code.matchAll(/(?:\bimport|\bexport)\s*(?:[\w$*{}\s,]*?\bfrom\s*)?["']\.\/([^"']+\.js)["']/g)]
    .map(m => `assets/${m[1]}`)
}

const files = new Set(entry)
const queue = [`assets/${setupChunk}`]
const setupCss = setupChunk.replace(/\.js$/, '.css')
if (fs.existsSync(path.join(assets, setupCss))) files.add(`assets/${setupCss}`)
while (queue.length) {
  const file = queue.shift()
  if (files.has(file)) continue
  files.add(file)
  queue.push(...staticImports(file))
}

let failed = false
function check (page, needed, budgetKb) {
  let total = 0
  const rows = [...needed].map(file => {
    const gz = zlib.gzipSync(fs.readFileSync(path.join(dist, file)), { level: 9 }).length
    total += gz
    return { file, kb: gz / 1024 }
  })
  rows.sort((a, b) => b.kb - a.kb).filter(r => r.kb >= 1).forEach(r => console.log(`${r.kb.toFixed(0).padStart(6)} KB  ${r.file}`))
  console.log(`${(total / 1024).toFixed(0).padStart(6)} KB  total gzipped for ${page} in ${rows.length} files (budget ${budgetKb} KB)\n`)
  const forbidden = [...needed].filter(f => FORBIDDEN.some(re => re.test(f)))
  if (forbidden.length) {
    console.error(`${page} must not load: ${forbidden.join(', ')}`)
    failed = true
  }
  if (total > budgetKb * 1024) {
    console.error(`${page} is over its ${budgetKb} KB budget`)
    failed = true
  }
}

check('/setup', files, SETUP_BUDGET_KB)

// What the page's own script fetches for `/` on the hosted Control (vite.config.startup.ts).
const pages = JSON.parse(/^\s*var PAGES = (\[.*\])$/m.exec(html)?.[1] ?? '[]')
const printers = pages.find(p => new RegExp(p.path).test('/') && new RegExp(p.host).test('control.muon3d.com'))
if (!printers) {
  console.error('The page names no files for / on the hosted Control: is FIRST_PAGES in vite.config.startup.ts gone?')
  process.exit(1)
}
check('the list of printers', new Set([...entry, ...printers.files.map(f => f.replace(/^\//, ''))]), PRINTERS_BUDGET_KB)

if (failed) process.exit(1)
