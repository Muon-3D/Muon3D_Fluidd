import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { ESLint } from 'eslint'
import { classify, classifyFile, toMarkdown, MAX_FILES } from './classify.mjs'

const lane = (files, opts) => classify(files, opts).lane
const script = resolve(process.cwd(), 'ci', 'classify.mjs')

describe('L0 (style / copy / assets / docs)', () => {
  it.each([
    'src/scss/buttons.scss',
    'src/components/foo/style.css',
    'src/assets/logo.png',
    'src/assets/fonts/a.woff2',
    'public/img/hero.png',
    'public/fonts/a.woff2',
    'README.md',
    'CHANGELOG.md',
    'docs/faq.md',
    'docs/assets/images/a.png'
  ])('%s is L0', (f) => {
    expect(classifyFile(f).lane).toBe('L0')
  })

  it('a mix of L0 files stays L0', () => {
    expect(lane(['src/scss/a.scss', 'public/img/a.png', 'docs/x.md'])).toBe('L0')
  })
})

describe('L1 (UI component / view logic)', () => {
  it.each([
    'src/components/layout/AppBar.vue',
    'src/components/printers/helper.ts',
    'src/views/Printers.vue',
    'src/views/Dashboard.vue'
  ])('%s is L1', (f) => {
    expect(classifyFile(f).lane).toBe('L1')
  })

  it('L1 + L0 is L1', () => {
    expect(lane(['src/views/Printers.vue', 'src/scss/a.scss'])).toBe('L1')
  })

  it.each([
    'src/components/account/Login.vue',
    'src/components/muon-cloud/Panel.vue',
    'src/components/muon-access/X.vue',
    'src/components/settings/PermissionsCard.vue',
    'src/components/foo/SessionBanner.vue',
    'src/components/foo/socketHelper.ts',
    'src/components/foo/NetworkCard.vue',
    'src/components/foo/api/client.ts',
    'src/components/foo/__tests__/fixtures/a.ts',
    'src/components/foo/__mocks__/a.ts'
  ])('sensitive or fixture path %s is L2', (f) => {
    expect(classifyFile(f).lane).toBe('L2')
  })
})

describe('test-only changes are L1 (D-328)', () => {
  it.each([
    'src/components/foo/__tests__/Foo.spec.ts',
    'src/utils/uploadChecksum.spec.ts',
    'src/components/foo/Tile.spec.tsx',
    'src/services/library/search.test.mjs',
    'src/store/printer/getters.test.ts',
    'src/api/__tests__/socket.spec.ts',
    'src/services/library/__tests__/x.test.ts',
    'e2e/control/motion-panel.spec.ts',
    'e2e/control/camera.spec.ts'
  ])('%s is L1', (f) => {
    expect(classifyFile(f).lane).toBe('L1')
  })
  it.each([
    'src/components/foo/__tests__/fixtures/a.spec.ts',
    'src/x/mock/a.spec.ts',
    'src/x/fakes/a.spec.ts',
    'src/components/foo/__tests__/states.ts',
    'src/components/foo/__mocks__/a.spec.ts',
    'e2e/control/fixtures/a.spec.ts',
    'e2e/fixtures.ts',
    'e2e/global-setup.ts',
    'e2e/mock/moonraker.py',
    'e2e/fakes/routes.ts',
    'e2e/playwright.config.ts',
    'e2e/playwright.accounts.config.ts',
    'vitest.config.ts',
    'ci/foo.spec.ts'
  ])('harness or config %s stays L2', (f) => {
    expect(classifyFile(f).lane).toBe('L2')
  })
  it('only specs is L1; specs plus e2e specs is L1', () => {
    expect(lane(['src/utils/a.spec.ts', 'e2e/x/b.spec.ts'])).toBe('L1')
    expect(lane(['src/utils/a.spec.ts', 'docs/a.md'])).toBe('L1')
  })
  it('specs mixed with src changes take the highest lane', () => {
    expect(lane(['src/utils/a.spec.ts', 'src/utils/a.ts'])).toBe('L2')
    expect(lane(['src/views/A.vue', 'src/views/A.spec.ts'])).toBe('L1')
    expect(lane(['e2e/x/b.spec.ts', 'e2e/fixtures.ts'])).toBe('L2')
    expect(lane(['src/utils/a.spec.ts', 'src/store/a/actions.ts'])).toBe('L2')
  })
})

describe('sensitive paths and policy or guard specs', () => {
  it.each([
    'src/components/library/v2/LibrarySharePage.vue',
    'src/components/admin/AdminModeration.vue',
    'src/components/settings/gates/CanManageAccess.vue',
    'src/components/muon-ble/BluetoothPairDialog.vue',
    'src/components/share/ShareCard.vue',
    'src/components/FleetRole.vue',
    'src/components/SendInvite.vue',
    'src/components/TeamMember.vue',
    'src/components/RemotePanel.vue',
    'src/accounts/styles/x.sass',
    'e2e/accounts/login.spec.ts'
  ])('%s is sensitive L2', (file) => {
    expect(classifyFile(file)).toMatchObject({ lane: 'L2', reason: 'always L2: sensitive identity or access path' })
  })

  it.each([
    'src/services/__tests__/pro-removal.spec.ts',
    'src/services/updates/__tests__/policy.spec.ts',
    'src/components/maintenance/__tests__/MaintenanceGuards.spec.ts',
    'src/__tests__/authority-matrix.spec.ts',
    'src/services/gates/__tests__/gates.spec.ts',
    'e2e/control/printer-page-guard.spec.ts'
  ])('%s is a policy or guard spec in L2', (file) => {
    expect(classifyFile(file)).toMatchObject({ lane: 'L2', reason: 'always L2: policy or guard spec' })
  })
})

describe('locale and SVG are L1, raster and fonts stay L0', () => {
  it.each(['src/locales/de.yaml', 'src/locales/en.json', 'src/assets/logo.svg', 'public/img/a.svg', 'public/logo_btt.svg', 'docs/assets/a.svg'])('%s is L1', (f) => {
    expect(classifyFile(f).lane).toBe('L1')
  })
  it.each(['src/assets/a.png', 'public/fonts/a.woff2', 'src/scss/a.scss', 'docs/a.md'])('%s is L0', (f) => {
    expect(classifyFile(f).lane).toBe('L0')
  })
  it('a locale change next to a stylesheet is L1', () => {
    expect(lane(['src/locales/en.yaml', 'src/scss/a.scss'])).toBe('L1')
  })
})

describe('allow-list rules are exact-case; always-L2 stays case-insensitive', () => {
  it.each([
    'SRC/Components/x.vue',
    'Src/Locales/x.json',
    'src/Views/A.vue',
    'SRC/scss/a.scss',
    'src/utils/A.SPEC.ts',
    'E2E/x/a.spec.ts'
  ])('%s is L2', (f) => {
    expect(classifyFile(f).lane).toBe('L2')
  })
  it('exact-case twin of a case-variant is not L2', () => {
    expect(classifyFile('src/components/x.vue').lane).toBe('L1')
    expect(classifyFile('src/locales/x.json').lane).toBe('L1')
  })
})

describe('always L2', () => {
  it.each([
    '.github/workflows/build.yml',
    '.github/README.md',
    '.github/workflows/ci-lane.yml',
    'ci/classify.mjs',
    'ci/classify.spec.mjs',
    'ci/anything.css',
    'package.json',
    'package-lock.json',
    'muon-link-web.lock.json',
    'vite.config.ts',
    'vite.config.accounts.ts',
    'vitest.config.ts',
    'vitest.fast.config.ts',
    'tsconfig.json',
    'tsconfig.app.json',
    'e2e/playwright.config.ts',
    'e2e/control/motion.ts',
    'e2e/mock/moonraker.py',
    'e2e/fakes/routes.ts',
    'e2e/control/screenshots/a.png',
    'e2e/control/fixtures/a.css',
    '.eslintrc.cjs',
    '.env.production',
    'Dockerfile',
    'src/api/socketActions.ts',
    'src/api/httpClientActions.ts',
    'src/aux_api/api.ts',
    'src/store/auth/actions.ts',
    'src/router/index.ts',
    'src/plugins/socketClient.ts',
    'src/services/permissions/x.ts',
    'src/workers/a.ts',
    'src/sw.ts',
    'tests/unit/setup.ts'
  ])('%s is L2', (f) => {
    expect(classifyFile(f).lane).toBe('L2')
  })

  it('editing ci/** is L2 even next to an L0 change', () => {
    expect(lane(['docs/a.md', 'ci/classify.mjs'])).toBe('L2')
  })

  it('markdown under .github is L2 not L0', () => {
    expect(lane(['.github/pull_request_template.md'])).toBe('L2')
  })

  it('router stays L2 next to a component', () => {
    expect(lane(['src/components/printers/A.vue', 'src/router/index.ts'])).toBe('L2')
  })
})

describe('unknown paths fail safe to L2', () => {
  it.each(['LICENSE', 'src/main.ts', 'src/util/a.ts', 'src/mixins/a.ts', 'scripts/x.sh', 'public/config.json', 'docs/admin/admin-portal.html', 'newdir/x.css'])('%s', (f) => {
    expect(classifyFile(f).reason).toMatch(/unknown|always|sensitive/)
    expect(classifyFile(f).lane).toBe('L2')
  })
  it('path traversal, absolute, quoted or empty are L2', () => {
    for (const f of ['../x.css', '/etc/a.css', 'C:/a.css', '"src/a.css"', '..\\a.css']) expect(classifyFile(f).lane).toBe('L2')
  })
  it('case and backslash tricks do not bypass always-L2', () => {
    expect(classifyFile('CI\\classify.mjs').lane).toBe('L2')
    expect(classifyFile('.GitHub/workflows/x.yml').lane).toBe('L2')
    expect(classifyFile('Package.json').lane).toBe('L2')
  })
})

describe('fail-safe cases', () => {
  it('empty diff', () => {
    const r = classify([])
    expect(r.lane).toBe('L2')
    expect(r.failSafe).toBe(true)
  })
  it('non-list input', () => {
    expect(classify(undefined).lane).toBe('L2')
    expect(classify('src/a.css').lane).toBe('L2')
  })
  it('ci:full label forces L2 (array, csv, JSON)', () => {
    expect(lane(['src/scss/a.scss'], { labels: ['bug', 'ci:full'] })).toBe('L2')
    expect(lane(['src/scss/a.scss'], { labels: 'x, CI:FULL' })).toBe('L2')
    expect(lane(['src/scss/a.scss'], { labels: '["ci:full"]' })).toBe('L2')
    expect(lane(['src/scss/a.scss'], { labels: ['other'] })).toBe('L0')
  })
  it('unreadable labels are L2', () => {
    expect(lane(['src/scss/a.scss'], { labels: '[not json' })).toBe('L2')
  })
  it('too many files', () => {
    const many = Array.from({ length: MAX_FILES + 1 }, (_, i) => `src/scss/f${i}.scss`)
    expect(lane(many)).toBe('L2')
    expect(lane(many.slice(0, MAX_FILES))).toBe('L0')
  })
  it('an internal error becomes L2 rather than throwing', () => {
    const bad = ['src/a.css']
    bad.filter = () => { throw new Error('boom') }
    expect(() => classify(bad)).not.toThrow()
    expect(classify(bad).lane).toBe('L2')
  })
})

describe('output', () => {
  it('gives a per-file reason', () => {
    const r = classify(['src/scss/a.scss', 'src/main.ts'])
    expect(r.lane).toBe('L2')
    expect(r.reasons.map((x) => x.lane)).toEqual(['L0', 'L2'])
    expect(r.reasons.every((x) => x.reason)).toBe(true)
    expect(toMarkdown(r)).toContain('Advisory')
  })
})

describe('CLI', () => {
  const run = (input, args = []) => JSON.parse(execFileSync('node', [script, '--stdin', '--json', ...args], { input, encoding: 'utf8' }))
  it('reads a newline list on stdin', () => {
    expect(run('src/scss/a.scss\nsrc/views/A.vue\n').lane).toBe('L1')
  })
  it('reads a NUL list on stdin', () => {
    expect(run('src/scss/a.scss\0docs/a.md\0').lane).toBe('L0')
  })
  it('empty stdin is L2 and exit 0', () => {
    expect(run('').lane).toBe('L2')
  })
  it('a bad base sha is L2 and exit 0', () => {
    const out = execFileSync('node', [script, '--base', 'not-a-sha', '--json'], { encoding: 'utf8' })
    expect(JSON.parse(out).lane).toBe('L2')
  })
  it('reads --labels', () => {
    expect(run('src/scss/a.scss\n', ['--labels', 'ci:full']).lane).toBe('L2')
  })
})

describe('test module import lint boundary', () => {
  const eslint = new ESLint()

  it.each([
    ['src/components/Probe.ts', "import './fixture.spec'"],
    ['src/accounts/Probe.ts', "export * from './fixture.test.ts'"],
    ['src/components/Probe.ts', "import('./fixture.test.mjs?raw')"],
    ['src/components/Probe.ts', "import(`./fixture.test.ts`)"],
    ['src/services/Probe.mjs', "require('./fixture.spec.tsx')"],
    ['src/components/Probe.vue', "<script lang=\"ts\">\nimport './fixture.spec.ts'\n</script>"]
  ])('rejects production imports in %s', async (filePath, source) => {
    const [result] = await eslint.lintText(source, { filePath })
    expect(result.messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ ruleId: 'no-restricted-syntax', severity: 2 })
    ]))
  })

  it.each([
    ['src/components/Probe.spec.ts', "import './fixture.test.ts'"],
    ['src/components/Probe.ts', "import './fixture.ts'"]
  ])('permits ordinary imports in %s', async (filePath, source) => {
    const [result] = await eslint.lintText(source, { filePath })
    expect(result.messages.some(({ ruleId }) => ruleId === 'no-restricted-syntax')).toBe(false)
  })
})
