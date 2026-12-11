import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { classify, classifyFile, toMarkdown, MAX_FILES } from './classify.mjs'

const lane = (files, opts) => classify(files, opts).lane
const script = resolve(process.cwd(), 'ci', 'classify.mjs')

describe('L0 (style / copy / assets / docs)', () => {
  it.each([
    'src/scss/buttons.scss',
    'src/components/foo/style.css',
    'src/accounts/styles/x.sass',
    'src/assets/logo.svg',
    'src/assets/fonts/a.woff2',
    'public/img/hero.png',
    'public/fonts/a.woff2',
    'src/locales/de.yaml',
    'README.md',
    'CHANGELOG.md',
    'docs/faq.md',
    'docs/assets/images/a.png'
  ])('%s is L0', (f) => {
    expect(classifyFile(f).lane).toBe('L0')
  })

  it('a mix of L0 files stays L0', () => {
    expect(lane(['src/scss/a.scss', 'src/locales/en.yaml', 'docs/x.md'])).toBe('L0')
  })
})

describe('L1 (UI component / view logic)', () => {
  it.each([
    'src/components/layout/AppBar.vue',
    'src/components/printers/helper.ts',
    'src/components/share/ShareCard.vue',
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
    'e2e/control/foo.spec.ts',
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
