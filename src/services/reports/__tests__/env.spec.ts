import { describe, expect, it } from 'vitest'
import { parseBrowser, parseOs } from '../env'

describe('client env', () => {
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  it('parses browsers', () => {
    expect(parseBrowser(chrome)).toBe('Chrome 131')
    expect(parseBrowser(chrome + ' Edg/131.0.1')).toBe('Edge 131')
    expect(parseBrowser('Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0')).toBe('Firefox 130')
    expect(parseBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15')).toBe('Safari 17')
  })
  it('parses systems', () => {
    expect(parseOs(chrome)).toBe('Windows 10')
    expect(parseOs(chrome, 15)).toBe('Windows 11')
    expect(parseOs('Mozilla/5.0 (Linux; Android 14; Pixel 7)')).toBe('Android 14')
    expect(parseOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4_1)')).toBe('macOS 14')
    expect(parseOs('Mozilla/5.0 (X11; Ubuntu; Linux x86_64)')).toBe('Linux')
  })
})

describe('printer image', () => {
  it('reads release.flavour defensively', async () => {
    const { updateWatch } = await import('@/services/updates/watch')
    const { printerAdmin } = await import('../env')
    updateWatch.status = null
    expect(printerAdmin()).toBeUndefined()
    updateWatch.status = { release: { flavour: 'admin' } } as never
    expect(printerAdmin()).toBe(true)
    updateWatch.status = { release: { flavour: 'consumer' } } as never
    expect(printerAdmin()).toBe(false)
    updateWatch.status = { release: { flavour: 7 } } as never
    expect(printerAdmin()).toBeUndefined()
  })
})

describe('printer channel', () => {
  it('reads the top level first, then release.channel, and nothing else', async () => {
    const { updateWatch } = await import('@/services/updates/watch')
    const { printerChannel, channelFromStatus } = await import('../env')
    updateWatch.status = { channel: 'beta', release: { channel: 'dev' } } as never
    expect(await printerChannel()).toBe('beta')
    updateWatch.status = { release: { channel: 'test' } } as never
    expect(await printerChannel()).toBe('test')
    updateWatch.status = { channel: null, release: { channel: null } } as never
    expect(await printerChannel()).toBeUndefined()
    updateWatch.status = { channel: 'nightly' } as never
    expect(await printerChannel()).toBeUndefined()
    // A status that never arrived (the fetch failed).
    updateWatch.status = null
    expect(await printerChannel()).toBeUndefined()
    expect(channelFromStatus(undefined)).toBeUndefined()
    expect(channelFromStatus({ channel: 'dev' } as never)).toBe('dev')
  })
})
