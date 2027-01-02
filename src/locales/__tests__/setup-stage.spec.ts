import englishWords from '../setup-parts/english'
import { describe, expect, it } from 'vitest'
import { SupportedLocales } from '@/globals'

const locales = import.meta.glob('../*.yaml')
const stages = import.meta.glob('../setup-stage/*.yaml', { eager: true, import: 'default' })

function signature (node: unknown, path = ''): Record<string, string[]> {
  if (typeof node === 'string') {
    expect(node.trim(), path).not.toBe('')
    return { [path]: (node.match(/\{[^{}]+\}/g) ?? []).sort() }
  }
  return Object.assign({}, ...Object.entries(node as object).map(([key, value]) => signature(value, path + '.' + key)))
}

describe('set-up translations', () => {
  const english = signature({ app: { muon: { stage: (englishWords as any).app.muon.stage } } })
  const codes = new Set([...SupportedLocales.map(locale => locale.code), ...Object.keys(locales).map(path => path.slice(3, -5))])
  codes.delete('en')
  it.each([...codes])('uses the English keys and placeholders in %s', code => {
    const messages = stages[`../setup-stage/${code}.yaml`]
    expect(messages).toBeDefined()
    expect(signature(messages)).toEqual(english)
  })
})

it('adds stage messages after loading a language and keeps the Wi-Fi field intact', async () => {
  const { default: i18n, loadLocaleMessagesAsync } = await import('@/plugins/i18n')
  const { loadStageWords } = await import('@/components/muon-setup/stage-translations')
  await loadLocaleMessagesAsync('de')
  const label = i18n.t('app.wifi.key_for', { ssid: 'Wi-Fi' })
  await loadStageWords('de')
  expect(i18n.t('app.muon.stage.start.title')).toBe('Finde deinen M1')
  expect(i18n.t('app.wifi.key_for', { ssid: 'Wi-Fi' })).toBe(label)
  await loadLocaleMessagesAsync('en')
})
