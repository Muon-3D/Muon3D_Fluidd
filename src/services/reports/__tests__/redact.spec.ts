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
    expect(redact('sent Bearer abc123 to the server')).toBe('sent Bearer [redacted] to the server')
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

  it.each([
    ['secret_key=abc123', 'secret_key=[redacted]'],
    ['api_key: abc123', 'api_key: [redacted]'],
    ['apikey=abc123', 'apikey=[redacted]'],
    ['access_key=AKIA123', 'access_key=[redacted]'],
    ['x-api-key: abc123', 'x-api-key: [redacted]'],
    ['wifi_psk=hunter2', 'wifi_psk=[redacted]'],
    ['psk="my wifi pass"', 'psk="[redacted]"'],
    ['passphrase=correcthorse', 'passphrase=[redacted]'],
    ['passwd=abc', 'passwd=[redacted]'],
    ['credentials: abc', 'credentials: [redacted]']
  ])('replaces the value of a key-like name: %s', (input, expected) => {
    expect(redact(input)).toBe(expected)
  })

  it('replaces the whole Authorization, Cookie and Set-Cookie values', () => {
    expect(redact('Authorization: Basic dXNlcjpwdw==')).toBe('Authorization: [redacted]')
    expect(redact('Authorization: Bearer abc123')).toBe('Authorization: [redacted]')
    expect(redact('Cookie: sid=abc; theme=dark')).toBe('Cookie: [redacted]')
    expect(redact('Set-Cookie: sid=abc; Path=/; HttpOnly')).toBe('Set-Cookie: [redacted]')
  })

  it('replaces URL userinfo', () => {
    expect(redact('fetch https://u:pw@host.test/x failed')).toBe('fetch https://[redacted]@host.test/x failed')
  })

  it('replaces the tokens in a non-web URL', () => {
    expect(redact('notify tgram://123456:ABCdef-ghi/987654/ ok')).toBe('notify tgram://[redacted] ok')
    expect(redact('GET https://x.test/path ok')).toBe('GET https://x.test/path ok')
  })

  it('leaves an ordinary line alone', () => {
    expect(redact('preview: layer 212 / 330')).toBe('preview: layer 212 / 330')
  })

  it('does not redact twice', () => {
    const once = redact('password=abc jack@example.test')
    expect(redact(once)).toBe(once)
  })
})
