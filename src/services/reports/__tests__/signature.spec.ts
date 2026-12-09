import { describe, expect, it } from 'vitest'
import { autoSignature, errorKind, recoveryReport, signatureOf, topFrameFile } from '../signature'

const webgl = Object.assign(new Error('WebGL: CONTEXT_LOST_WEBGL'), {
  stack: 'Error: WebGL: CONTEXT_LOST_WEBGL\n    at PrintPreview.render (http://localhost/src/components/preview.ts:418:11)'
})

describe('signatureOf', () => {
  it('names the area, the human message and the file', () => {
    const { signature, error } = signatureOf('PrintPreview', webgl)
    expect(signature).toBe('PrintPreview: WebGL context lost @ preview.ts')
    expect(error).toContain('Error: WebGL: CONTEXT_LOST_WEBGL')
    expect(error).toContain('at PrintPreview.render')
  })

  it('replaces digits with N and uses unknown with no frame of ours', () => {
    const err = Object.assign(new Error('layer 212 failed'), { stack: 'Error: x\n    at foo (http://localhost/node_modules/a.js:1:1)' })
    expect(signatureOf('Camera', err).signature).toBe('Camera: layer NNN failed @ unknown')
  })

  it('drops the content hash of a production chunk', () => {
    expect(topFrameFile('Error\n    at r (https://control.muon3d.com/assets/M1Live-3fa2c1d9.js:1:2345)')).toBe('M1Live.js')
  })

  it('cuts the error to 2000 characters and the signature to 256', () => {
    const { signature, error } = signatureOf('A', new Error('x'.repeat(5000)))
    expect(error.length).toBeLessThanOrEqual(2000)
    expect(signature.length).toBeLessThanOrEqual(256)
  })

  it('redacts the error', () => {
    expect(signatureOf('A', new Error('failed for jack@example.test')).error).toContain('[redacted]')
  })

  it('names a recovery incident', () => {
    expect(recoveryReport('klippy_error_mcu', "MCU 'mcu' shutdown: Timer too close").signature)
      .toBe("Recovery: klippy_error_mcu @ MCU 'mcu' shutdown: Timer too close")
  })
})

describe('signature privacy', () => {
  const sigOf = (message: string) => signatureOf('A', new Error(message)).signature

  it('replaces quoted text, file names and paths with placeholders', () => {
    expect(sigOf('Cannot open "My Secret Part v2.gcode" now')).not.toMatch(/Secret|gcode/)
    expect(sigOf('Cannot open benchy_final.gcode now')).toBe('A: Cannot open <file> now @ unknown')
    expect(sigOf('Failed to load /home/jack/printer_data/gcodes/x.3mf')).toBe('A: Failed to load <file> @ unknown')
    expect(sigOf(String.raw`read C:\Users\jack\part ok`)).toContain('<path>')
    expect(sigOf("name 'Jack's printer' invalid")).not.toContain('Jack')
  })

  it('does the same for a recovery message', () => {
    expect(recoveryReport('klippy_error', 'Unable to open secret_part.gcode').signature).not.toMatch(/secret|gcode/)
  })
})

describe('signature privacy, round 2', () => {
  it('scrubs curly and guillemet quotes', () => {
    const sig = signatureOf('A', new Error('bad \u201cBob\u2019s Part\u201d and \u2018Secret One\u2019 and \u00abLe Nom\u00bb')).signature
    expect(sig).not.toMatch(/Bob|Secret|Nom/)
  })

  it('an automatic event keeps the error name and words of the fixed vocabulary only', () => {
    const err = Object.assign(new TypeError("Cannot open Bob's Workshop benchy_final 212 layers"), { stack: 'Error\n    at f (http://localhost/src/a.ts:1:1)' })
    expect(autoSignature('App', err)).toBe('App: TypeError: cannot open * N * @ a.ts')
    expect(autoSignature('App', err)).not.toMatch(/Bob|Workshop|benchy/)
  })

  it('an automatic event still names a known failure', () => {
    expect(autoSignature('PrintPreview', webgl)).toBe('PrintPreview: Error: WebGL context lost @ preview.ts')
  })

  describe('automatic signature vocabulary', () => {
    const sig = (message: string) => autoSignature('App', new Error(message))

    it('keeps the words of Control\u2019s own errors and the common engine words', () => {
      expect(sig('Cannot read properties of undefined (reading \'x\')')).toBe('App: Error: cannot read properties of undefined reading * @ unknown')
      expect(sig('Failed to fetch')).toBe('App: Error: failed to fetch @ unknown')
      expect(sig('Network request failed after 30 seconds')).toBe('App: Error: network request failed after N seconds @ unknown')
    })

    it('drops printer and user names, even lowercase ones', () => {
      expect(sig('Printer walnut not found')).toBe('App: Error: printer * not found @ unknown')
      expect(sig('walnut started printing benchy.gcode')).toBe('App: Error: * started printing * @ unknown')
      expect(sig('user harry failed')).toBe('App: Error: * * failed @ unknown'.replace('* * failed', '* failed'))
      for (const m of ['Printer walnut not found', 'walnut started printing x', 'user harry failed']) expect(sig(m)).not.toMatch(/walnut|harry/)
    })

    it('a recovery error text loses a path with spaces up to the file extension', () => {
      const { error } = recoveryReport('klippy_error', 'Unable to open /home/pi/printer_data/gcodes/My Secret Part v2.gcode for read')
      expect(error).not.toMatch(/Secret|printer_data|My /)
      expect(error).toContain('<file> for read')
      expect(recoveryReport('x', 'bad /srv/files/gcodes/Bob\u2019s Part.3mf now').error).not.toMatch(/Bob|Part/)
    })
  })

  describe('automatic signature, round 4', () => {
    const named = (name: string, message = 'bad') => Object.assign(new Error(message), { name })

    it('keeps an error name only if it ends in Error or Exception or is one of Control\u2019s own', () => {
      expect(errorKind('TypeError')).toBe('TypeError')
      expect(errorKind('QuotaExceededError')).toBe('QuotaExceededError')
      expect(errorKind('DOMException')).toBe('DOMException')
      expect(errorKind('ApiProblem')).toBe('ApiProblem')
      expect(errorKind('Walnut')).toBe('Error')
      expect(errorKind('harry')).toBe('Error')
      expect(errorKind('Bob Marley')).toBe('Error')
      expect(autoSignature('App', named('Walnut'))).toMatch(/^App: Error: /)
    })

    it('knows the added vocabulary and strips apostrophes before matching', () => {
      const sig = (m: string) => autoSignature('App', new Error(m))
      expect(sig('ResizeObserver loop limit exceeded')).toBe('App: Error: resizeobserver loop limit exceeded @ unknown')
      expect(sig('Loading chunk 12 failed when evaluating a variable')).toBe('App: Error: loading chunk N failed when evaluating a variable @ unknown')
      expect(sig('Klipper didn\u2019t answer')).toBe('App: Error: klipper didnt answer @ unknown')
      expect(sig('NetworkError when attempting to fetch resource.')).toBe('App: Error: networkerror when attempting to fetch resource @ unknown')
    })
  })
})

describe('manual signature apostrophes', () => {
  it('strips apostrophes inside words first, so they cannot pair into a quote', () => {
    const sig = signatureOf('A', new Error("Bob's printer failed and Jack's Secret Thing broke")).signature
    expect(sig).toBe('A: Bobs printer failed and Jacks Secret Thing broke @ unknown')
    expect(signatureOf('A', new Error("can't open 'My Part'")).signature).toBe('A: cant open "..." @ unknown')
  })
})
