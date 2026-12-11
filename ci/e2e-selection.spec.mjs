import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { load } from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { MAX_FILES } from './classify.mjs'
import { plan, selectE2e, specFilter, suiteFor } from './e2e-selection.mjs'

const inventory = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)
const select = (files, options) => selectE2e(files, inventory, options)
const access = [
  'e2e/accounts-host/signin-2.3-2.5.spec.ts',
  'e2e/accounts/accounts-signin.spec.ts',
  'e2e/control/account-access.spec.ts',
  'e2e/control/open-guest-owner-only-refusals.spec.ts',
  'e2e/control/people-access.spec.ts',
  'e2e/control/slice-embed-signin.spec.ts',
  'e2e/library/share.spec.ts'
]

describe('Playwright selection', () => {
  it.each([
    ['src/views/Printers.vue', 'e2e/control/a-first/printers.spec.ts'],
    ['src/components/printers/HomeCard.vue', 'e2e/control/card-bottom-routes-9882.spec.ts'],
    ['src/components/control/HeadToolbar.vue', 'e2e/control/printers-toolbar-9882.spec.ts'],
    ['src/components/muon-cloud/CloudAccountMenu.vue', 'e2e/control/account-menu-v3-9484.spec.ts'],
    ['src/components/muon-setup/SetupWifiSteps.vue', 'e2e/control/setup.spec.ts'],
    ['src/views/System.vue', 'e2e/control/system.spec.ts'],
    ['src/components/widgets/wifi/WifiManagerCard.vue', 'e2e/control/wifi-join-6404.spec.ts'],
    ['src/views/Slice.vue', 'e2e/control/slice.spec.ts'],
    ['src/views/help/HelpHome.vue', 'e2e/help/help-printer-hosted.spec.ts'],
    ['src/views/History.vue', 'e2e/year/year-glance.spec.ts']
  ])('%s selects %s', (source, spec) => {
    const result = select([source])
    expect(result.mode).toBe('selected')
    expect(result.selected).toContain(spec)
    expect(result.omitted).toContain('e2e/control/camera.spec.ts')
    expect(result.reasons.some(([path]) => path === source)).toBe(true)
  })

  it('unions source coverage with exactly the changed non-access spec and ignores mapped docs', () => {
    const spec = 'e2e/first-paint/screenshots.spec.ts'
    const result = select(['src/views/Setup.vue', spec, 'README.md'])
    expect(result.selected).toContain('e2e/control/setup.spec.ts')
    expect(result.selected.filter(file => suiteFor(file) === 'first-paint')).toEqual([spec])
    expect(result.jobs).toContainEqual({ suite: 'first-paint', shard: 1, shards: 1 })
    expect(result.omitted).toContain('e2e/first-paint/first-paint.spec.ts')
    expect(result.reasons).toContainEqual([spec, 'changed Playwright spec'])
  })

  it('selects only itself for an ordinary changed spec', () => {
    const spec = 'e2e/control/camera.spec.ts'
    const result = select([spec])
    expect(result.selected).toEqual([spec])
    expect(result.jobs).toEqual([{ suite: 'main', shard: 1, shards: 1 }])
  })

  it('emits no shards for recognized docs', () => {
    expect(select(['README.md', 'docs/setup.md'])).toMatchObject({ mode: 'none', jobs: [], selected: [] })
  })

  it.each([
    'src/accounts/main.ts',
    'src/components/settings/auth/AuthSettings.vue',
    'src/services/account/sign-in.ts',
    'src/components/share/ShareSheet.vue',
    'src/services/sharing/api.ts',
    'src/services/managed-transport/types.ts',
    'src/services/gates/state.ts',
    'e2e/control/people-access.spec.ts'
  ])('%s gets the access coverage floor', (file) => {
    const result = select([file])
    expect(result.mode).toBe('selected')
    expect(result.selected).toEqual(expect.arrayContaining(access))
    expect(result.jobs.filter(job => job.suite === 'accounts')).toEqual([
      { suite: 'accounts', shard: 1, shards: 2 },
      { suite: 'accounts', shard: 2, shards: 2 }
    ])
  })

  it('adds access coverage to a mapped file containing cloudControlBlocked', () => {
    const file = 'src/components/printers/HomeCard.vue'
    const result = select([file], { rolePaths: [file] })
    expect(result.selected).toEqual(expect.arrayContaining([...access, 'e2e/control/card-bottom-routes-9882.spec.ts']))
  })

  it('detects removed role guards and added sign-in code from the actual Git diff', () => {
    const cwd = mkdtempSync(join(process.cwd(), '.e2e-plan-'))
    const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    const write = (file, contents) => {
      mkdirSync(join(cwd, dirname(file)), { recursive: true })
      writeFileSync(join(cwd, file), contents)
    }
    const card = 'src/components/printers/HomeCard.vue'
    const slice = 'src/views/Slice.vue'
    try {
      git('init', '-q')
      git('config', 'user.email', 'ci@example.invalid')
      git('config', 'user.name', 'CI fixture')
      write(card, 'const cloudControlBlocked = true')
      write(slice, '')
      for (const file of [...access, 'e2e/control/card-bottom-routes-9882.spec.ts', 'e2e/control/printers-toolbar-9882.spec.ts', 'e2e/control/slice.spec.ts']) write(file, '')
      git('add', '.')
      git('commit', '-qm', 'base')
      const base = git('rev-parse', 'HEAD').trim()

      write(card, 'const blocked = false')
      write(slice, 'listenForSlicerSignIn()')
      git('commit', '-qam', 'change')
      const moduleUrl = pathToFileURL(join(process.cwd(), 'ci/e2e-selection.mjs')).href
      const script = 'import { plan } from ' + JSON.stringify(moduleUrl) + '; console.log(JSON.stringify(plan("pull_request", process.argv[1])))'
      const result = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script, base], { cwd, encoding: 'utf8' }))
      expect(result.mode).toBe('selected')
      expect(result.selected).toEqual(expect.arrayContaining(access))
      expect(result.reasons).toEqual(expect.arrayContaining([
        [card, 'Auth, accounts, sharing and role coverage'],
        [slice, 'Auth, accounts, sharing and role coverage']
      ]))
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  })

  it.each([
    'src/unmapped.ts',
    'newdir/README.md',
    'e2e/control/printer.ts',
    'e2e/global-setup.ts',
    'e2e/fixtures.ts',
    'e2e/mock/moonraker.py',
    'e2e/fakes/accounts.ts',
    'e2e/fakes/__tests__/accounts-fake.spec.ts',
    'e2e/playwright.accounts.config.ts',
    'e2e/control/removed.spec.ts',
    'package.json',
    'package-lock.json',
    'pnpm-lock.yaml',
    'src/accounts/bun.lockb',
    'vendor/muon-link-web.lock.json',
    'src/router/index.ts',
    'src/store/printer/actions.ts',
    'src/services/account/store.ts',
    'src/accounts/__tests__/fixtures/sample.json',
    '.github/workflows/build.yml',
    'ci/e2e-selection.mjs',
    'src/accounts/../unknown.ts'
  ])('%s forces full coverage even alongside a mapped change', (file) => {
    const result = select(['src/accounts/main.ts', file])
    expect(result.mode).toBe('full')
    expect(result.omitted).toEqual([])
    expect(result.selected).toEqual(expect.arrayContaining(access))
    expect(result.reasons.some(([path]) => path === file)).toBe(true)
    expect(result.jobs.filter(job => job.suite === 'main')).toHaveLength(9)
  })

  it('fails safe for empty, oversized or unreadable diffs, malformed labels and the full override', () => {
    expect(select([]).mode).toBe('full')
    expect(select(Array.from({ length: MAX_FILES + 1 }, (_, i) => 'docs/' + i + '.md')).mode).toBe('full')
    expect(plan('pull_request', 'invalid').reasons).toEqual(['Unreadable diff or role-gating scan'])
    expect(select(['README.md'], { labels: '[invalid' }).mode).toBe('full')
    expect(select(['README.md'], { labels: '["ci:full"]' }).mode).toBe('full')
  })

  it('fails safe for a stale map that matches no specs', () => {
    expect(selectE2e(['src/views/Setup.vue'], ['e2e/control/camera.spec.ts']).mode).toBe('full')
  })

  it.each(['push', 'schedule', 'workflow_dispatch'])('%s runs every CI suite', (event) => {
    const result = plan(event)
    expect(result.mode).toBe('full')
    expect(new Set(result.jobs.map(job => job.suite))).toEqual(new Set(['main', 'accounts', 'help', 'year', 'first-paint', 'offline']))
    expect(result.omitted).toEqual([])
  })

  it('passes exact, escaped Playwright path filters', () => {
    const regex = new RegExp(specFilter('e2e/control/example [1].spec.ts'))
    expect(regex.test('/checkout/e2e/control/example [1].spec.ts')).toBe(true)
    expect(regex.test('/checkout/e2e/control/example 1.spec.ts')).toBe(false)
    expect(regex.test('/checkout/e2e/control/example [1].spec.ts.backup')).toBe(false)
  })
})

describe('required Playwright result', () => {
  const workflow = load(readFileSync('.github/workflows/e2e.yml', 'utf8'))
  const script = workflow.jobs.result.steps[0].run

  it.each([
    ['success', 'none', 'skipped', 'false', 'skipped', 0],
    ['success', 'selected', 'success', 'true', 'success', 0],
    ['success', 'full', 'success', 'true', 'success', 0],
    ['success', 'full', 'failure', 'true', 'success', 1],
    ['success', 'selected', 'cancelled', 'false', 'skipped', 1],
    ['success', 'selected', 'skipped', 'false', 'skipped', 1],
    ['success', 'full', 'success', 'true', 'failure', 1],
    ['failure', '', 'skipped', '', 'skipped', 1]
  ])('plan=%s mode=%s shards=%s accounts required=%s accounts=%s exits %s', (plan, mode, shards, required, accounts, status) => {
    const result = spawnSync('bash', ['-e', '-c', script], {
      env: {
        ...process.env,
        PLAN: plan,
        MODE: mode,
        SHARDS: shards,
        ACCOUNTS_REQUIRED: required,
        ACCOUNTS: accounts,
        GITHUB_STEP_SUMMARY: '/dev/null',
        GITHUB_SHA: 'test-commit',
        GITHUB_EVENT_NAME: 'schedule'
      },
      encoding: 'utf8'
    })
    expect(result.status).toBe(status)
    if (status === 1) expect(result.stdout).toContain('::error::Playwright')
  })
})
