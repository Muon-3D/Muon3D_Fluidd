import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import startup, { IN_THE_FIRST_FILE, missingFromFirst } from '../../../../vite.config.startup'

const ROOT = path.resolve(__dirname, '../../../..')
const chunk = (fileName: string, modules: string[], imports: string[] = []) => ({ type: 'chunk', fileName, imports, modules: Object.fromEntries(modules.map(m => [`/repo/${m}`, {}])), viteMetadata: { importedCss: new Set() } })
const bundleOf = (...chunks: ReturnType<typeof chunk>[]) => Object.fromEntries(chunks.map(c => [c.fileName, c])) as any
const PAGES = ['src/views/Printers.vue', 'src/components/printers/HomeCard.vue', 'src/components/layout/SuiteSelector.vue', 'src/components/foreign/OverviewRoute.vue', 'src/views/Overview.vue']
const PROMPT = 'src/components/common/ActionCommandPromptDialog.vue'

// Every build runs this check, so CI and a deploy both stop where one of these has moved into a file that comes later.
describe('the stop, its answer, Pause and Stop print, and the printer\'s questions are in the first file (KAN-13865)', () => {
  it('names files that exist: a renamed one must be named anew', () => {
    expect(IN_THE_FIRST_FILE.filter(file => !existsSync(path.join(ROOT, file)))).toEqual([])
  })

  it('counts the app\'s file and what it imports, by whatever name the bundler keeps it', () => {
    const [a, ...rest] = IN_THE_FIRST_FILE
    const shared = chunk('assets/shared.js', rest.map(m => `${m}?vue&type=script&lang.ts`))
    expect(missingFromFirst(bundleOf(chunk('assets/main.js', ['src/main.ts', a], ['assets/shared.js']), shared))).toEqual([])
  })

  it('names one that has a file of its own, and stops the build', () => {
    const rest = IN_THE_FIRST_FILE.filter(m => m !== PROMPT)
    const bundle = bundleOf(chunk('assets/main.js', ['src/main.ts', ...rest]), chunk('assets/late.js', [PROMPT]), chunk('assets/pages.js', PAGES))
    expect(missingFromFirst(bundle)).toEqual([PROMPT])
    const build = () => (startup() as any).transformIndexHtml.handler('<head></head><body></body>', { bundle })
    expect(build).toThrow(/first file.*ActionCommandPromptDialog/)
  })
})
