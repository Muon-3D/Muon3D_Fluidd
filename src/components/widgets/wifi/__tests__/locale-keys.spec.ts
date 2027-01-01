import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import messages from '@/locales/en.yaml'
import settings from '@/locales/wifi/en.yaml'
import { keyField } from '../keyField'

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

function has (key: string, node: unknown = messages): boolean {
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object' || !(part in node)) return false
    node = (node as Record<string, unknown>)[part]
  }
  return typeof node === 'string'
}

describe('Wi-Fi and hotspot translation keys (KAN-6404)', () => {
  it('keeps the shared key labels at startup and the settings messages with the cards', () => {
    const wifi = (messages as any).app.wifi
    expect(wifi.key).toBe('Wi-Fi key')
    expect(wifi.key_for).toBe('Wi-Fi key for {ssid}')
    expect(wifi.key_hint).toBe('The password of your Wi-Fi.')
    expect(wifi).not.toHaveProperty('modal')
  })

  it('has no field for a network name that a phone may correct', () => {
    for (const file of FILES.slice(0, 2)) {
      const fields = readFileSync(resolve(ROOT, file), 'utf8').match(/<v-text-field[^>]*label="(?:Network name|Name \(SSID\))"[^>]*>/g)
      expect(fields).toHaveLength(1)
      for (const off of ['autocomplete="off"', 'autocapitalize="none"', 'autocorrect="off"', 'spellcheck="false"']) expect(fields![0]).toContain(off)
    }
  })

  it('reads keys from the two cards', () => {
    for (const file of FILES.slice(0, 2)) expect(keysIn(readFileSync(resolve(ROOT, file), 'utf8')).length).toBeGreaterThan(10)
  })

  for (const file of FILES) {
    it(`every key ${file} uses has an English translation`, () => {
      const keys = keysIn(readFileSync(resolve(ROOT, file), 'utf8'))
      expect(keys.filter(k => !has(k) && !has(k, settings))).toEqual([])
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

// Both the visible and spoken names affect Safari's account autofill.
const passwordWords: Record<string, RegExp> = {
  af: /wagwoord/i,
  ar: /كلمة المرور|كلمة السر/,
  cs: /heslo/i,
  de: /passwort|kennwort/i,
  en: /password|passcode/i,
  es: /contraseña/i,
  fr: /mot de passe/i,
  hu: /jelszó/i,
  it: /password|parola d'ordine/i,
  ja: /パスワード|パスコード/,
  ko: /비밀번호|암호/,
  nl: /wachtwoord/i,
  pl: /hasło/i,
  pt: /palavra[ -]passe|senha/i,
  pt_BR: /senha|palavra[ -]passe/i,
  ru: /пароль/i,
  sl: /geslo/i,
  tr: /şifre|parola/i,
  uk: /пароль/i,
  'zh-CN': /密码|口令/,
  'zh-HK': /密碼|口令/
}

describe('Wi-Fi key labels', () => {
  it('leaves the network name on the row if it would trigger autofill', () => {
    expect(keyField(false, 'GuestPass')).toMatchObject({ label: 'Wi-Fi key', 'aria-label': 'Wi-Fi key, hidden' })
  })

  const locales = import.meta.glob<{ app: { wifi: { key: string, key_for: string } } }>('@/locales/*.yaml', { eager: true, import: 'default' })
  for (const [path, messages] of Object.entries(locales)) {
    const locale = path.split('/').pop()!.split('.')[0]
    it(`uses neutral field names in ${locale}`, () => {
      const words = passwordWords[locale]
      expect(words).toBeDefined()
      const { key, key_for: forNetwork } = messages.app.wifi
      expect(forNetwork).toContain('{ssid}')
      for (const label of [key, forNetwork]) {
        expect(label).toMatch(/\S/)
        expect(label).not.toMatch(/pass/i)
        expect(label).not.toMatch(words)
      }
    })
  }
})
