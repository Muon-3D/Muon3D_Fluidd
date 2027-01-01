import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dropNumberPress } from '../number-press'

const PLACE = new DOMRect(30, 30, 60, 60)

describe('the place of buttons that have just gone', () => {
  let under: HTMLButtonElement

  beforeEach(() => {
    vi.useFakeTimers()
    under = document.body.appendChild(document.createElement('button'))
  })

  afterEach(() => {
    vi.runAllTimers()
    // A new press ends whatever a test left.
    press('pointerdown', 500)
    vi.useRealTimers()
    under.remove()
  })

  /** Whether the press got through. */
  const press = (type: string, x = 50, target: Element = under) =>
    target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 50, bubbles: true, cancelable: true, detail: 1 }))

  it('takes no second press of a double one, and every press after that', () => {
    dropNumberPress(PLACE)
    vi.advanceTimersByTime(499)
    expect(press('click')).toBe(false)
    expect(press('click', 120)).toBe(true)
    vi.advanceTimersByTime(1)
    expect(press('pointerdown')).toBe(true)
    expect(press('click')).toBe(true)
  })

  it('drops a press that began in time with its late release, once', () => {
    dropNumberPress(PLACE)
    vi.advanceTimersByTime(300)
    expect(press('pointerdown')).toBe(false)
    vi.advanceTimersByTime(900)
    expect(press('click')).toBe(false)
    expect(press('click')).toBe(true)
  })

  it('a new press after the time counts, also when the one before was never released there', () => {
    dropNumberPress(PLACE)
    press('pointerdown')
    vi.advanceTimersByTime(900)
    expect(press('pointerdown')).toBe(true)
    expect(press('click')).toBe(true)
  })

  it('ends with the page it was for', () => {
    dropNumberPress(PLACE)
    const back = location.href
    history.replaceState(null, '', '/another-page')
    expect(press('click')).toBe(true)
    history.replaceState(null, '', back)
  })

  it('never holds back a stop, or the buttons that came with a newly typed number', () => {
    dropNumberPress(PLACE)
    under.className = 'header-stop'
    expect(press('click')).toBe(true)
    under.className = ''
    under.dataset.tid = 'number-actions'
    expect(press('click', 50, under.appendChild(document.createElement('i')))).toBe(true)
  })

  it('drops the release of a dropped press also beside that place', () => {
    dropNumberPress(PLACE)
    press('pointerdown')
    expect(press('click', 140)).toBe(false)
    expect(press('click', 140)).toBe(true)
  })

  it('leaves what opened above the page alone, and a pause', () => {
    const page = document.body.appendChild(document.createElement('div'))
    page.className = 'muon-content'
    const row = page.appendChild(document.createElement('button'))
    dropNumberPress(PLACE)
    expect(press('click', 50, row)).toBe(false)
    expect(press('click')).toBe(true)
    // Pause says so itself. The same button as Resume does not.
    row.dataset.stopOrCool = ''
    expect(press('click', 50, row)).toBe(true)
    page.remove()
  })

  it('a key is no press in that place', () => {
    dropNumberPress(PLACE)
    expect(under.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))).toBe(true)
  })
})
