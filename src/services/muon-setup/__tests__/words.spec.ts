import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import first from '@/locales/en.yaml'
import stage from '@/locales/setup-stage/en.yaml'
import codePage from '@/locales/setup-code/en.yaml'
import nearby from '@/locales/setup-parts/nearby.yaml'

/** All of them: the ones every page loads first, and the ones the page behind the printer's code brings itself. */
const messages = { app: { muon: { setup: { ...(first as any).app.muon.setup, ...(stage as any).app.muon.setup, ...(nearby as any).app.muon.setup, ...(codePage as any).app.muon.setup } } } }

/** Every sentence of set-up is there, and none lies about that no page says any more. */
const FOLDERS = ['src/components/muon-setup', 'src/components/muon-ble', 'src/services/muon-setup', 'src/services/wifi', 'src/views', 'src/components/widgets/wifi', 'src/components/printers', 'src/services/printers-page']
const source = FOLDERS.flatMap(folder => readdirSync(folder).filter(f => /\.(vue|ts)$/.test(f)).map(f => readFileSync(join(folder, f), 'utf8'))).join('\n')

const leaves = (node: unknown, path = ''): string[] => typeof node === 'string'
  ? [path]
  : Object.entries(node as object).flatMap(([key, value]) => leaves(value, path ? `${path}.${key}` : key))
const words = leaves((messages as any).app.muon.setup)

/** `gate.${kind}.title` stands for each kind. */
const used = [...source.matchAll(/app\.muon\.setup\.([\w.${}]+?)['"`]/g)].map(m => new RegExp(`^${m[1].split(/\$\{[^}]*\}/).map(part => part.replace(/\./g, '\\.')).join('\\w+')}$`))

describe('the words of set-up', () => {
  it('tells the waiting device when it goes on by itself', () => {
    const setup = (stage as any).app.muon.stage
    expect(setup.elsewhere.free).toContain('about a minute')
    expect(setup.gate.held.body).toContain('about a minute')
    expect(setup.gate.held.body).toContain('this page goes on by itself')
  })

  it('asks for Start where the page does not go on by itself', () => {
    const { start, start_yes: yes } = (messages as any).app.muon.setup.elsewhere
    expect(start).toContain("It's free again in about a minute. Then press Start.")
    expect(yes).toContain("It's free again in about a minute. Then press Start and say yes at the printer.")
    for (const line of [start, yes]) expect(line).not.toContain('by itself')
  })

  it('every key a page asks for is in en.yaml', () => {
    const missing = [...source.matchAll(/['"`]app\.muon\.setup\.([\w.]+)['"`]/g)].map(m => m[1]).filter(key => !words.includes(key))
    expect([...new Set(missing)]).toEqual([])
  })

  it('the words of the page behind the code are not in the file every page loads first', () => {
    expect((first as any).app.muon.setup).not.toHaveProperty('scan')
    expect(Object.keys((codePage as any).app.muon.setup)).toEqual(['scan'])
  })

  it('every sentence in en.yaml is said somewhere', () => {
    expect(words.filter(key => !used.some(pattern => pattern.test(key)))).toEqual([])
  })

  it('the printer\'s screen is never touched: it has a knob', () => {
    const all = words.map(key => key.split('.').reduce((node: any, part) => node[part], (messages as any).app.muon.setup)).join('\n')
    expect(all).not.toMatch(/\btap(ped|s)?\b|touchscreen/i)
  })
})
