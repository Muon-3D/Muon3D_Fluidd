import { describe, expect, it } from 'vitest'
import { checkBound } from '../bound-confirm'

const walnut = { printerKey: 'endpoint:a', printerName: 'Walnut' }
const maple = { printerKey: 'endpoint:b', printerName: 'Maple' }
const job = { ...walnut, jobId: '7|part.gcode', elapsed: 100 }

describe('a confirmation is tied to what was on screen', () => {
  it('goes ahead for the same printer, and for the same job', () => {
    expect(checkBound(walnut, walnut)).toEqual({ ok: true })
    expect(checkBound(job, { ...job, elapsed: 140 })).toEqual({ ok: true })
  })

  it('names both printers where the page has moved to another', () => {
    expect(checkBound(walnut, maple)).toEqual({ ok: false, reason: 'printer', line: 'You switched to Maple, so nothing was sent to Walnut.' })
  })

  it.each([
    ['another job', { jobId: '8|next.gcode' }],
    ['no job', { jobId: null }],
    ['the same file started again', { elapsed: 3 }]
  ])('sends nothing for %s', (_, change) => {
    expect(checkBound(job, { ...job, ...change })).toEqual({ ok: false, reason: 'job', line: 'The print on Walnut changed before you confirmed, so nothing was sent.' })
  })
})
