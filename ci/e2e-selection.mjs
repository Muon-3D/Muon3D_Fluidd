import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { matchesGlob, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { classify, diffFiles } from './classify.mjs'

// Source allow-list. A file may match several areas; their spec sets are unioned.
export const AREAS = [
  {
    name: 'Accounts host',
    source: ['src/accounts/**', 'public/accounts/**', 'accounts.html'],
    specs: ['e2e/{accounts,accounts-host}/**']
  },
  {
    name: 'Printers home',
    source: ['src/views/{Printers,NewPrinter}.vue', 'src/services/printers-page/**', 'src/mixins/printers-page.ts', 'src/components/printers/**'],
    specs: [
      'e2e/control/a-first/printers.spec.ts', 'e2e/control/stage/add-printer-no-dead-ends.spec.ts',
      'e2e/control/{printers-,printer-grid-,home-cards-,card-bottom-routes-,find-printer-popup-,new-printer-start-,nearby-,one-row-per-printer-,printer-hosted-}*.spec.ts',
      'e2e/control/{scan-for-printers,live-online-status,never-false-offline}.spec.ts'
    ]
  },
  {
    name: 'Printer cards and routes',
    source: ['src/components/printers/**', 'src/components/muon-cloud/{PrinterCard,PrinterSwitcher}.vue', 'src/components/layout/PrinterSwitchButton.vue'],
    specs: [
      'e2e/control/{home-cards-,card-bottom-routes-,printer-grid-,printer-hosted-,open-printer-,wrong-printer-at-address-}*.spec.ts',
      'e2e/control/route-{buttons,bt-label,label,menus,refusals}*.spec.ts',
      'e2e/control/printer-switch-reconnecting.spec.ts'
    ]
  },
  {
    name: 'Printer toolbar',
    source: ['src/views/Printers.vue', 'src/components/printers/**', 'src/components/control/HeadToolbar.vue'],
    specs: [
      'e2e/control/{printers-toolbar-,header-spacing-,header-wordmark-}*.spec.ts',
      'e2e/control/{ble-header-button,avatar-top-bar,notifications-one-bell,scan-for-printers}.spec.ts'
    ]
  },
  {
    name: 'Account menu',
    source: ['src/components/muon-cloud/{CloudAccountMenu,AccountMenuSections}.vue'],
    specs: ['e2e/control/account-*.spec.ts', 'e2e/control/{avatar-top-bar,zz-last/account-profile}.spec.ts']
  },
  {
    name: 'Setup',
    source: ['src/views/Setup.vue', 'src/components/{setup,muon-setup}/**', 'src/services/{muon-setup,setup-anim}/**'],
    specs: [
      'e2e/control/{setup,setup-parts,ble-first-connect}.spec.ts',
      'e2e/control/{new-printer-start-,wifi-over-ble-}*.spec.ts',
      'e2e/control/stage/add-printer-no-dead-ends.spec.ts'
    ]
  },
  {
    name: 'System and Wi-Fi',
    source: ['src/views/System.vue', 'src/components/widgets/{system,wifi}/**', 'src/services/{system,wifi,hotspot}/**'],
    specs: ['e2e/control/{system,usb}.spec.ts', 'e2e/control/{wifi-,hotspot-count-}*.spec.ts']
  },
  {
    name: 'Slicer',
    source: [
      'src/views/{Slice,PrintHandoff}.vue', 'src/components/slicer/**',
      'src/components/foreign/{ForeignPrinterSlice,SliceRoute}.vue', 'src/services/slicer-bridge/**', 'src/services/jobs/muon-slicer.ts'
    ],
    specs: [
      'e2e/control/{slice,slice-embed-signin,slicer-address,open-in-slicer,jobs-muon-slicer}.spec.ts',
      'e2e/library/{slice-destination,print-on,own-print,print-link}.spec.ts'
    ]
  },
  {
    name: 'Help',
    source: ['src/views/help/**'],
    specs: ['e2e/help/**', 'e2e/control/help-hidden.spec.ts']
  },
  {
    name: 'History',
    source: ['src/views/History.vue', 'src/components/widgets/history/**'],
    specs: ['e2e/year/**', 'e2e/control/{history,year-flag-off}.spec.ts']
  }
]

const ACCESS_SOURCE = /auth|account|sign[-_]?in|sign[-_]?out|login|logout|sharing|\/share\/|invite|remote[-_]?access|muon-cloud|muon-access|people-access|managed-(connectivity|session|transport)|permissions?|role|\/gates\/|muon-gates|session|token|credential|security/i
// Also scan source whose filename does not reveal its access responsibilities,
// such as the sign-in buttons on Printers.vue and sharing actions in HomeCard.vue.
const ACCESS_CONTENT = 'cloudControlBlocked|remote[ _-]?access|sign[ _-]?(in|out)|accountApi|auth(entication|orization)|share[_-]?id|shareSheet|sharedBy|sharing'

const ACCESS_SPECS = /^e2e\/(accounts(-host)?\/|control\/(.*(account|sign[-_]?in|sign[-_]?out|auth|share|sharing|remote|role|invite|permission|link|access|security|gates|refusal|guest)|avatar-top-bar|home-cards-e05|printers-view|printers-toolbar|printer-hosted-e05|no-moonraker-users-on-muon|secure-route-no-mixed-content|relay-upload|hosted-no-origin-printer|route-menus|notifications-one-bell|panel-(live-state|over-route)|stage\/overview-screen)|library\/share\.)/i

const FULL = [
  ['CI automation', /^(?:\.github|ci)\//i],
  ['package manifest, lockfile or build/test config', /(^|\/)(package\.json|[^/]*lock(?:[^/]*\.json|\.ya?ml|b)?|npm-shrinkwrap\.json|\.npmrc|\.env[^/]*|[^/]*\.config\.[^/]+|tsconfig[^/]*\.json)$/i],
  ['router or shared store', /^src\/(router\/|store\/)|(^|\/)store\.[cm]?[jt]s$/i],
  ['test helpers, fixtures, fakes or mock server', /(^|\/)(__fixtures__|fixtures|__mocks__|mocks?|fakes|helpers|__snapshots__)\//i]
]

export const SUITES = {
  main: { config: 'playwright.config.ts', shards: 9 },
  accounts: { config: 'playwright.accounts.config.ts', shards: 2 },
  help: { config: 'playwright.help.config.ts', shards: 1 },
  year: { config: 'playwright.year.config.ts', shards: 1 },
  'first-paint': { config: 'playwright.first-paint.config.ts', shards: 1 },
  offline: { config: 'playwright.offline.config.ts', shards: 1 }
}

export function suiteFor (file) {
  const folder = file.split('/')[1]
  if (folder === 'accounts-host') return 'accounts'
  if (folder !== 'main' && Object.hasOwn(SUITES, folder)) return folder
  return 'main'
}

const SPEC = /^e2e\/.+\.(spec|test)\.[cm]?[jt]sx?$/
const matchesAny = (file, globs) => globs.some((glob) => matchesGlob(file, glob))
const browserSpec = (file) => SPEC.test(file) && !/^e2e\/(fakes|real-slicer)\//.test(file)
const SOURCE_MODULE = /\.(?:[cm]?[jt]sx?|vue)$/
const MODULE_SUFFIXES = ['', '.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json', '.vue', '.cjs', '.cts']
const require = createRequire(import.meta.url)

const safePath = (file) => typeof file === 'string' && /^[\w./ -]+$/.test(file) && !file.startsWith('/') && !file.split('/').includes('..')

// Classify the entire diff before launching anything. The advisory lane itself
// is informational; only its operational fail-safes (e.g. ci:full) carry over.
export function selectE2e (files, specs, { labels, rolePaths = [], reverseImports = new Map(), force } = {}) {
  const inventory = [...new Set(specs)].filter(browserSpec).sort()
  const full = (reasons) => ({
    mode: 'full',
    reasons,
    selected: inventory,
    omitted: [],
    jobs: Object.entries(SUITES).flatMap(([suite, { shards }]) =>
      Array.from({ length: shards }, (_, index) => ({ suite, shard: index + 1, shards })))
  })
  if (force) return full([force])
  const advisory = classify(files, { labels })
  if (advisory.failSafe) return full([advisory.summary])
  const selected = new Set()
  const accessSpecs = inventory.filter((file) => ACCESS_SPECS.test(file))
  const reasons = []
  const fullReasons = []
  function addCoverage (file, area, targets) {
    if (targets.length === 0) fullReasons.push([file, 'mapped area has no specs: ' + area])
    for (const spec of targets) selected.add(spec)
    reasons.push([file, area])
  }
  for (const file of files) {
    const shared = FULL.find(([, pattern]) => pattern.test(file))
    if (!safePath(file) || shared) {
      fullReasons.push([file, shared?.[0] ?? 'unsafe path'])
      continue
    }
    if (file.startsWith('e2e/')) {
      if (inventory.includes(file)) {
        selected.add(file)
        reasons.push([file, 'changed Playwright spec'])
        if (ACCESS_SPECS.test(file)) addCoverage(file, 'Auth, accounts, sharing and role coverage', accessSpecs)
      } else {
        fullReasons.push([file, 'Playwright support file or spec absent from the checkout'])
      }
      continue
    }
    const matches = AREAS.filter(({ source }) => matchesAny(file, source))
    const access = (/^(src|public)\//.test(file) && ACCESS_SOURCE.test(file)) || rolePaths.includes(file)
    if (matches.length > 0) {
      const importers = transitiveImporters(file, reverseImports)
      for (const { name, source, specs } of matches) {
        const outside = [...importers].find((importer) => !matchesAny(importer, source))
        if (outside) {
          fullReasons.push([file, name + ' has an importer outside its source area: ' + JSON.stringify(outside).replaceAll('`', '\\u0060')])
        }
        addCoverage(file, name, inventory.filter((spec) => matchesAny(spec, specs)))
      }
      if (access) addCoverage(file, 'Auth, accounts, sharing and role coverage', accessSpecs)
    } else if (file === 'README.md' || file === 'CHANGELOG.md' || /^docs\/.+\.md$/.test(file)) {
      reasons.push([file, 'documentation only'])
    } else {
      fullReasons.push([file, 'unmapped path'])
    }
  }
  if (fullReasons.length) return full(fullReasons)
  const chosen = inventory.filter((spec) => selected.has(spec))
  const jobs = Object.entries(SUITES).flatMap(([suite, { shards: maxShards }]) => {
    const count = chosen.filter((spec) => suiteFor(spec) === suite).length
    const shards = Math.min(maxShards, suite === 'accounts' ? count : Math.ceil(count / 10))
    return Array.from({ length: shards }, (_, index) => ({ suite, shard: index + 1, shards }))
  })
  return {
    mode: jobs.length ? 'selected' : 'none',
    reasons,
    selected: chosen,
    omitted: inventory.filter((spec) => !selected.has(spec)),
    jobs
  }
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const splitPaths = (output) => output.split('\0').filter(Boolean)

function resolveImport (file, specifier, paths) {
  const name = specifier.split(/[?#]/, 1)[0]
  const target = name.startsWith('@/')
    ? posix.join('src', name.slice(2))
    : name.startsWith('.') ? posix.join(posix.dirname(file), name) : ''
  if (!target.startsWith('src/')) return undefined

  for (const stem of [target, target + '/index']) {
    for (const suffix of MODULE_SUFFIXES) {
      if (paths.has(stem + suffix)) return stem + suffix
    }
  }
  // TypeScript also resolves explicit JavaScript extensions to TS sources.
  const typescriptPath = target.replace(/\.([cm]?)js(x?)$/, '.$1ts$2')
  if (paths.has(typescriptPath)) return typescriptPath
}

function addSnapshotImports (ref, reverseImports) {
  const { preProcessFile } = require('typescript')
  const entries = splitPaths(git('ls-tree', '-rz', ref, '--', 'src/')).map((entry) => {
    const separator = entry.indexOf('\t')
    const [, type, oid] = entry.slice(0, separator).split(' ')
    return { path: entry.slice(separator + 1), type, oid }
  })
  const paths = new Set(entries.map(({ path }) => path))
  const modules = entries.filter(({ path, type }) => type === 'blob' && SOURCE_MODULE.test(path))
  if (!modules.length) return

  const blobs = execFileSync('git', ['cat-file', '--batch'], {
    input: modules.map(({ oid }) => oid + '\n').join(''),
    maxBuffer: 64 * 1024 * 1024
  })
  let offset = 0
  for (const { path, oid } of modules) {
    const newline = blobs.indexOf(10, offset)
    if (newline === -1) throw new Error('Incomplete source snapshot')
    const [object, type, size] = blobs.toString('utf8', offset, newline).split(' ')
    const end = newline + 1 + Number(size)
    if (object !== oid || type !== 'blob' || blobs[end] !== 10) throw new Error('Invalid source snapshot')
    const contents = blobs.toString('utf8', newline + 1, end)
    offset = end + 1

    const script = path.endsWith('.vue')
      ? Array.from(contents.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi), ([, body]) => body).join('\n')
      : contents
    for (const { fileName } of preProcessFile(script, true, true).importedFiles) {
      const dependency = resolveImport(path, fileName, paths)
      if (!dependency) continue
      if (!reverseImports.has(dependency)) reverseImports.set(dependency, new Set())
      reverseImports.get(dependency).add(path)
    }
  }
}

function transitiveImporters (file, reverseImports) {
  const visited = new Set([file])
  for (const dependency of visited) {
    for (const importer of reverseImports.get(dependency) ?? []) visited.add(importer)
  }
  visited.delete(file)
  return visited
}

export function plan (event, base, labels) {
  const specs = splitPaths(git('ls-files', '-z'))
  if (event !== 'pull_request') return selectE2e([], specs, { force: 'Full suite on ' + event })
  try {
    const files = diffFiles(base)
    const sourceFiles = files.filter((file) => file.startsWith('src/') && safePath(file))
    const rolePaths = new Set()
    if (sourceFiles.length && !classify(files, { labels }).failSafe) {
      // Search both snapshots so removing an access guard (or editing around it)
      // gets the same coverage as adding one. Literal pathspecs preserve filenames.
      for (const ref of [base, 'HEAD']) {
        try {
          const output = git('--literal-pathspecs', 'grep', '-ilz', '-E', ACCESS_CONTENT, ref, '--', ...sourceFiles)
          for (const match of splitPaths(output)) rolePaths.add(match.slice(ref.length + 1))
        } catch (error) {
          if (error.status !== 1) throw error
        }
      }
    }
    const reverseImports = new Map()
    if (sourceFiles.some((file) => AREAS.some(({ source }) => matchesAny(file, source))) &&
        !classify(files, { labels }).failSafe) {
      for (const ref of [base, 'HEAD']) addSnapshotImports(ref, reverseImports)
    }
    return selectE2e(files, specs, { labels, rolePaths: [...rolePaths], reverseImports })
  } catch {
    return selectE2e([], specs, { force: 'Unreadable diff or source dependency scan' })
  }
}

export function specFilter (file) {
  // Playwright treats positional file filters as regexes against absolute paths.
  return '/' + file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'
}

function summary (result) {
  // A code block keeps changed filenames from injecting Markdown into the summary.
  const line = (value) => JSON.stringify(value).replaceAll('\x60', '\\u0060')
  const reasons = result.reasons.map((reason) => Array.isArray(reason)
    ? line(reason[0]) + ' — ' + reason[1]
    : reason)
  return [
    '## Playwright plan — ' + result.mode,
    '', '### Why', '', '\x60\x60\x60', ...reasons, '\x60\x60\x60',
    '', '### Selected (' + result.selected.length + ')', '',
    ...result.selected.map((file) => '- \x60' + line(file) + '\x60'),
    '', '### Omitted (' + result.omitted.length + ')', '',
    ...result.omitted.map((file) => '- \x60' + line(file) + '\x60'), ''
  ].join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = plan(process.env.GITHUB_EVENT_NAME, process.env.BASE_SHA, process.env.CI_LABELS)
  const matrix = result.jobs.map(({ suite, shard, shards }) => ({
    suite,
    config: SUITES[suite].config,
    shard,
    shards,
    // Pass only the suite's file filters to each shard. Full runs use config discovery.
    specs: result.mode === 'selected' ? result.selected.filter((file) => suiteFor(file) === suite) : []
  }))
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary(result))
  appendFileSync(process.env.GITHUB_OUTPUT, [
    'mode=' + result.mode,
    'accounts=' + result.jobs.some(({ suite }) => suite === 'accounts'),
    'main=' + result.jobs.some(({ suite }) => suite === 'main'),
    'matrix=' + JSON.stringify({ include: matrix }), ''
  ].join('\n'))
}
