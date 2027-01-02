// Checks what a browser downloads before it can show two pages. Run after `vite build`.
//
//   node tools/check-setup-budget.cjs [dist]
//
// 1. /setup, the first-run setup page (specs/m1-first-run-setup/05-phone-setup-page.md §2 in Muon-3D/OrcaSlicer): the
//    entry and the app, plus the scripts and styles awaited by the setup route.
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

// Same hosted build and awaited-file count on this Mac (/setup, printer list):
// live f29e832f measured 670.840 and 734.795 KB, this branch 676.669 and 733.437 KB.
// The old 672 KB limit left out separately hashed styles. GitHub's machines run
// about 3 KB larger, so add 4 KB to this branch's /setup size and round up.
// With KAN-15082 (the header knows from the first frame whether a printer's page
// only connects): 678.4 and 735.0 KB on this Mac.
const SETUP_BUDGET_KB = 683
const PRINTERS_BUDGET_KB = 740
const FORBIDDEN = [/monaco/i, /look-viewer/i, /echarts/i, /GcodePreview/i, /Hlsstream/i, /muon_link_web/i]

const dist = path.resolve(process.argv[2] || 'dist')
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')

// Vite writes absolute asset paths (base '/'); older builds wrote ./assets/.
const entry = [...html.matchAll(/(?:src|href)="(?:\.)?\/(assets\/[^"]+\.(?:js|css))"/g)].map(m => m[1])

// All steps are static dependencies of the route. Vite lists the files awaited
// by its import(), including shared CSS with a different hash from the JS.
// Use that list, and fail closed if the build stops providing it.
const main = entry.find(file => /^assets\/main-[\w-]+\.js$/.test(file))
const code = fs.readFileSync(path.join(dist, main), 'utf8')
const table = /\.f=(\["assets\/[^\]]+\])/.exec(code)
const setup = /import\("\.\/(Setup-[\w-]+\.js)"\),__vite__mapDeps\((\[[\d,]+\])\)/.exec(code)
if (!table || !setup) throw new Error('Cannot read the /setup import and its Vite dependencies')
const dependencies = JSON.parse(table[1])
const route = JSON.parse(setup[2]).map(index => dependencies[index])
if (!route.includes(`assets/${setup[1]}`) || !route.some(file => file.endsWith('.css'))) {
  throw new Error('Missing /setup script or styles in the Vite dependency list')
}
const files = new Set([...entry, ...route])

let failed = false
function check (page, needed, budgetKb) {
  let total = 0
  const rows = [...needed].map(file => {
    const gz = zlib.gzipSync(fs.readFileSync(path.join(dist, file)), { level: 9 }).length
    total += gz
    return { file, kb: gz / 1024 }
  })
  rows.sort((a, b) => b.kb - a.kb).forEach(r => console.log(`${r.kb.toFixed(3).padStart(8)} KB  ${r.file}`))
  console.log(`${(total / 1024).toFixed(3).padStart(8)} KB  total gzipped for ${page} in ${rows.length} files (budget ${budgetKb} KB)\n`)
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
