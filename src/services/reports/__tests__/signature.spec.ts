import { describe, expect, it } from 'vitest'
import { autoSignature, recoveryReport, signatureOf, topFrameFile } from '../signature'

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

  it('an automatic event keeps the error name and plain lowercase words and numbers only', () => {
    const err = Object.assign(new TypeError("Cannot open Bob's Workshop benchy_final 212 layers"), { stack: 'Error\n    at f (http://localhost/src/a.ts:1:1)' })
    expect(autoSignature('App', err)).toBe('App: TypeError: open N layers @ a.ts')
    expect(autoSignature('App', err)).not.toMatch(/Bob|Workshop|benchy/)
  })

  it('an automatic event still names a known failure', () => {
    expect(autoSignature('PrintPreview', webgl)).toBe('PrintPreview: Error: WebGL context lost @ preview.ts')
  })
})
