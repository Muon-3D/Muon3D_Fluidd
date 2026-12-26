/**
 * @vitest-environment node
 *
 * KAN-14154: every config of the browser tests has a proxy, so that none of them reaches a network (e2e/closed.ts).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { closed } from '../../../e2e/closed'

type Use = { proxy?: { server: string } }
const E2E = resolve(__dirname, '../../../e2e')
const configs = readdirSync(E2E).filter(name => /^playwright.*\.config\.ts$/.test(name))

/** Every file of the browser tests that starts a browser by hand. */
const launching = (readdirSync(E2E, { recursive: true }) as string[])
  .filter(name => /\.(?:ts|mjs)$/.test(name) && /\b(?:chromium|webkit|firefox)\.launch(?:PersistentContext)?\(/.test(readFileSync(resolve(E2E, name), 'utf8')))

it('a browser started by hand has the proxy too', () => {
  expect(launching).toContain('global-setup.ts')
  expect(launching.filter(name => !/\.launch(?:PersistentContext)?\([^)]*proxy: closed\(/.test(readFileSync(resolve(E2E, name), 'utf8')))).toEqual([])
})

describe('the configs of the browser tests', () => {
  it('are all looked at', () => { expect(configs).toContain('playwright.config.ts') })

  it.each(configs)('%s lets nothing out', async name => {
    const { default: config } = await import(/* @vite-ignore */ resolve(E2E, name)) as { default: { use?: Use, projects?: Array<{ use?: Use }> } }
    // The engines' sites are behind a proxy of their own, which answers for them alone.
    const wanted = name === 'playwright.engines.config.ts' ? expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/) : closed().server
    for (const { use } of config.projects?.length ? config.projects : [{}]) {
      expect({ ...config.use, ...use }.proxy?.server).toEqual(wanted)
    }
  })
})

/**
 * A test may name addresses of its own (`closed('192.168.*')`): then the proxy lets them pass, and only its browser's own
 * rules keep them on this computer. Copied into a file without those rules, the same line opens the network there.
 */
describe('a test that lets addresses past the proxy', () => {
  const naming = (readdirSync(E2E, { recursive: true }) as string[])
    .filter(name => name.endsWith('.ts') && name !== 'closed.ts' && /\bclosed\(\s*[^)\s]/.test(readFileSync(resolve(E2E, name), 'utf8')))

  it('is looked at', () => { expect(naming).toContain('connections/stop-own-connection.spec.ts') })

  it.each(naming)('%s finds them on this computer, in the one browser that can', name => {
    const text = readFileSync(resolve(E2E, name), 'utf8')
    // The rules stand in the file itself, or in the one it takes them from.
    const from = /import \{[^}]*\bRESOLVER\b[^}]*\} from '(\.[^']+)'/.exec(text)?.[1]
    const rules = from ? readFileSync(resolve(E2E, name, '..', `${from}.ts`), 'utf8') : text
    expect(rules).toMatch(/--host-resolver-rules=/)
    expect(rules).toMatch(/MAP \* ~NOTFOUND/)
    expect(text).toMatch(/launchOptions: \{ args: \[RESOLVER\] \}/)
    expect(text).toMatch(/test\.skip\([^\n]*browserName[^\n]*!== 'chromium'/)
  })
})
