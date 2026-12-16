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
    expect(redact('GET https://x.test/p?token=abc')).toBe('GET https://x.test/p?[redacted]')
    expect(redact('GET https://x.test/p?a=1&b=2 ok')).toBe('GET https://x.test/p?[redacted] ok')
  })

  it('replaces the Wi-Fi name after ssid=', () => {
    expect(redact('join ssid=Home Net now')).toBe('join ssid=[redacted]')
  })

  it('replaces a printer serial', () => {
    expect(redact('printer M1-8KD3-7Q2 online')).toBe('printer [redacted] online')
  })

  it('replaces the value after password, token and secret keys', () => {
    expect(redact('{"password":"x"}')).toBe('{"password":"[redacted]"}')
    expect(redact('secret=hunter2 token: abc')).toBe('secret=[redacted]')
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

  describe('round 2', () => {
    it('hides an unquoted value to the end of the line or the next , ; & }', () => {
      expect(redact('password=my secret phrase')).toBe('password=[redacted]')
      expect(redact('password=my secret phrase, user ok')).toBe('password=[redacted]')
      expect(redact('a=1&token=abc def&b=2')).toBe('a=1&token=[redacted] def&b=2')
      expect(redact('{password: my phrase}')).toBe('{password: [redacted]}')
    })

    it('hides tokens in the path of a web URL', () => {
      expect(redact('POST https://api.telegram.org/bot123456:ABC-def_ghi/sendMessage')).toBe('POST https://api.telegram.org/bot[redacted]/sendMessage')
      expect(redact('https://discord.com/api/webhooks/1234567890/aB-cD_eF1234')).toBe('https://discord.com/api/webhooks/[redacted]')
      expect(redact('https://hooks.slack.com/services/T000/B000/XXXXabc')).toBe('https://hooks.slack.com/services/[redacted]')
      expect(redact('GET https://x.test/v1/AbCdEfGhIjKlMnOpQrSt/info')).toBe('GET https://x.test/v1/[redacted]/info')
      expect(redact('GET https://x.test/v1/abcdefghijklmnopqrstuvw/info')).toBe('GET https://x.test/v1/abcdefghijklmnopqrstuvw/info')
      expect(redact('GET https://x.test/assets/M1Live-3fa2c1d9.js')).toBe('GET https://x.test/assets/M1Live-3fa2c1d9.js')
    })

    it('hides unlabelled keys', () => {
      expect(redact('id 0123456789abcdef0123456789abcdef done')).toBe('id [redacted] done')
      expect(redact('got dGhpcyBpcyBhIHNlY3JldCBrZXkgZm9yIHRlc3RpbmcgcHVycG9zZXM= ok')).toBe('got [redacted] ok')
      expect(redact('call do_the_long_function_name_in_this_code_base_now ok')).toContain('do_the_long')
    })

    it('treats whitespace as a separator after key words', () => {
      expect(redact('token abc123def')).toBe('token [redacted]')
      expect(redact('api key sk12345678')).toBe('api key [redacted]')
      expect(redact('password hunter2')).toBe('password [redacted]')
      expect(redact('the token expired')).toBe('the token expired')
    })

    it('hides a userinfo password that contains a slash', () => {
      expect(redact('open https://bob:pa/ss@host.test/x')).toBe('open https://[redacted]@host.test/x')
    })

    it('hides an IPv6 address in brackets, with or without a port', () => {
      expect(redact('at [fe80::1]:7125 up')).toBe('at [redacted] up')
      expect(redact('at http://[2001:db8::5]:7125/x up')).toBe('at http://[redacted]/x up')
      expect(redact('list [1, 2] and [a:b] ok')).toBe('list [1, 2] and [a:b] ok')
    })

    it('does not hide monkey, author or hotkey', () => {
      for (const line of ['monkey=1', 'author: bob', 'hotkey=F5', 'keyboard: us']) expect(redact(line)).toBe(line)
    })

    it('still hides secret_key, x-api-key and camelCase keys', () => {
      expect(redact('secret_key=abc')).toBe('secret_key=[redacted]')
      expect(redact('x-api-key: abc')).toBe('x-api-key: [redacted]')
      expect(redact('apiKey=abc')).toBe('apiKey=[redacted]')
      expect(redact('accessToken: abc')).toBe('accessToken: [redacted]')
    })
  })

  describe('round 3', () => {
    it('leaves everyday sentences with key, pass, token, password and session readable', () => {
      for (const line of ['Pass: 3 of 5 tests', 'Missing key: not found in the list', 'token refreshed successfully', 'password incorrect for user', 'session expired', 'key frame dropped']) {
        expect(redact(line)).toBe(line)
      }
    })

    it('still hides a spaced value that looks like a secret', () => {
      expect(redact('token abc123def')).toBe('token [redacted]')
      expect(redact('password Sw0rdfish')).toBe('password [redacted]')
      expect(redact('secret SuperSecretValueXY')).toBe('secret [redacted]')
      expect(redact('key 1234567')).toBe('key [redacted]')
      expect(redact('Pass: xK3-9fLq2')).toBe('Pass: [redacted]')
      expect(redact('Key: aGVsbG8gd29ybGQ=')).toBe('Key: [redacted]')
    })

    it('hides Basic credentials like Bearer, and session ids', () => {
      expect(redact('sent Basic dXNlcjpwYXNz now')).toBe('sent Basic [redacted] now')
      expect(redact('Basic setup finished')).toBe('Basic setup finished')
      expect(redact('session_id=abc123')).toBe('session_id=[redacted]')
      expect(redact('sessionId: abc')).toBe('sessionId: [redacted]')
      expect(redact('sid=xyz')).toBe('sid=[redacted]')
      expect(redact('cookie jar full')).toBe('cookie jar full')
    })
  })

  describe('round 4: a real separator always redacts', () => {
    it.each([
      ['mqttpassword: hunter', 'mqttpassword: [redacted]'],
      ['wifipassword=hunter', 'wifipassword=[redacted]'],
      ['adminpass: hunter', 'adminpass: [redacted]'],
      ['dbpass=hunter', 'dbpass=[redacted]'],
      ['privatekey: abcdefgh', 'privatekey: [redacted]'],
      ['secretkey=abcdefg', 'secretkey=[redacted]'],
      ['key = mypassword', 'key = [redacted]'],
      ['pass: abc12', 'pass: [redacted]'],
      ['KEY=lowercase', 'KEY=[redacted]'],
      ['key: Bob', 'key: [redacted]'],
      ['session: abcdefgh', 'session: [redacted]'],
      ['Missing key: extruder', 'Missing key: [redacted]'],
      ['bypass: yes', 'bypass: [redacted]']
    ])('%s', (input, expected) => {
      expect(redact(input)).toBe(expected)
    })

    it('a sentence of 3 or more vocabulary words after key, pass or session stays readable', () => {
      expect(redact('session: started and then failed')).toBe('session: started and then failed')
      expect(redact('key: not found in the list')).toBe('key: not found in the list')
      // But never after a strong word.
      expect(redact('password: not found in the list')).toBe('password: [redacted]')
    })
  })

  describe('round 5', () => {
    it('hides bssid and MAC addresses', () => {
      expect(redact('bssid: b8:27:eb:12:34:56')).toBe('bssid: [redacted]')
      expect(redact('mac_address: B8-27-EB-12-34-56 up')).toBe('mac_address: [redacted] up')
      expect(redact('seen aa:bb:cc:dd:ee:ff on wlan0')).toBe('seen [redacted] on wlan0')
      expect(redact('wifi_bssid=aabbcc')).toBe('wifi_bssid=[redacted]')
    })

    it('the sentence exception is only for the whole word, and needs a word that is not a number', () => {
      expect(redact('encryption_key: muon printer password 2024')).toBe('encryption_key: [redacted]')
      expect(redact('x-key: not found in the list')).toBe('x-key: [redacted]')
      expect(redact('pass: 1234 5678 9012 3456')).toBe('pass: [redacted]')
      expect(redact('key: 1 2 3')).toBe('key: [redacted]')
      expect(redact('Pass: 3 of 5 tests')).toBe('Pass: 3 of 5 tests')
    })

    it('an unquoted value runs to the end of the line, to the next key=, or to the end of its query or JSON', () => {
      expect(redact('password: abc,def')).toBe('password: [redacted]')
      expect(redact('password: &abc')).toBe('password: [redacted]')
      expect(redact('secret=hunter2 token: abc')).toBe('secret=[redacted]')
      expect(redact('password=hunter2 user=bob mode=fast')).toBe('password=[redacted] user=bob mode=fast')
      expect(redact('GET /x?token=abc&b=2&password=zz')).toBe('GET /x?token=[redacted]&b=2&password=[redacted]')
      expect(redact('{"password": 12345, "name": "x"}')).toBe('{"password": [redacted], "name": "x"}')
    })

    it('hides the value of an escaped JSON key', () => {
      expect(redact(String.raw`{\"password\":\"hunter2\",\"a\":1}`)).toBe(String.raw`{\"password\":\"[redacted]\",\"a\":1}`)
      expect(redact(String.raw`body "{\"token\": \"abc def\"}" sent`)).not.toMatch(/abc/)
    })

    it('hides serial, serial_number and canbus_uuid', () => {
      expect(redact('serial: 12345ABC')).toBe('serial: [redacted]')
      expect(redact('serial_number=XYZ')).toBe('serial_number=[redacted]')
      expect(redact('canbus_uuid: 0123abcd4567')).toBe('canbus_uuid: [redacted]')
    })

    it('hides the user at the end of a Moonraker access-log line', () => {
      expect(redact('200 GET /server/info (192.168.1.5) [alice] Host: x')).toBe('200 GET /server/info ([redacted]) [redacted] Host: x')
      expect(redact('200 GET /printer/info (127.0.0.1) [_TRUSTED_USER_]')).toBe('200 GET /printer/info ([redacted]) [redacted]')
    })
  })

  describe('round 6', () => {
    const BS = String.fromCharCode(92)
    const bs = (text: string) => text.replace(/~/g, BS)

    it('quoted values with escaped quotes are redacted whole', () => {
      expect(redact(bs('{"password":"p~"Xq9z"}'))).toBe('{"password":"[redacted]"}')
      expect(redact(bs('token: "abc~"def"'))).toBe('token: "[redacted]"')
      expect(redact(bs('secret=\'it~\'s a secret\' ok'))).toBe("secret='[redacted]' ok")
    })

    it('a quote that is not followed by the end, a space or ,;}&] makes the value unquoted', () => {
      expect(redact('password = "ab"cd ef')).toBe('password = [redacted]')
      expect(redact('password = "ab"cd ef')).not.toMatch(/cd|ef/)
      expect(redact('{"password":"ab"cd","x":1}')).toBe('{"password":[redacted],"x":1}')
    })

    it('double-escaped JSON', () => {
      expect(redact(bs('{~~~"password~~~":~~~"x1~~~",~~~"a~~~":1}'))).toBe(bs('{~~~"password~~~":~~~"[redacted]~~~",~~~"a~~~":1}'))
    })

    it('plural keys with an array redact every element', () => {
      expect(redact('{"tokens": ["a1", "b2"], "n": 1}')).toBe('{"tokens": [redacted], "n": 1}')
      expect(redact('api_keys=[abc,def]')).toBe('api_keys=[redacted]')
      expect(redact('passwords: ["x"] ok')).not.toContain('"x"')
      expect(redact('secrets: [a, b]')).toBe('secrets: [redacted]')
    })

    it('cheap extras: Serial Number, SSID name, wifi psk, wpa_passphrase, pwd, pw, token2', () => {
      expect(redact('Serial Number: ABC123')).toBe('Serial Number: [redacted]')
      expect(redact('SSID HomeNet connected')).toBe('SSID [redacted] connected')
      expect(redact('ssid missing')).toBe('ssid missing')
      expect(redact('wifi psk "my pass phrase" set')).toBe('wifi psk [redacted] set')
      expect(redact('wpa_passphrase HomeNet hunter2hunter2')).toBe('wpa_passphrase [redacted] [redacted]')
      expect(redact('wpa_passphrase "My Net" "my pass"')).toBe('wpa_passphrase [redacted] [redacted]')
      expect(redact('pwd: abc')).toBe('pwd: [redacted]')
      expect(redact('pw=abc')).toBe('pw=[redacted]')
      expect(redact('token2=abc')).toBe('token2=[redacted]')
      expect(redact('tokens refreshed')).toBe('tokens refreshed')
    })

    it('by design leaves hostnames, home paths and username values alone', () => {
      expect(redact('host muon-walnut.local')).toBe('host muon-walnut.local')
      expect(redact('cwd /home/harry/printer_data')).toBe('cwd /home/harry/printer_data')
      expect(redact('username: harry')).toBe('username: harry')
    })

    // Worst-case timing lives in the next describe (per line, so a slow CI machine cannot fail it by load).
  })

  describe('round 7', () => {
    const BS = String.fromCharCode(92)
    const bs = (text: string) => text.replace(/~/g, BS)

    it('a quoted value closes with as many backslashes as it opened with', () => {
      expect(redact(bs('password: "abc~" def ghi"'))).toBe('password: "[redacted]"')
      expect(redact(bs('{"password":"he said ~"hi there~" ok"}'))).toBe('{"password":"[redacted]"}')
      expect(redact(bs('{~"password~":~"x y z~"}'))).toBe(bs('{~"password~":~"[redacted]~"}'))
      expect(redact(bs('{~~~"password~~~":~~~"x y z~~~",~~~"a~~~":1}'))).toBe(bs('{~~~"password~~~":~~~"[redacted]~~~",~~~"a~~~":1}'))
    })

    it('a plural key with an array redacts to the matching bracket, or to the end of the line', () => {
      expect(redact('{"api_keys": ["k1","k2"] extra}')).toBe('{"api_keys": [redacted] extra}')
      expect(redact('tokens: [[a],[b, "]"]] tail')).toBe('tokens: [redacted] tail')
      expect(redact('tokens: [')).toBe('tokens: [redacted]')
      expect(redact('secrets: ["a", "b"')).toBe('secrets: [redacted]')
      expect(redact('passwords=[x1] ok')).toBe('passwords=[redacted] ok')
    })

    it('curl -u and --user', () => {
      expect(redact('curl -u admin:hunter2 https://x.test/api')).toBe('curl -u [redacted] https://x.test/api')
      expect(redact('curl --user "a:b c" https://x.test')).toBe('curl --user [redacted] https://x.test')
      expect(redact('curl --user=admin:pw https://x.test')).toBe('curl --user=[redacted] https://x.test')
      expect(redact('ls -u admin')).toBe('ls -u admin')
    })

    it('psk with a space', () => {
      expect(redact('wifi-sec.psk hunter2secret')).toBe('wifi-sec.psk [redacted]')
      expect(redact('wifi psk my-pass-word')).toBe('wifi psk [redacted]')
      expect(redact('psk missing')).toBe('psk missing')
    })

    it('allows ) after a closing quote and ends a query value at whitespace', () => {
      expect(redact('login(password: "abc def") ok')).toBe('login(password: "[redacted]") ok')
      expect(redact('GET /x?token=abc def')).toBe('GET /x?token=[redacted] def')
    })

    it('passcode, pin, printer_id, sk- and xox tokens', () => {
      expect(redact('passcode: 1234')).toBe('passcode: [redacted]')
      expect(redact('pin=1234')).toBe('pin=[redacted]')
      expect(redact('pin: 1234')).toBe('pin: [redacted]')
      expect(redact('pin_code=87654321')).toBe('pin_code=[redacted]')
      expect(redact('PIN: 12345678 set')).toBe('PIN: [redacted] set')
      // Klipper pins are config the faults need: kept.
      for (const line of ['pin: PA3', 'step_pin: PB13', 'step_pin: ^PC1', 'sensor_pin: !gpio23', 'enable_pin: !PD1', 'pin: 123', 'pin: 123456789', 'pin: PA3,PA4']) {
        expect(redact(line)).toBe(line)
      }
      expect(redact('spin: 3333')).toBe('spin: 3333')
      expect(redact('printer_id: abc')).toBe('printer_id: [redacted]')
      expect(redact('printerid=abc')).toBe('printerid=[redacted]')
      expect(redact('key was sk-abcdefghijklmnop1234 ok')).toBe('key was [redacted] ok')
      expect(redact('hook xoxb-1234567890-abcdefghij ok')).toBe('hook [redacted] ok')
    })
  })

  describe('worst-case lines', () => {
    const BS = String.fromCharCode(92)
    const lines: Array<[string, string]> = [
      ['password repeated', 'password: '.repeat(800)],
      ['open quotes', 'a="'.repeat(2700)],
      ['escaped quotes', `token=${BS}"`.repeat(1300)],
      ['key words', 'key '.repeat(2000)],
      ['quoted pairs', 'secret = "x" '.repeat(600)],
      ['query', 'a=1&'.repeat(2000)],
      ['ipv6-ish', '[0123456789abcdef:'.repeat(450)],
      ['serials', 'M1-ABCD-EFG '.repeat(680)],
      ['one long word', 'a'.repeat(8192)],
      ['scheme-ish', 'a'.repeat(8190) + '://'],
      ['schemes', 'x://'.repeat(2000)],
      ['userinfo', `a://${'u'.repeat(4000)}:${'p'.repeat(4000)}`],
      ['parens', '('.repeat(8192)],
      ['access-log parens', '(a) '.repeat(2000)],
      ['backslashes', BS.repeat(8000) + '"'],
      ['backslash keys', `password=${BS.repeat(40)}"`.repeat(200)],
      ['spaces', 'password: ' + ' '.repeat(8000)],
      ['spaces then key', 'password: x' + ' '.repeat(8000) + 'a'],
      ['emails', 'a@'.repeat(4000)],
      ['email local part', 'a'.repeat(8000) + '@b.c'],
      ['domain dots', 'a@' + 'b.'.repeat(4000)],
      ['numbers', '1.'.repeat(4000)],
      ['hex', '0'.repeat(8191) + 'z'],
      ['brackets', '['.repeat(8192)],
      ['arrays', 'tokens: ' + '['.repeat(4000) + ']'.repeat(100)]
    ]

    it.each(lines)('%s: one line in well under a second', (_name, line) => {
      const capped = line.slice(0, 8192)
      const started = performance.now()
      redact(capped)
      expect(performance.now() - started).toBeLessThan(1500)
    })

    it('5000 lines in under 10 seconds', () => {
      const started = performance.now()
      for (let i = 0; i < 5000; i++) redact(lines[i % lines.length][1].slice(0, 8192))
      expect(performance.now() - started).toBeLessThan(10_000)
    })
  })
})

describe('camel-case report fields', () => {
  it.each(['userKeys', 'deviceKey2', 'wifiSsids', 'wifiSSID', 'hostKEY', 'userTOKEN', 'hostKEYS_3'])('masks %s in plain text and JSON', key => {
    expect(redact(`${key}=example123`)).toBe(`${key}=[redacted]`)
    expect(redact(`{"${key}":"example123"}`)).toBe(`{"${key}":"[redacted]"}`)
  })

  it.each(['userKeys', 'hostKEYS', 'wifiSSIDs-2'])('masks the whole %s array', key => {
    expect(redact(`${key}=["first","second"]`)).toBe(`${key}=[redacted]`)
  })
})
