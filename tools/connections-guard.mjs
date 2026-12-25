/**
 * Keeps the connections suite from getting smaller or weaker unnoticed (CONNECTIONS.md).
 *
 *   node tools/connections-guard.mjs                  check the stored list and the ledger of past faults
 *   node tools/connections-guard.mjs --base <ref>     also compare with that commit, as CI does for a pull request
 *   node tools/connections-guard.mjs --write          store the list of test names again
 *
 * Against the base, each of these needs a change to CONNECTIONS.md in the same pull request: a test name gone, a file
 * or a browser taken out, a line with an expectation removed or changed, a new skip, a higher or a missing time limit,
 * or a change to the suite's own config, job or guard. Adding a test needs only --write.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const SUITE = 'e2e/connections/suite.json'
const STORED = 'e2e/connections/tests.txt'
const FAULTS = 'e2e/connections/faults.json'
const BUDGETS = 'e2e/connections/budgets.ts'
const DOC = 'CONNECTIONS.md'
const OWN = [
  'tools/connections-guard.mjs',
  'tools/connections.mjs',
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
const titlesOf = source => TITLES.flatMap(pattern => [...source.matchAll(pattern)].map(match => match[2].replace(/\\(['"`])/g, '$1')))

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

for (const { file, title, ticket } of suite.unsteady ?? []) {
  if (!ticket) problems.push(`unsteady without a ticket: ${file} :: ${title}`)
  if (!names.includes(`e2e/${file} :: ${title}`)) problems.push(`named unsteady but not in the suite: ${file} :: ${title}`)
}

for (const { file, title, why } of suite.notIn ?? []) {
  if (!why) problems.push(`left out of a browser without a reason: ${file} :: ${title}`)
  if (!names.includes(`e2e/${file} :: ${title}`)) problems.push(`left out of a browser but not in the suite: ${file} :: ${title}`)
}

// Every fault that was repaired names the tests that hold it.
for (const fault of JSON.parse(read(FAULTS))) {
  for (const { file, title } of fault.tests) {
    if (!names.includes(`${file} :: ${title}`)) problems.push(`${fault.ticket}: its test is not in the suite: ${file} :: ${title}`)
  }
}

if (base) {
  // A base that cannot be read must not pass as "nothing to compare".
  git('cat-file', '-e', `${base}^{commit}`)
  const weaker = []
  const oldSuite = before(SUITE)
  if (oldSuite) {
    const now = new Map(filesOf(suite).map(f => [f.path, f.browsers]))
    for (const name of missing(before(STORED).split('\n').filter(Boolean), names)) weaker.push(`test gone or renamed: ${name}`)
    for (const { path, browsers } of filesOf(JSON.parse(oldSuite))) {
      if (!now.has(path)) { weaker.push(`file taken out of the suite: ${path}`); continue }
      for (const browser of missing(browsers, now.get(path))) weaker.push(`${path} no longer runs in ${browser}`)
      const was = before(path)
      const is = read(path)
      for (const line of missing(lines(was, EXPECTS), lines(is, EXPECTS))) weaker.push(`expectation removed or changed in ${path}: ${line}`)
      for (const line of missing(lines(is, SKIPS), lines(was, SKIPS))) weaker.push(`new skip in ${path}: ${line}`)
    }
    const unsteady = list => (list.unsteady ?? []).map(t => `${t.file} :: ${t.title}`)
    for (const name of missing(unsteady(suite), unsteady(JSON.parse(oldSuite)))) weaker.push(`no longer required, named unsteady: ${name}`)
    const notIn = list => (list.notIn ?? []).flatMap(t => t.browsers.map(browser => `${t.file} in ${browser} :: ${t.title}`))
    for (const name of missing(notIn(suite), notIn(JSON.parse(oldSuite)))) weaker.push(`no longer runs: ${name}`)
    const budgets = budgetsOf(read(BUDGETS))
    for (const [key, ms] of Object.entries(budgetsOf(before(BUDGETS)))) {
      if (!(key in budgets)) weaker.push(`time limit removed: ${key}`)
      else if (budgets[key] > ms) weaker.push(`time limit raised: ${key}, ${ms} to ${budgets[key]} ms`)
    }
    for (const path of OWN) if (before(path) && before(path) !== read(path)) weaker.push(`the suite's own file changed: ${path}`)
    if (!read('.github/workflows/build.yml').includes('uses: ./.github/workflows/connections.yml')) weaker.push('BUILD no longer runs the Connections job')
    if (!/needs: \[[^\]]*\bconnections\b/.test(read('.github/workflows/build.yml'))) weaker.push('the summary job no longer requires Connections')
    if (!/browsers: '\[[^\]]*"chromium"/.test(read('.github/workflows/build.yml'))) weaker.push('BUILD no longer runs the suite in Chromium')
  }
  if (weaker.length && before(DOC) === read(DOC)) {
    problems.push(...weaker, `The suite got weaker and ${DOC} did not change. Say in ${DOC} what changed and why, or put it back.`)
  } else if (weaker.length) {
    console.log(`Weaker than the base, with ${DOC} changed. A reviewer reads both:\n  ${weaker.join('\n  ')}`)
  }
}

if (problems.length) {
  console.error(`connections guard:\n  ${problems.join('\n  ')}`)
  process.exit(1)
}
console.log(`connections guard: ${names.length} tests in ${filesOf(suite).length} files`)
