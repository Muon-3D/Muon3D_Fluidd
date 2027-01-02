import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * KAN-15204: what the first page downloads. Every file the app reaches from src/main.ts by static imports, and by the tags
 * in templates of components that the build imports by itself (components/common, layout and ui). What is fetched later
 * (`import()`, `import type`) is not followed.
 */
const ROOT = process.cwd()

const isFile = (path: string) => existsSync(path) && statSync(path).isFile()

function resolve (spec: string, from: string): string | null {
  let base: string
  if (spec.startsWith('@/')) base = join(ROOT, 'src', spec.slice(2))
  else if (spec.startsWith('.')) base = join(dirname(from), spec)
  else return null
  return [base, `${base}.ts`, `${base}.vue`, `${base}.js`, join(base, 'index.ts'), join(base, 'index.js')].find(isFile) ?? null
}

/** The components that a template's tag alone brings in, by name. */
const automatic = new Map<string, string>()
function look (dir: string) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const at = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') look(at)
    } else if (entry.name.endsWith('.vue')) automatic.set(entry.name.slice(0, -4), at)
  }
}
for (const dir of ['common', 'layout', 'ui']) look(join(ROOT, 'src/components', dir))

function reached (start: string): Set<string> {
  const seen = new Set<string>()
  const queue = [join(ROOT, start)]
  while (queue.length) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    if (!/\.(ts|js|vue)$/.test(file)) continue
    let code = readFileSync(file, 'utf8')
    if (file.endsWith('.vue')) {
      const template = /<template>(.*)<\/template>/s.exec(code)?.[1] ?? ''
      for (const [, tag] of template.matchAll(/<([a-z][a-z0-9]*(?:-[a-z0-9]+)+)\b/g)) {
        const found = automatic.get(tag.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(''))
        if (found) queue.push(found)
      }
      code = /<script[^>]*>(.*?)<\/script>/s.exec(code)?.[1] ?? ''
    }
    for (const [, spec] of code.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[\w$*{}\s,]*?\sfrom\s*)?['"]([^'"]+)['"]/gm)) {
      const next = resolve(spec, file)
      if (next) queue.push(next)
    }
  }
  return new Set([...seen].map(file => relative(ROOT, file).split('\\').join('/')))
}

describe('KAN-15204: what is not part of the first page', () => {
  const files = reached('src/main.ts')

  it('the walk sees what is there: the app, its bar and menus, the press of a restart and the banner to link a printer', () => {
    for (const file of [
      'src/App.vue',
      'src/components/layout/AppPageTitle.vue',
      'src/components/control/ControlActions.vue',
      'src/components/layout/QuickActionsMenu.vue',
      'src/components/layout/LinkOfferBanner.vue',
      'src/components/muon-cloud/CloudAccountMenu.vue',
      // What shows because a connection is lost or failing is here from the start: nothing could fetch it then.
      'src/components/layout/BluetoothFallbackBanner.vue',
      'src/components/muon-cloud/PrinterOpening.vue',
      'src/services/system/press.ts',
      'src/services/system/lead-later.ts'
    ]) expect(files.has(file), file).toBe(true)
  })

  it.each([
    'src/services/system/lead.ts',
    'src/components/layout/AppUserMenu.vue',
    'src/components/settings/PendingChangesDialog.vue',
    // The store and page header use only the shared settings, date range and summaries.
    'src/services/history/year.ts',
    'src/services/library/api.ts',
    'src/services/charts/model.ts',
    'src/services/console/model.ts',
    'src/services/jobs/list.ts',
    'src/services/maintenance/health.ts',
    'src/services/timelapse/model.ts',
    'src/services/console/settings.ts',
    'src/services/settings/general-page.ts',
    'src/services/maintenance/live-probe.ts'
  ])('%s is fetched when it is used', file => {
    expect(existsSync(join(ROOT, file))).toBe(true)
    expect(files.has(file)).toBe(false)
  })

  // What a person types into, presses Enter in, or what takes the focus is there as it opens: keys typed at once are its.
  it('the dialogs that are typed into or take the focus are there from the start', () => {
    for (const file of [
      'src/components/muon-cloud/LinkPrinterDialog.vue',
      'src/components/settings/auth/UserPasswordDialog.vue'
    ]) expect(files.has(file), file).toBe(true)
    const list = reached('src/views/Printers.vue')
    for (const file of [
      'src/components/muon-cloud/LinkPrinterDialog.vue',
      'src/components/muon-cloud/CloudAccountDialog.vue'
    ]) expect(list.has(file), file).toBe(true)
  })

  it('the list of printers does not bring the dialog that only shows and asks', () => {
    const list = reached('src/views/Printers.vue')
    expect(list.has('src/components/printers/PrintersHeader.vue')).toBe(true)
    expect(list.has('src/components/muon-access/AccessRequestDialog.vue')).toBe(false)
  })
})
