import { afterEach, expect, it, vi } from 'vitest'
import { SupportedLocales } from '@/globals'

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetModules()
})

it('uses the bundled English messages without scheduling a second installation', async () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en'])
  const { default: VueI18n } = await import('vue-i18n')
  const install = vi.spyOn(VueI18n.prototype, 'setLocaleMessage')
  const { default: i18n, loadLocaleMessagesAsync } = await import('../i18n')
  await loadLocaleMessagesAsync('en')
  expect(i18n.t('app.general.btn.save')).toBe('Save')
  expect(install.mock.calls.filter(([locale]) => locale === 'en')).toHaveLength(1)
  const { I18nLocales } = await import('@/dynamicImports')
  expect(I18nLocales).not.toHaveProperty('en')
  for (const { code } of SupportedLocales) {
    if (code !== 'en') expect(I18nLocales[code]).toBeTypeOf('function')
  }
})

it('loads the browser language on first use and can switch back to the fallback', async () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de'])
  const { default: i18n, loadLocaleMessagesAsync } = await import('../i18n')
  await vi.waitFor(() => expect(i18n.t('app.general.btn.save')).toBe('Speichern'))
  expect(await loadLocaleMessagesAsync('en')).toBe('en')
  expect(i18n.t('app.general.btn.save')).toBe('Save')
  expect(await loadLocaleMessagesAsync('pt_BR')).toBe('pt_BR')
  expect(await loadLocaleMessagesAsync('missing')).toBe('pt_BR')
})

it('installs a lazy language only once for concurrent callers', async () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en'])
  const { default: i18n, loadLocaleMessagesAsync } = await import('../i18n')
  const install = vi.spyOn(i18n, 'setLocaleMessage')
  await Promise.all([loadLocaleMessagesAsync('fr'), loadLocaleMessagesAsync('fr')])
  expect(install.mock.calls.filter(([locale]) => locale === 'fr')).toHaveLength(1)
  expect(i18n.locale).toBe('fr')
})

it('shares an in-flight download and keeps a later selection when it finishes', async () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en'])
  let answer!: (messages: object) => void
  const pending = new Promise<object>(resolve => { answer = resolve })
  const download = vi.fn(() => pending)
  vi.doMock('@/dynamicImports', () => ({ I18nLocales: { de: download } }))
  try {
    const { default: i18n, loadLocaleMessagesAsync } = await import('../i18n')
    const one = loadLocaleMessagesAsync('de')
    const two = loadLocaleMessagesAsync('de')
    await loadLocaleMessagesAsync('en')
    answer({ test: 'ok' })
    await Promise.all([one, two])
    expect(i18n.locale).toBe('en')
    expect(download).toHaveBeenCalledOnce()
    await loadLocaleMessagesAsync('de')
    expect(i18n.t('test')).toBe('ok')
    expect(download).toHaveBeenCalledOnce()
  } finally {
    vi.doUnmock('@/dynamicImports')
  }
})

it('retries a failed language download on the next selection', async () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en'])
  const download = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ test: 'ok' })
  vi.doMock('@/dynamicImports', () => ({ I18nLocales: { de: download } }))
  try {
    const { loadLocaleMessagesAsync } = await import('../i18n')
    expect(await loadLocaleMessagesAsync('de')).toBe('en')
    expect(await loadLocaleMessagesAsync('de')).toBe('de')
    expect(download).toHaveBeenCalledTimes(2)
  } finally {
    vi.doUnmock('@/dynamicImports')
  }
})

it.each(['first', 'last'])('uses the latest successful language when the newer download fails %s', async order => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en'])
  let succeed!: (messages: object) => void
  let fail!: (error: Error) => void
  const de = () => new Promise<object>(resolve => { succeed = resolve })
  const fr = () => new Promise<object>((_resolve, reject) => { fail = reject })
  vi.doMock('@/dynamicImports', () => ({ I18nLocales: { de, fr } }))
  try {
    const { default: i18n, loadLocaleMessagesAsync } = await import('../i18n')
    const earlier = loadLocaleMessagesAsync('de')
    const later = loadLocaleMessagesAsync('fr')
    if (order === 'first') {
      fail(new Error('offline'))
      await later
      succeed({ test: 'ok' })
    } else {
      succeed({ test: 'ok' })
      await earlier
      fail(new Error('offline'))
    }
    await Promise.all([earlier, later])
    expect(i18n.locale).toBe('de')
    expect(i18n.t('test')).toBe('ok')
  } finally {
    vi.doUnmock('@/dynamicImports')
  }
})
