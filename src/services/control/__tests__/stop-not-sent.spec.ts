import { afterEach, describe, expect, it, vi } from 'vitest'
import stopPress from '@/directives/stop-press'
import { stopState } from '../emergency-stop'
import { guardedStart } from '@/services/print-start/guard'
import { fresh } from '@/services/print-start/__tests__/fresh'

// KAN-13583: a press on the stop ends a start still being checked, even when the stop itself could not go.

const broken = vi.hoisted(() => ({ interrupt: false }))
vi.mock('@/services/print-start/interrupt', async real => {
  const actual = await real<typeof import('@/services/print-start/interrupt')>()
  return {
    ...actual,
    notePrintInterrupted: () => {
      if (broken.interrupt) throw new Error('broken count')
      actual.notePrintInterrupted()
    }
  }
})

const made: HTMLElement[] = []
const bound = (aim: unknown) => {
  const el = document.body.appendChild(document.createElement('button'))
  stopPress.bind!(el, { value: aim } as never, {} as never, {} as never)
  made.push(el)
  return el
}
const press = (el: Element) => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, detail: 1 }))

/** A start being checked: the printer's answer (the body, as readSelected gives it) comes only once `answer()` is called. */
function startBeingChecked (key: string) {
  let answer!: () => void
  const read = () => new Promise<unknown>(resolve => { answer = () => resolve(fresh('standby').data) })
  const start = vi.fn(async () => 'ok')
  const outcome = guardedStart({ key, start, read, readQueue: async () => ({ status: 404, body: null }) })
  return { start, outcome, answer: () => answer() }
}

describe('a press on the stop that could not be sent', () => {
  afterEach(() => {
    broken.interrupt = false
    stopState.phase = 'idle'
    for (const el of made.splice(0)) {
      stopPress.unbind!(el, {} as never, {} as never, {} as never)
      el.remove()
    }
    vi.restoreAllMocks()
  })

  it.each([
    ['throws', () => { throw new Error('no printer') }],
    ['returns nothing', () => undefined]
  ])('an aim that %s: the start being checked is not sent, and the notice says so', async (how, aim) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const checking = startBeingChecked(`aim-${how}`)
    press(bound(aim))
    expect([stopState.phase, stopState.why]).toEqual(['failed', 'unsent'])
    checking.answer()
    await expect(checking.outcome).resolves.toMatchObject({ kind: 'held', why: 'interrupted' })
    expect(checking.start).not.toHaveBeenCalled()
  })

  it('without a press, the same start check sends: the printer\'s answer alone does not hold it', async () => {
    const checking = startBeingChecked('no-press')
    checking.answer()
    await expect(checking.outcome).resolves.toMatchObject({ kind: 'sent' })
    expect(checking.start).toHaveBeenCalledTimes(1)
  })

  it('ending the start throws: the notice is shown all the same', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    broken.interrupt = true
    press(bound(() => { throw new Error('no printer') }))
    expect([stopState.phase, stopState.why]).toEqual(['failed', 'unsent'])
    expect(errors).toHaveBeenCalled()
  })

  it.each([
    ['throws', () => { throw new Error('no') }],
    ['is refused at once', () => Promise.reject(new Error('no'))]
  ])('the notice names the printer whose send %s', async (_, send) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    press(bound(() => Object.assign(send, { printer: 'Hazel' })))
    await Promise.resolve()
    await Promise.resolve()
    expect([stopState.why, stopState.printerName]).toEqual(['unsent', 'Hazel'])
    // One that names nobody does not keep the name of the last.
    press(bound(() => undefined))
    expect([stopState.why, stopState.printerName]).toEqual(['unsent', 'the printer'])
  })

  it('nothing found out about an earlier press\'s printer is said of it', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    stopState.socketOther = true
    press(bound(() => undefined))
    expect([stopState.why, stopState.socketOther]).toEqual(['unsent', false])
  })

  it('a new press of Start after it works as usual', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    press(bound(() => undefined))
    const later = startBeingChecked('after')
    later.answer()
    await expect(later.outcome).resolves.toMatchObject({ kind: 'sent' })
    expect(later.start).toHaveBeenCalledTimes(1)
  })
})
