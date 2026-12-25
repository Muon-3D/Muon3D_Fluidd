/**
 * Keeps the connections suite from getting smaller or weaker unnoticed (CONNECTIONS.md).
 *
 *   node tools/connections-guard.mjs                  check the stored list and the ledger of past faults
 *   node tools/connections-guard.mjs --base <ref>     also compare with that commit, as CI does for a pull request
 *   node tools/connections-guard.mjs --write          store the list of test names again
 *   node tools/connections-guard.mjs --ran <folder> --browsers <a,b>   every stored test really ran there and checked
 *                                                     something (the reports of tools/connections-reporter.mjs)
 *   node tools/connections-guard.mjs --ran-unit <file> the same for the unit tests (vitest's JSON report)
 *
 * Against the base, each of these needs a change to CONNECTIONS.md in the same pull request: a test name gone, a file
 * or a browser taken out, a line with an expectation removed or changed, a new skip, a higher or a missing time limit,
 * or a change to the suite's own config, job or guard. The new words there must name that very test (or file, limit)
 * and a ticket (KAN-1234), one entry for each. Adding a test needs only --write.
 *
 * Some switches have no such way out: the job that requires the suite, the npm script, and the filters of the shared
 * browser config.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { relative } from 'node:path'

const SUITE = 'e2e/connections/suite.json'
const STORED = 'e2e/connections/tests.txt'
const FAULTS = 'e2e/connections/faults.json'
const BUDGETS = 'e2e/connections/budgets.ts'
const DOC = 'CONNECTIONS.md'
const OWN = [
  'tools/connections-guard.mjs',
  'tools/connections.mjs',
  'tools/connections-reporter.mjs',
  'e2e/connections/vitest.config.ts',
  'e2e/connections/unit-setup.ts',
  'e2e/playwright.connections.config.ts',
  '.github/workflows/connections.yml',
  '.github/workflows/connections-engines.yml'
]

const args = process.argv.slice(2)
const base = args.includes('--base') ? args[args.indexOf('--base') + 1] : ''

const read = path => existsSync(path) ? readFileSync(path, 'utf8') : ''
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 })
const before = path => { try { return git('show', `${base}:${path}`) } catch { return '' } }

const filesOf = suite => [
  ...suite.browser.map(entry => ({ path: `e2e/${entry.file}`, browsers: entry.browsers })),
  ...suite.unit.map(path => ({ path, browsers: ['unit'] }))
]

const TITLES = [
  /(?:^|\n)[ \t]*(?:test|it)(?:\.(?:only|skip|fixme|fail|slow|concurrent))?\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g,
  /(?:\]|\.each\([^\n]*)\)\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g
]
const unescaped = title => title.replace(/\\u([0-9a-fA-F]{4})/g, (_, code) => String.fromCharCode(parseInt(code, 16))).replace(/\\(['"`\\])/g, '$1')
const titlesOf = source => TITLES.flatMap(pattern => [...source.matchAll(pattern)].map(match => unescaped(match[2])))

/** The stored title as what a run can call it: `${how}`, %s and $name stand for anything. */
const asRun = title => new RegExp(`^${title.split(/\$\{[^}]*\}|%[sdifjo#]|\$[a-z]\w*/i).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 's')

/** The test each line of `source` belongs to: the nearest title above it, or none. */
function owners (source) {
  let title = ''
  return source.split('\n').map(line => {
    const found = /^\s*(?:test|it)(?:\.\w+)?\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/.exec(line) ?? /(?:\]|\.each\([^\n]*)\)\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/.exec(line)
    if (found) title = unescaped(found[2])
    return { line: line.trim(), title }
  })
}

/** The list entries and paragraphs of a document, spacing aside. */
const entries = text => text.split(/\n(?=\s*(?:[-*]|\d+\.) )|\n\s*\n/).map(entry => entry.replace(/\s+/g, ' ').trim()).filter(Boolean)

const lines = (source, pattern) => source.split('\n').map(line => line.trim()).filter(line => !/^(\/\/|\*|\/\*)/.test(line) && pattern.test(line))
const EXPECTS = /\bexpect\b|\bwithin\(|\bassert\b/
const SKIPS = /\b(test|it|describe)(\.\w+)*\.(skip|skipIf|runIf|fixme|only|fail|todo)\b|\bx(it|describe)\(/

/** Lines of `a` that `b` does not hold as often. */
function missing (a, b) {
  const have = new Map()
  for (const line of b) have.set(line, (have.get(line) ?? 0) + 1)
  return a.filter(line => {
    const n = have.get(line) ?? 0
    have.set(line, n - 1)
    return n <= 0
  })
}

const budgetsOf = source => Object.fromEntries([...source.matchAll(/^\s*(\w+):\s*([\d_]+),?\s*$/gm)].map(m => [m[1], Number(m[2].replace(/_/g, ''))]))

const suite = JSON.parse(read(SUITE))
const problems = []
const names = []
for (const { path } of filesOf(suite)) {
  if (!existsSync(path)) { problems.push(`${path} is in ${SUITE} but not there`); continue }
  const titles = titlesOf(read(path))
  if (!titles.length) problems.push(`${path} holds no test`)
  for (const title of titles) names.push(`${path} :: ${title}`)
}
names.sort()
const list = names.join('\n') + '\n'

if (args.includes('--write')) {
  writeFileSync(STORED, list)
  console.log(`${names.length} test names stored in ${STORED}`)
} else if (read(STORED) !== list) {
  const stored = read(STORED).split('\n').filter(Boolean)
  for (const name of missing(stored, names)) problems.push(`stored but not in the files: ${name}`)
  for (const name of missing(names, stored)) problems.push(`in the files but not stored: ${name}`)
  problems.push('run: node tools/connections-guard.mjs --write')
}

// "unsteady" is for a while, not for good: a ticket, a last day at most two weeks off, and only a few at a time.
const UNSTEADY_MOST = 3
const UNSTEADY_DAYS = 14
const today = Date.parse(new Date().toISOString().slice(0, 10))
if ((suite.unsteady ?? []).length > UNSTEADY_MOST) problems.push(`${suite.unsteady.length} tests are named unsteady; at most ${UNSTEADY_MOST} at a time`)
for (const { file, title, ticket, until } of suite.unsteady ?? []) {
  if (!/^KAN-\d+$/.test(ticket ?? '')) problems.push(`unsteady without a ticket: ${file} :: ${title}`)
  const last = /^\d{4}-\d{2}-\d{2}$/.test(until ?? '') ? Date.parse(until) : NaN
  if (Number.isNaN(last)) problems.push(`unsteady without a last day ("until": "YYYY-MM-DD"): ${file} :: ${title}`)
  else if (last < today) problems.push(`unsteady until ${until}, which has passed (${ticket}): repair it, or decide again: ${file} :: ${title}`)
  else if (last - today > UNSTEADY_DAYS * 86_400_000) problems.push(`unsteady until ${until} is more than ${UNSTEADY_DAYS} days away: ${file} :: ${title}`)
  if (!names.includes(`e2e/${file} :: ${title}`)) problems.push(`named unsteady but not in the suite: ${file} :: ${title}`)
}

for (const { file, title, why } of suite.notIn ?? []) {
  if (!why) problems.push(`left out of a browser without a reason: ${file} :: ${title}`)
  if (!names.includes(`e2e/${file} :: ${title}`)) problems.push(`left out of a browser but not in the suite: ${file} :: ${title}`)
}

// The mark for a known fault is only for a test that names its ticket.
for (const { path } of filesOf(suite)) {
  if (!existsSync(path)) continue
  for (const { line, title } of owners(read(path))) {
    if (/\b(test|it)\.(fail|fails)\(/.test(line) && !/^known, KAN-\d+: /.test(title)) problems.push(`marked as failing outside a test named "known, KAN-...": ${path} :: ${title}`)
  }
}

// Every fault that was repaired names the tests that hold it.
for (const fault of JSON.parse(read(FAULTS))) {
  for (const { file, title } of fault.tests) {
    if (!names.includes(`${file} :: ${title}`)) problems.push(`${fault.ticket}: its test is not in the suite: ${file} :: ${title}`)
  }
}

// Switches that would turn the suite off while every file of it still stands.
const off = []
const build = read('.github/workflows/build.yml')
const jobOf = (yaml, name) => new RegExp(`\\n  ${name}:\\n((?:(?:    .*)?\\n)*)`).exec(yaml)?.[1] ?? ''
const call = jobOf(build, 'connections')
if (!/^permissions:\n {2}contents: read\n(?! {2})/m.test(build)) off.push('BUILD no longer limits its token to reading the repository')
if (!call.includes('uses: ./.github/workflows/connections.yml')) off.push('BUILD no longer runs the Connections job')
if (/^ {4}if:/m.test(call)) off.push('the Connections job in BUILD has a condition')
if (!/^ {6}browsers: '\[[^\]]*"chromium"/m.test(call)) off.push('BUILD no longer runs the suite in Chromium')
if (!/^ {6}guard: true$/m.test(call)) off.push('BUILD no longer runs the guard and the unit tests')
const summary = jobOf(build, 'build-result')
if (!/^ {4}needs: \[[^\]]*\bconnections\b[^\]]*\]$/m.test(summary)) off.push('the Build job no longer needs Connections')
if (!/^ {4}if: \$\{\{ always\(\) \}\}$/m.test(summary)) off.push('the Build job no longer runs whatever happened before it')
if (!summary.includes('[ "${{ needs.connections.result }}" = success ]')) off.push('the Build job no longer fails when Connections does')
if (!/^ {10}\[ .*needs\.connections\.result.*\]$/m.test(summary) || /\|\|\s*true|continue-on-error/.test(summary)) off.push('the Build job forgives a failure')
const scripts = JSON.parse(read('package.json')).scripts
if (scripts['test:connections'] !== 'node tools/connections.mjs') off.push('package.json: test:connections no longer runs tools/connections.mjs')
const shared = read('e2e/playwright.config.ts')
if (/\b(grep|grepInvert|testMatch)\s*:/.test(shared)) off.push('e2e/playwright.config.ts filters tests (grep or testMatch), which the suite would take over')
const ignored = shared.split('\n').filter(line => /\btestIgnore\s*:/.test(line)).map(line => line.trim())
if (ignored.join('\n') !== "testIgnore: ['connections/**', 'offline/**', 'year/**', 'first-paint/**', 'help/**', 'accounts/**', 'accounts-host/**', 'engines/**', 'fakes/**/__tests__/**'],") off.push('e2e/playwright.config.ts: the list of ignored tests changed')
problems.push(...off)

// What really ran, from the reports.
const option = name => args.includes(name) ? args[args.indexOf(name) + 1] : ''
const ranFolder = option('--ran')
const ranUnit = option('--ran-unit')
function didRun (path, results, where) {
  const source = read(path)
  const skips = lines(source, SKIPS).length > 0
  const left = new Set((suite.unsteady ?? []).map(t => `e2e/${t.file} :: ${t.title}`))
  for (const t of suite.notIn ?? []) if (t.browsers.includes(where)) left.add(`e2e/${t.file} :: ${t.title}`)
  for (const title of new Set(titlesOf(source))) {
    if (left.has(`${path} :: ${title}`)) continue
    // A describe.each title is stored too: it has run when a test inside it has.
    const found = results.filter(r => r.file === path && [r.title, ...r.groups].some(name => asRun(title).test(name)))
    if (!found.length) problems.push(`did not run in ${where}: ${path} :: ${title}`)
    for (const r of found) {
      // A known fault (test.fail): failing is what it must do until the repair, and a pass says: take the mark off.
      if (r.expected === 'failed') {
        if (!/^known, KAN-\d+: /.test(r.title)) problems.push(`expected to fail without a ticket in its name: ${path} :: ${r.title}`)
        else if (r.status !== 'failed') problems.push(`${r.status} in ${where}, though marked as a known fault: ${path} :: ${r.title}`)
      } else if (r.status === 'skipped' || r.status === 'pending' || r.status === 'todo') {
        if (!skips) problems.push(`skipped in ${where} with nothing in the file that says so: ${path} :: ${r.title}`)
      } else if (r.status !== 'passed') problems.push(`${r.status} in ${where}: ${path} :: ${r.title}`)
      else if (r.expects === 0) problems.push(`passed in ${where} without reaching a single expectation: ${path} :: ${r.title}`)
    }
  }
}
if (ranFolder) {
  const results = readdirSync(ranFolder, { recursive: true }).filter(f => /ran-[^/\\]*\.json$/.test(f)).flatMap(f => JSON.parse(read(`${ranFolder}/${f}`)))
  for (const browser of option('--browsers').split(',')) {
    for (const entry of suite.browser.filter(e => e.browsers.includes(browser))) didRun(`e2e/${entry.file}`, results.filter(r => r.browser === browser), browser)
  }
}
if (ranUnit) {
  const report = JSON.parse(read(ranUnit))
  const results = report.testResults.flatMap(file => file.assertionResults.map(r => ({
    // hasAssertions (e2e/connections/unit-setup.ts) fails a test that reaches no expectation.
    file: relative(process.cwd(), file.name).replace(/\\/g, '/'), title: r.title, groups: r.ancestorTitles, status: r.status
  })))
  for (const path of suite.unit) didRun(path, results, 'unit tests')
}

if (base) {
  // A base that cannot be read must not pass as "nothing to compare".
  git('cat-file', '-e', `${base}^{commit}`)
  // Each finding with the words that must be written about it.
  const weaker = []
  const find = (what, key) => weaker.push({ what, key })
  const oldSuite = before(SUITE)
  if (oldSuite) {
    const now = new Map(filesOf(suite).map(f => [f.path, f.browsers]))
    for (const name of missing(before(STORED).split('\n').filter(Boolean), names)) find(`test gone or renamed: ${name}`, name.slice(name.indexOf(' :: ') + 4))
    for (const { path, browsers } of filesOf(JSON.parse(oldSuite))) {
      if (!now.has(path)) { find(`file taken out of the suite: ${path}`, path); continue }
      for (const browser of missing(browsers, now.get(path))) find(`${path} no longer runs in ${browser}`, path)
      const was = before(path)
      const is = read(path)
      const owned = owners(was)
      const gone = missing(lines(was, EXPECTS), lines(is, EXPECTS))
      for (const line of gone) find(`expectation removed or changed in ${path}: ${line}`, owned.find(o => o.line === line)?.title || path)
      const mine = owners(is)
      for (const line of missing(lines(is, SKIPS), lines(was, SKIPS))) find(`new skip in ${path}: ${line}`, mine.find(o => o.line === line)?.title || path)
    }
    const unsteady = list => (list.unsteady ?? []).map(t => `${t.file} :: ${t.title}`)
    for (const name of missing(unsteady(suite), unsteady(JSON.parse(oldSuite)))) find(`no longer required, named unsteady: ${name}`, name.slice(name.indexOf(' :: ') + 4))
    const notIn = list => (list.notIn ?? []).flatMap(t => t.browsers.map(browser => `${browser} :: ${t.title}`))
    for (const name of missing(notIn(suite), notIn(JSON.parse(oldSuite)))) find(`no longer runs: ${name}`, name.slice(name.indexOf(' :: ') + 4))
    const budgets = budgetsOf(read(BUDGETS))
    for (const [key, ms] of Object.entries(budgetsOf(before(BUDGETS)))) {
      if (!(key in budgets)) find(`time limit removed: ${key}`, key)
      else if (budgets[key] > ms) find(`time limit raised: ${key}, ${ms} to ${budgets[key]} ms`, key)
    }
    for (const path of OWN) if (before(path) && before(path) !== read(path)) find(`the suite's own file changed: ${path}`, path)
  }
  const old = new Set(entries(before(DOC)))
  const written = entries(read(DOC)).filter(entry => !old.has(entry) && /\bKAN-\d+\b/.test(entry))
  const named = ({ key }) => written.some(entry => entry.includes(key.replace(/\s+/g, ' ').trim()))
  const silent = weaker.filter(finding => !named(finding))
  const said = weaker.filter(named)
  if (said.length) console.log(`Weaker than the base, and written in ${DOC}. A reviewer reads both:\n  ${said.map(f => f.what).join('\n  ')}`)
  if (silent.length) {
    problems.push(...silent.map(f => `${f.what}\n      (write an entry in ${DOC} that names "${f.key}" and a ticket)`), `The suite got weaker. Say in ${DOC} what changed and why, or put it back.`)
  }
}

if (problems.length) {
  console.error(`connections guard:\n  ${problems.join('\n  ')}`)
  process.exit(1)
}
console.log(`connections guard: ${names.length} tests in ${filesOf(suite).length} files`)
