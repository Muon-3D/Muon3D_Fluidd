import { beforeEach, describe, expect, it, vi } from 'vitest'
import { httpClientActions } from '@/api/httpClientActions'
import { buildBundle, formatBytes, gzip, LOG_LINE_MAX, logsSize, redactLog, tar } from '../logs'

vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { defaults: { baseURL: '' }, get: vi.fn() } }))

const printer = { id: 'p1', name: 'Boxwood', apiUrl: 'http://printer-a:7125' }

describe('logs bundle', () => {
  it('writes a tar with a valid header checksum and padded data', () => {
    const data = new TextEncoder().encode('hello')
    const out = tar([{ name: 'klippy.log', data }], 1_700_000_000)
    expect(out.length).toBe(512 + 512 + 1024)
    expect(new TextDecoder().decode(out.slice(0, 10))).toBe('klippy.log')
    expect(new TextDecoder().decode(out.slice(512, 517))).toBe('hello')
    const header = out.slice(0, 512)
    const stored = parseInt(new TextDecoder().decode(header.slice(148, 154)), 8)
    const blank = header.slice()
    blank.fill(0x20, 148, 156)
    expect(blank.reduce((n, b) => n + b, 0)).toBe(stored)
    expect(parseInt(new TextDecoder().decode(header.slice(124, 135)), 8)).toBe(5)
  })

  it('gzips', async () => {
    const gz = await gzip(new TextEncoder().encode('a'.repeat(1000)))
    expect(gz[0]).toBe(0x1f)
    expect(gz[1]).toBe(0x8b)
    expect(gz.length).toBeLessThan(100)
  })

  it('redacts line by line and drops a partial first line', () => {
    expect(redactLog('rtial line\nmail jack@example.test\nok', true)).toBe('mail [redacted]\nok')
    expect(redactLog('mail jack@example.test', false)).toBe('mail [redacted]')
  })

  it('formats sizes', () => {
    expect(formatBytes(2 * 1024 * 1024 + 100)).toBe('2 MB')
    expect(formatBytes(300 * 1024)).toBe('300 KB')
  })

  describe('which printer is asked', () => {
    beforeEach(() => { vi.mocked(httpClientActions.get).mockReset() })

    it('fetches from the printer given, with its address as baseURL', async () => {
      httpClientActions.defaults.baseURL = 'http://printer-a:7125/'
      const get = vi.mocked(httpClientActions.get).mockResolvedValue({ status: 200, data: new TextEncoder().encode('ok').buffer })
      const bundle = await buildBundle(printer)
      expect(bundle?.logsFailed).toBe(false)
      expect(get).toHaveBeenCalledTimes(2)
      for (const call of get.mock.calls) expect(call[1]).toMatchObject({ baseURL: 'http://printer-a:7125' })
    })

    it('refuses when it is not the printer Control is connected to', async () => {
      httpClientActions.defaults.baseURL = 'http://printer-b:7125'
      const get = vi.spyOn(httpClientActions, 'get')
      const bundle = await buildBundle(printer)
      expect(get).not.toHaveBeenCalled()
      expect(bundle?.logsFailed).toBe(true)
      expect(await logsSize(printer, null)).toBeNull()
    })
  })

  it('cuts a log line at 8 KB before redacting it', () => {
    const out = redactLog(`${'x'.repeat(20_000)} password=hunter2\nok`, false)
    expect(out.split('\n')[0].length).toBe(LOG_LINE_MAX)
    expect(out.split('\n')[1]).toBe('ok')
  })

  it('drops the partial word at the 8 KB cut before redacting', () => {
    const line = `${'x '.repeat(4090)}password=hunter2hunter2`
    const out = redactLog(line, false)
    expect(out.length).toBeLessThanOrEqual(LOG_LINE_MAX)
    expect(out).not.toMatch(/password|hunter/)
    expect(out.endsWith('x')).toBe(true)
  })
})
