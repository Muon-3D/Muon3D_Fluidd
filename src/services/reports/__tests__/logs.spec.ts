import { describe, expect, it } from 'vitest'
import { formatBytes, gzip, redactLog, tar } from '../logs'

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
})
