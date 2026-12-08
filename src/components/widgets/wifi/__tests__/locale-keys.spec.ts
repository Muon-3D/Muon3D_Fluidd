import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import messages from '@/locales/en.yaml'

// KAN-6404: the join dialog showed app.general.confirm.enter_password and
// app.general.btn.connect as text, because neither key was in en.yaml.

const ROOT = resolve(__dirname, '../../../../..')
const FILES = [
  'src/components/widgets/wifi/WifiManagerCard.vue',
  'src/components/widgets/wifi/HotspotManagerCard.vue',
  'src/components/widgets/wifi/PermissionRefusalNotice.vue',
  'src/components/widgets/wifi/RouteButtons.vue',
  'src/views/Wifi.vue'
]

/** What each `${...}` in a key can be: remoteWarningKind's routes. */
const PLACEHOLDERS: Record<string, string[]> = {
  kind: ['ble', 'cloud']
}

function keysIn (source: string): string[] {
  const keys = new Set<string>()
  for (const [, , key] of source.matchAll(/(['"`])(app\.[A-Za-z0-9_.${}-]+)\1/g)) {
    if (key.endsWith('.')) throw new Error(`${key} is built by concatenation: use a whole key or a \`\${...}\` this test can expand`)
    let expanded = [key]
    for (const [, name] of key.matchAll(/\$\{(\w+)\}/g)) {
      const values = PLACEHOLDERS[name]
      if (!values) throw new Error(`No values listed for \${${name}} in ${key}`)
      expanded = expanded.flatMap(k => values.map(v => k.replace(`\${${name}}`, v)))
    }
    expanded.forEach(k => keys.add(k))
  }
  return [...keys]
}

function has (key: string): boolean {
  let node: unknown = messages
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object' || !(part in node)) return false
    node = (node as Record<string, unknown>)[part]
  }
  return typeof node === 'string'
}

describe('Wi-Fi and hotspot translation keys (KAN-6404)', () => {
  it('reads keys from the two cards', () => {
    for (const file of FILES.slice(0, 2)) expect(keysIn(readFileSync(resolve(ROOT, file), 'utf8')).length).toBeGreaterThan(10)
  })

  for (const file of FILES) {
    it(`every key ${file} uses is in src/locales/en.yaml`, () => {
      const keys = keysIn(readFileSync(resolve(ROOT, file), 'utf8'))
      expect(keys.filter(k => !has(k))).toEqual([])
    })
  }

  it('finds a key that is missing', () => {
    expect(has('app.general.confirm.enter_password')).toBe(false)
    expect(has('app.general.btn.connect')).toBe(true)
    expect(() => keysIn("$t('app.wifi.modal.warning.' + x)")).toThrow(/concatenation/)
    // eslint-disable-next-line no-template-curly-in-string
    expect(keysIn('$t(`app.wifi.modal.warning.${kind}_message`)')).toEqual([
      'app.wifi.modal.warning.ble_message',
      'app.wifi.modal.warning.cloud_message'
    ])
  })
})
