#!/usr/bin/env node
// CI lane classifier (KAN-10047). ADVISORY: reports a lane, gates nothing.
//
//   L0  style / images / fonts / docs only (no executable or text-asserted content)
//   L1  UI component / view logic, locale copy, SVG, and test-only specs (D-328)
//   L2  everything else (full suite)
//
// Rules are ALLOW-LISTS. A file is L0 or L1 only if it matches an allow rule
// and no always-L2 rule. Allow-list rules match the EXACT-case path; always-L2
// rules match the lower-cased path. Anything unknown is L2. The highest lane wins.
// Any error, empty/unreadable diff, `ci:full` label or oversized diff is L2.
//
// Usage:
//   node ci/classify.mjs --base <sha> [--head <ref>] [--labels "a,b"|JSON] [--json] [--github]
//   git diff --name-only -z A...B | node ci/classify.mjs --stdin
//
// This file and ci/** are themselves always L2.

import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'

export const MAX_FILES = 300
export const FULL_LABEL = 'ci:full'
const RANK = { L0: 0, L1: 1, L2: 2 }

const lc = (s) => s.toLowerCase()

const ACCESS_SUBSTRINGS = [
  'auth', 'account', 'login', 'signin', 'sign-in', 'sign_in', 'signout', 'sign-out',
  'sharing', 'share', 'access', 'role', 'admin', 'pair', 'invite', 'member', 'remote'
]
const UNIT_SPEC = /[^/]+\.(spec|test)\.(ts|tsx|js|mjs)$/
const POLICY_OR_GUARD = /guard|polic(?:y|ies)|authority|pro-removal|(^|[/.-])gates?([/.-]|$)/

// Hard always-L2, checked first, on the lower-cased path. Nothing overrides these.
const ALWAYS_L2 = [
  ['workflows and repo automation (.github/**)', (p) => p.startsWith('.github/')],
  ['CI tooling incl. the classifier (ci/**)', (p) => p.startsWith('ci/')],
  ['package manifest / lockfile / registry config', (p) => /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|\.npmrc|\.node-version)$/.test(p) || /(^|\/)[^/]*\.lock(\.json)?$/.test(p) || /(^|\/)[^/]*lock[^/]*\.json$/.test(p)],
  ['env files', (p) => /(^|\/)\.env[^/]*$/.test(p)],
  ['build / vite / ts / eslint / playwright / vitest config', (p) =>
    /(^|\/)(vite|vitest|playwright|eslint|tailwind|postcss|babel|webpack|rollup)[^/]*\.config[^/]*$/.test(p) ||
    /(^|\/)[^/]*\.config\.(js|cjs|mjs|ts|json)$/.test(p) ||
    /(^|\/)tsconfig[^/]*\.json$/.test(p) ||
    /(^|\/)\.eslintrc[^/]*$/.test(p) || /(^|\/)\.eslintignore$/.test(p) ||
    /(^|\/)(dockerfile|openapitools\.json|budgets[^/]*\.json)$/.test(p)],
  ['policy or guard spec', (p) => UNIT_SPEC.test(p) && POLICY_OR_GUARD.test(p)],
  ['sensitive identity or access path', (p) => ACCESS_SUBSTRINGS.some((keyword) => p.includes(keyword))],
  ['test fixtures / mocks / fakes / harness / setup', (p) => /(^|\/)(__fixtures__|fixtures|__mocks__|mocks|mock|fakes|__snapshots__)\//.test(p) || /(^|\/)[^/]*\.(fixture|mock)s?\.[a-z]+$/.test(p) || /(^|\/)(setup|global-setup)\.[a-z]+$/.test(p)]
]

// Test-only allow rules (D-328). Evaluated after the hard rules above (so
// fixtures/mocks/config, access paths and guard/policy specs stay L2) and BEFORE the directory rules below, so a
// spec file under src/api, src/store, src/router or e2e is still test-only.
// Exact-case match. Harness files (e2e/*.ts helpers, e2e mock server, non-spec
// files under __tests__) match nothing here and stay L2.
const TEST_RULES = [
  ['unit test spec (src/**)', (p) => p.startsWith('src/') && UNIT_SPEC.test(p)],
  ['e2e spec (e2e/**/*.spec.ts)', (p) => /^e2e\/.+\.spec\.ts$/.test(p)]
]

// Directory-level always-L2 (lower-cased path), after the test-only rules.
const DIR_L2 = [
  ['API layer (src/api/**, src/aux_api/**)', (p) => p.startsWith('src/api/') || p.startsWith('src/aux_api/')],
  ['store (src/store/**)', (p) => p.startsWith('src/store/')],
  ['router (src/router/**)', (p) => p.startsWith('src/router/')],
  ['e2e harness (e2e/** non-spec: helpers, mock server, config)', (p) => p.startsWith('e2e/')],
  ['test harness (non-spec file under __tests__)', (p) => /(^|\/)__tests__\//.test(p)],
  ['tests dir (tests/**)', (p) => p.startsWith('tests/')],
  ['workers / service worker', (p) => p.startsWith('src/workers/') || /^src\/sw[^/]*\.ts$/.test(p)]
]

// Substrings that mark network / auth / permission / session code. Applied to
// the L1 (logic) allow-list only: a file under src/components/** whose path
// mentions one of these is L2.
const SENSITIVE_SUBSTRINGS = [
  ...ACCESS_SUBSTRINGS,
  'permission', 'session', 'socket', 'network',
  'token', 'credential', 'secret', 'password', 'crypto', 'transport', 'http', 'security',
  'managed', 'cloud', 'apikey', 'api-key', 'acl'
]
const SENSITIVE_TOKENS = ['api', 'ws', 'jwt', 'rbac']
function sensitive (p) {
  const hit = SENSITIVE_SUBSTRINGS.find((s) => p.includes(s))
  if (hit) return hit
  const toks = p.split(/[^a-z0-9]+/)
  return SENSITIVE_TOKENS.find((t) => toks.includes(t))
}

// SVG is deliberately NOT here: it can carry <script> and event handlers (see L1_RULES).
const MEDIA = '(png|jpg|jpeg|gif|webp|ico|woff2)'
// L0 allow-list: [description, predicate]
const L0_RULES = [
  ['stylesheet (css/scss/sass)', (p) => /\.(css|scss|sass)$/.test(p) && (p.startsWith('src/') || p.startsWith('docs/') || p.startsWith('public/'))],
  ['raster image / font under src/assets, src/scss, public/img, public/fonts', (p) => new RegExp(`^(src/assets|src/scss|public/img|public/fonts)/.+\\.${MEDIA}$`).test(p)],
  ['markdown', (p) => /\.md$/.test(p)],
  ['docs (docs/** docs-only extensions)', (p) => new RegExp(`^docs/.+\\.(md|txt|css|scss|${MEDIA.slice(1, -1)})$`).test(p)]
]

// L1 allow-list (UI logic), subject to the sensitive-path check.
const L1_RULES = [
  // Locale strings can break text-asserting e2e and are rendered via v-html in places.
  ['locale copy (src/locales/**)', (p) => /^src\/locales\/[^/]+\.(yaml|yml|json)$/.test(p), false],
  // SVG can carry script / event handlers; not safe as L0. Not sensitive-gated (assets).
  ['SVG asset (under src/assets, src/scss, public, docs)', (p) => /^(src\/assets|src\/scss|public|docs)\/.+\.svg$/.test(p), false],
  ['UI component (src/components/**/*.vue|ts)', (p) => /^src\/components\/.+\.(vue|ts)$/.test(p)],
  ['UI view (src/views/**/*.vue|ts)', (p) => /^src\/views\/.+\.(vue|ts)$/.test(p)]
]

function norm (raw) {
  let p = String(raw).replace(/\\/g, '/').replace(/^\.\//, '')
  return p
}

export function classifyFile (raw) {
  const orig = String(raw)
  const p = lc(norm(orig))
  if (!p || p.startsWith('/') || /^[a-z]:/.test(p) || p.split('/').includes('..') || p.startsWith('"') || p.includes('\0')) {
    return { file: orig, lane: 'L2', reason: 'unreadable or unsafe path' }
  }
  const ep = norm(orig) // exact-case path for allow-list rules
  for (const [name, fn] of ALWAYS_L2) {
    if (fn(p)) return { file: orig, lane: 'L2', reason: `always L2: ${name}` }
  }
  for (const [name, fn] of TEST_RULES) {
    if (fn(ep)) return { file: orig, lane: 'L1', reason: `test-only: ${name}` }
  }
  for (const [name, fn] of DIR_L2) {
    if (fn(p)) return { file: orig, lane: 'L2', reason: `always L2: ${name}` }
  }
  for (const [name, fn] of L0_RULES) {
    if (fn(ep)) return { file: orig, lane: 'L0', reason: name }
  }
  for (const [name, fn, gate = true] of L1_RULES) {
    if (fn(ep)) {
      const s = gate ? sensitive(p) : undefined
      if (s) return { file: orig, lane: 'L2', reason: `sensitive path keyword "${s}" under ${name}` }
      return { file: orig, lane: 'L1', reason: name }
    }
  }
  return { file: orig, lane: 'L2', reason: 'unknown path (not on an allow-list)' }
}

function parseLabels (labels) {
  if (Array.isArray(labels)) return labels.map(String)
  if (!labels) return []
  const s = String(labels).trim()
  if (s.startsWith('[')) {
    const v = JSON.parse(s)
    if (!Array.isArray(v)) throw new Error('labels JSON is not an array')
    return v.map(String)
  }
  return s.split(',').map((x) => x.trim()).filter(Boolean)
}

// Pure function. Never throws: any problem yields L2.
export function classify (files, opts = {}) {
  try {
    if (!Array.isArray(files)) return fail('classifier input is not a list')
    let labels
    try { labels = parseLabels(opts.labels) } catch (e) { return fail(`unreadable labels: ${e.message}`) }
    const forced = labels.map(lc).includes(FULL_LABEL)
    const list = files.filter((f) => f !== '')
    if (forced) return { lane: 'L2', failSafe: true, reasons: [], summary: `\`${FULL_LABEL}\` label forces L2`, fileCount: list.length }
    if (list.length === 0) return fail('empty diff')
    const max = opts.maxFiles ?? MAX_FILES
    if (list.length > max) return { lane: 'L2', failSafe: true, reasons: [], summary: `${list.length} files exceeds ${max}`, fileCount: list.length }
    const reasons = list.map(classifyFile)
    let lane = 'L0'
    for (const r of reasons) if (RANK[r.lane] > RANK[lane]) lane = r.lane
    return { lane, failSafe: false, reasons, summary: `${list.length} file(s), highest lane ${lane}`, fileCount: list.length }
  } catch (e) {
    return fail(`classifier error: ${e && e.message}`)
  }
}

function fail (why) {
  return { lane: 'L2', failSafe: true, reasons: [], summary: `fail-safe L2: ${why}`, fileCount: 0 }
}

export function diffFiles (base, head = 'HEAD') {
  if (!base || !/^[0-9a-fA-F]{7,64}$/.test(base) || /^0+$/.test(base)) throw new Error('missing or invalid base sha')
  if (!/^[\w./~^-]+$/.test(head)) throw new Error('invalid head ref')
  // --no-renames: both the old and the new path of a move are listed.
  const out = execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', `${base}...${head}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return out.split('\0').filter(Boolean)
}

export function toMarkdown (res) {
  const lines = [`## CI lane (advisory): **${res.lane}**`, '', res.summary, '', '_Advisory only. The Playwright plan is computed separately from the changed paths._', '']
  if (res.reasons.length) {
    lines.push('| File | Lane | Reason |', '|---|---|---|')
    for (const r of res.reasons.slice(0, 100)) lines.push(`| \`${r.file.replace(/\|/g, '\\|')}\` | ${r.lane} | ${r.reason} |`)
    if (res.reasons.length > 100) lines.push(`| ... | | ${res.reasons.length - 100} more file(s) not shown |`)
  }
  return lines.join('\n') + '\n'
}

function readStdin () {
  return new Promise((resolve, reject) => {
    let d = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (c) => { d += c })
    process.stdin.on('end', () => resolve(d))
    process.stdin.on('error', reject)
  })
}

async function main (argv) {
  const a = { base: undefined, head: 'HEAD', labels: process.env.CI_LABELS, stdin: false, json: false, github: false }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    if (k === '--base') a.base = argv[++i]
    else if (k === '--head') a.head = argv[++i]
    else if (k === '--labels') a.labels = argv[++i]
    else if (k === '--stdin') a.stdin = true
    else if (k === '--json') a.json = true
    else if (k === '--github') a.github = true
  }
  let res
  try {
    let files
    if (a.stdin) {
      const t = await readStdin()
      files = (t.includes('\0') ? t.split('\0') : t.split('\n')).map((s) => s.replace(/\r$/, '')).filter(Boolean)
    } else {
      files = diffFiles(a.base, a.head)
    }
    res = classify(files, { labels: a.labels })
  } catch (e) {
    res = fail(`unreadable diff: ${e && e.message}`)
  }
  if (a.json) process.stdout.write(JSON.stringify(res, null, 2) + '\n')
  else process.stdout.write(toMarkdown(res))
  if (a.github) {
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `lane=${res.lane}\nfail_safe=${res.failSafe}\n`)
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, toMarkdown(res))
  }
}

import { fileURLToPath } from 'node:url'
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => {
    // Never fail the caller: report L2.
    console.log(`lane=L2 (classifier error: ${e && e.message})`)
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'lane=L2\nfail_safe=true\n')
  })
}
