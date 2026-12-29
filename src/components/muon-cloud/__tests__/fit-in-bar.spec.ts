import { afterEach, describe, expect, it, vi } from 'vitest'
import { fits, keepWhereItFits } from '../fit-in-bar'

afterEach(() => document.body.replaceChildren())

/** A bar whose `part` gets `taken` px narrower while the link is in the layout. */
function bar (part: string, taken: () => number) {
  document.body.innerHTML = `<div class="app-header"><div class="v-toolbar__content"><span class="${part}"></span><a class="link"></a></div></div>`
  const link = document.querySelector<HTMLElement>('.link')!
  const other = document.querySelector<HTMLElement>('.' + part)!
  other.getBoundingClientRect = () => ({ width: 200 - (link.style.display === 'none' ? 0 : taken()), right: 0 }) as DOMRect
  return link
}

describe('your library only where the bar has room (KAN-14887)', () => {
  it.each(['printer-switch__name', 'suite__product', 'app-header__cmd', 'app-header__stop'])('gives way to %s', part => {
    const link = bar(part, () => 12)
    expect(fits(link)).toBe(false)
    expect(link.style.display).toBe('none')
  })

  it('is shown where nothing has to give', () => {
    const link = bar('printer-switch__name', () => 0)
    expect(fits(link)).toBe(true)
    expect(link.style.display).toBe('')
  })

  it('looks again as the bar changes, and stops when told', async () => {
    let taken = 0
    const link = bar('printer-switch__name', () => taken)
    const stop = keepWhereItFits(link)
    expect(link.style.display).toBe('')
    taken = 20
    document.querySelector('.printer-switch__name')!.textContent = 'A much longer name'
    await vi.waitFor(() => expect(link.style.display).toBe('none'))
    stop()
    taken = 0
    window.dispatchEvent(new Event('resize'))
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(link.style.display).toBe('none')
  })
})
