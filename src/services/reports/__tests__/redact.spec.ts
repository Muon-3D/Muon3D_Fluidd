import { describe, expect, it } from 'vitest'
import { redact } from '../redact'

describe('redact', () => {
  it('replaces an email', () => {
    expect(redact('sign in failed for jack@example.test today')).toBe('sign in failed for [redacted] today')
  })

  it('replaces a JWT', () => {
    expect(redact('token eyJhbGciOi.eyJzdWIiOiIx.c2ln here')).not.toContain('eyJ')
    expect(redact('got eyJhbGciOi.eyJzdWIiOiIx.c2ln here')).toBe('got [redacted] here')
  })

  it('replaces the word after Bearer', () => {
    expect(redact('Authorization: Bearer abc123')).toBe('Authorization: Bearer [redacted]')
  })

  it('replaces IPv4 and IPv6 addresses', () => {
    expect(redact('printer at 192.168.1.20 answered')).toBe('printer at [redacted] answered')
    expect(redact('link fe80::1 up')).toBe('link [redacted] up')
    expect(redact('http at 10.0.0.5:7125')).toBe('http at [redacted]')
  })

  it('keeps a version number that is not an address', () => {
    expect(redact('Control 3.1.2 build 1.2.3.4567')).toBe('Control 3.1.2 build 1.2.3.4567')
  })

  it('removes a URL query and keeps the path', () => {
    expect(redact('GET https://x.test/p?token=abc ok')).toBe('GET https://x.test/p?[redacted] ok')
    expect(redact('GET https://x.test/p?a=1&b=2 ok')).toBe('GET https://x.test/p?[redacted] ok')
  })

  it('replaces the Wi-Fi name after ssid=', () => {
    expect(redact('join ssid=HomeNet now')).toBe('join ssid=[redacted] now')
  })

  it('replaces a printer serial', () => {
    expect(redact('printer M1-8KD3-7Q2 online')).toBe('printer [redacted] online')
  })

  it('replaces the value after password, token and secret keys', () => {
    expect(redact('{"password":"x"}')).toBe('{"password":"[redacted]"}')
    expect(redact('secret=hunter2 token: abc')).toBe('secret=[redacted] token: [redacted]')
  })

  it('leaves an ordinary line alone', () => {
    expect(redact('preview: layer 212 / 330')).toBe('preview: layer 212 / 330')
  })

  it('does not redact twice', () => {
    const once = redact('password=abc jack@example.test')
    expect(redact(once)).toBe(once)
  })
})
