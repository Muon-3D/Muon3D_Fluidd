/**
 * KAN-14819: the product is called Print. This reads every string and every piece of markup a person can be shown,
 * and fails on the earlier names ("Control", and "Fluidd" from upstream) outside the places listed here.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import ts from 'typescript'
import VueI18n from 'vue-i18n'
import i18n, { loadLocaleMessagesAsync } from '@/plugins/i18n'
import { PRODUCT, PRODUCT_FULL } from '../product-name'
import list from '../muon-products.json'

const root = resolve(__dirname, '../../../..')
const OLD = /\b(Control|CONTROL|Fluidd)\b/
/** In a language file the name can carry an ending (Controlban, Control에서). Controlla and Controleren are words of their own. */
const WITH_ENDING = /\bControl(?![a-z]*(?:la|er|eer|eren|e)\b)/

/** Whole files that may say it. */
const FILES: Record<string, string> = {
  'src/views/Control.vue': "the printer's page of that name (move, heat)",
  'src/services/library/promise-2026-10-13.ts': 'words people agreed to: published text, never edited'
}

/** Single places: the file, and the whole string or markup line. */
const PLACES: Array<[file: string, says: string, why: string]> = [
  // The printer's page of that name.
  ['src/router/index.ts', 'Control', 'the route of the page'],
  ['src/router/printerSections.ts', 'Control', 'the page in the menu'],
  ['src/services/layout/layout-access.ts', 'Control', 'the page'],
  ['src/components/common/KeyboardShortcutsDialog.vue', 'Control', 'the page'],
  ['src/components/settings/ToolheadSettings.vue', "<span>The buttons in Control's Move tile.</span>", 'the page'],
  ['src/components/settings/macros/MacroPanel.vue', "<p>The printer's commands: which show on Overview and Control, in which section, and what they're called</p>", 'the page'],
  ['src/components/settings/macros/QuickCommandPicker.vue', '<p>Tick the ones Overview and Control show. The last one you tick comes first. Print controls (start, pause, resume, cancel) keep their own buttons on the print, so they are not offered here.</p>', 'the page'],
  ['src/services/settings/general-page.ts', 'Quick commands on Overview and Control', 'the page'],
  ['src/services/settings/sections.ts', "How Control's move pad, extrude buttons and quick commands behave", 'the page'],
  ['src/services/console/model.ts', 'The printer needs to home before it can move. Press Home all on Control.', 'the page'],
  ['src/services/console/model.ts', 'Home the printer first: Home all on Control, or G28.', 'the page'],
  ['src/services/control/preferences.ts', 'Unsupported Control preferences.', "the page's saved layout"],
  // Not the product.
  ['src/accounts/services/token-axes.ts', 'Control', 'the permission to control printers'],
  ['src/services/control/stop-socket.ts', 'Control', "the stop connection's name to Moonraker, no person reads it"],
  ['src/util/fluidd-content.ts', 'Fluidd', 'a mark inside backup files'],
  ['public/licences.html', '<h2>Fluidd</h2>', 'the licence of the project this is based on'],
  ['public/licences.html', '<p>Muon3D Print is based on <a href="https://github.com/fluidd-core/fluidd">Fluidd</a>,', 'the licence'],
  ['public/licences.html', 'copyright the Fluidd contributors, also licensed under the GNU GPL version 3.</p>', 'the licence']
]

function walk (dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (['__tests__', 'node_modules', 'dev', 'vendor'].includes(name)) return []
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

/** Every string a script holds, but for the names of modules it loads. */
function strings (source: string): string[] {
  const found: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) return
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) found.push(node.text)
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true))
  return found
}

const markup = (source: string) => source.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '').split('\n').map(line => line.trim())

/** What of a file can reach a screen. */
function readable (path: string): string[] {
  const source = readFileSync(path, 'utf8')
  if (path.endsWith('.ts') || path.endsWith('.tsx') || path.endsWith('.json')) return strings(path.endsWith('.json') ? `(${source})` : source)
  if (path.endsWith('.html')) return markup(source.replace(/^\s*\/\/.*$/gm, ''))
  const script = source.match(/<script[^>]*>([\s\S]*)<\/script>/)?.[1] ?? ''
  const template = source.match(/<template>([\s\S]*)<\/template>/)?.[1] ?? ''
  return [...strings(script), ...markup(template)]
}

const files = [
  ...walk(join(root, 'src')).filter(p => /\.(ts|tsx|vue|json)$/.test(p) && !p.includes('/locales/')),
  ...walk(join(root, 'public')).filter(p => p.endsWith('.html')),
  join(root, 'index.html'),
  join(root, 'accounts.html')
]

const leaves = (value: unknown): string[] => typeof value === 'string'
  ? [value]
  : Object.values(value as Record<string, unknown> ?? {}).flatMap(leaves)

describe('the product name', () => {
  it('is Print, and Muon3D Print in a sentence', () => {
    expect([PRODUCT, PRODUCT_FULL]).toEqual(['Print', 'Muon3D Print'])
  })

  it('is the one the shared header lists', () => {
    expect(list.products.find(p => p.id === 'control')?.name).toBe(PRODUCT)
  })

  it('the earlier name is nowhere a person reads, but for the places listed', () => {
    const used = new Set<number>()
    const stray: string[] = []
    for (const path of files) {
      const file = relative(root, path)
      if (FILES[file]) continue
      for (const said of readable(path).filter(text => OLD.test(text))) {
        const at = PLACES.findIndex(([f, says]) => f === file && says === said)
        if (at < 0) stray.push(`${file}: ${said}`)
        else used.add(at)
      }
    }
    expect(stray).toEqual([])
    // A place that no longer says it is taken off the list.
    expect(PLACES.filter((_, at) => !used.has(at))).toEqual([])
  })

  it('no language file says the earlier name: they name the product as @:(app.product)', () => {
    const locales = Object.entries(import.meta.glob<object>('@/locales/**/*.yaml', { import: 'default', eager: true }))
    expect(locales.length).toBeGreaterThan(40)
    const stray = locales.flatMap(([path, words]) => leaves(words)
      .filter(text => OLD.test(text) || WITH_ENDING.test(text) || text.includes('Muon3D Print'))
      .map(text => `${path}: ${text}`))
      // app.product itself: plugins/i18n.ts writes it into the English words.
      .filter(text => text !== '/src/locales/en.yaml: Muon3D Print')
    expect(stray).toEqual([])
  })

  it('a language shows the name in its words, English and another', async () => {
    expect(i18n).toBeInstanceOf(VueI18n)
    expect(i18n.t('app.home_card_menu.remove')).toBe('Remove from Muon3D Print')
    expect(i18n.t('app.general.msg.fluidd_settings_backup_failed')).toBe("Muon3D Print's settings couldn't be backed up.")
    await loadLocaleMessagesAsync('de')
    expect(i18n.t('app.general.msg.offline_ready')).toBe('Muon3D Print ist jetzt bereit, offline zu arbeiten.')
    await loadLocaleMessagesAsync('en')
  })
})
