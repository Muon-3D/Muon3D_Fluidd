import { describe, expect, it } from 'vitest'
import { localCameraUrl, localHost } from '../address'

describe('localHost', () => {
  it.each([
    ['192.168.1.25', '192.168.1.25'],
    ['192.168.1.25:7125', '192.168.1.25:7125'],
    ['  10.0.0.5  ', '10.0.0.5'],
    ['172.16.0.5', '172.16.0.5'],
    ['172.31.255.255', '172.31.255.255'],
    ['127.0.0.1:8080', '127.0.0.1:8080'],
    ['169.254.1.2', '169.254.1.2'],
    ['http://192.168.0.9/', '192.168.0.9'],
    ['HTTP://192.168.0.9:7125/', '192.168.0.9:7125'],
    ['printer.local', 'printer.local'],
    ['my-printer-1.local', 'my-printer-1.local'],
    ['workshop.printer.local:8080', 'workshop.printer.local:8080'],
    ['PRINTER.LOCAL', 'printer.local'],
    ['localhost', 'localhost'],
    ['LOCALHOST:7125', 'localhost:7125'],
    ['[::1]', '[::1]'],
    ['[::1]:8080', '[::1]:8080'],
    ['[fd00::1]:8080', '[fd00::1]:8080'],
    ['[fe80::1]', '[fe80::1]']
  ])('accepts %s as %s', (input, expected) => {
    expect(localHost(input)).toBe(expected)
  })

  it.each([
    '8.8.8.8',
    '172.32.0.1',
    '172.15.0.1',
    '192.167.1.1',
    '11.0.0.1',
    'printer.example.com',
    'example.local.evil.com',
    'foo.local.',
    'printer_name.local',
    '-printer.local',
    'printer-.local',
    '[2600::1]'
  ])('rejects the non-local address %s', input => {
    expect(() => localHost(input)).toThrow('This printer must be on your local network. Use its local IP address or .local name.')
  })

  it.each([
    '',
    '   ',
    '192.168.1.5/path',
    '192.168.1.5@evil.example',
    '192.168.1.5?query=1',
    '192.168.1.5#frag',
    '192.168.1.5\\path',
    'my printer.local',
    '192.168.1.5 /'
  ])('rejects the malformed address %j before URL parsing', input => {
    expect(() => localHost(input)).toThrow('Use a local IP address or a .local name, with an optional port.')
  })

  it.each([
    '192.168.1.5:99999',
    '[::1',
    '256.168.1.1'
  ])('rejects the unparseable address %s', input => {
    expect(() => localHost(input)).toThrow('That is not a printer address.')
  })

  it('rejects https URLs rather than silently downgrading them', () => {
    expect(() => localHost('https://printer.local')).toThrow()
    expect(localHost('http://printer.local/')).toBe('printer.local')
  })
})

describe('localCameraUrl', () => {
  const host = '192.168.1.25:8080'

  it('resolves a relative camera path against the printer host', () => {
    expect(localCameraUrl('/webcam/?action=stream', host)).toBe('http://192.168.1.25:8080/webcam/?action=stream')
    expect(localCameraUrl('webcam/stream', host)).toBe('http://192.168.1.25:8080/webcam/stream')
  })

  it('keeps absolute http, https and rtsp URLs on local addresses', () => {
    expect(localCameraUrl('http://192.168.1.9:8080/stream', host)).toBe('http://192.168.1.9:8080/stream')
    expect(localCameraUrl('https://printer.local/stream', host)).toBe('https://printer.local/stream')
    expect(localCameraUrl('rtsp://192.168.1.9:8554/live', host)).toBe('rtsp://192.168.1.9:8554/live')
    expect(localCameraUrl('//192.168.1.9/stream', host)).toBe('http://192.168.1.9/stream')
  })

  it('returns null for a public camera address', () => {
    expect(localCameraUrl('http://camera.example/stream', host)).toBeNull()
    expect(localCameraUrl('rtsp://8.8.8.8/live', host)).toBeNull()
    expect(localCameraUrl('//camera.example/stream', host)).toBeNull()
  })

  it('returns null for non-http(s)/rtsp protocols', () => {
    for (const value of ['ftp://192.168.1.9/stream', 'javascript:alert(1)', 'data:text/html;base64,x', 'ws://192.168.1.9/stream']) {
      expect(localCameraUrl(value, host)).toBeNull()
    }
  })

  it('returns null for URLs carrying credentials', () => {
    expect(localCameraUrl('http://user:pass@192.168.1.9/stream', host)).toBeNull()
    expect(localCameraUrl('http://user@192.168.1.9/stream', host)).toBeNull()
  })

  it('returns null for empty and non-string values', () => {
    for (const value of ['', '   ', null, undefined, 42, {}, [], true]) {
      expect(localCameraUrl(value, host)).toBeNull()
    }
  })

  it('returns null for malformed URLs', () => {
    expect(localCameraUrl('http://[::1', host)).toBeNull()
    expect(localCameraUrl('http://192.168.1.9:99999/stream', host)).toBeNull()
  })
})
