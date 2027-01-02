import { noticeCases } from '../../../../tests/notice-cases'
import * as words from '../stop-words'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import StopNotice from '../StopNotice.vue'
import { stopState } from '@/services/control/emergency-stop'

const again = vi.hoisted(() => vi.fn())
const notMine = vi.hoisted(() => vi.fn())
vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/services/control/emergency-stop', async original => ({ ...await original<object>(), tryStopAgain: again, stopNotMine: notMine }))

const show = (state: Partial<typeof stopState>) => {
  Object.assign(stopState, { printerName: 'Hazel', why: null, trying: false, offline: false, otherPrinter: null, sentTo: '', socketOther: false, there: '', newIdentity: false, setUpAfresh: false, newName: '', newKnown: false, nothingSent: false, apiUrl: '', alsoSent: null, silentOther: false, mayDeny: false, stranger: false, learnedStopped: null, savedThere: false }, state)
  return shallowMount(StopNotice)
}
const NOTICE = '[data-tid="stop-notice"]'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  stopState.phase = 'idle'
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('KAN-12607 what became of the stop', () => {
  it('shows nothing until a stop is pressed', () => {
    expect(show({ phase: 'idle' }).find(NOTICE).exists()).toBe(false)
  })

  it('says it is on its way, then that the printer stopped, and goes by itself', async () => {
    const w = show({ phase: 'sending' })
    expect(w.get(NOTICE).text()).toContain('Sending the stop to Hazel')
    expect(w.find('[data-tid="stop-try-again"]').exists()).toBe(false)
    stopState.phase = 'stopped'
    await w.vm.$nextTick()
    expect(w.get(NOTICE).text()).toContain('Hazel stopped.')
    vi.advanceTimersByTime(6000)
    await w.vm.$nextTick()
    expect(w.find(NOTICE).exists()).toBe(false)
  })

  it.each([
    ['unreachable', "The stop did NOT reach Hazel. Use the stop on the printer's screen if it shows one, or switch it off at the power."],
    ['unconfirmed', "Hazel's stop is not confirmed. Use the stop on the printer's screen if it shows one, or switch it off at the power."],
    ['refused', 'NOT stopped: Hazel did not take the stop'],
    ['unproven', "NOT confirmed: sent to hazel.local, which did not say it's Hazel"]
  ] as const)('%s: loud, with what to do now and a Try again, and it stays', async (why, title) => {
    const w = show({ phase: 'failed', why, sentTo: 'hazel.local' })
    const notice = w.get(NOTICE)
    expect(notice.attributes('role')).toBe('alert')
    expect(notice.text()).toContain(title)
    if (why === 'refused') expect(notice.text()).toContain("Use the stop on the printer's screen if it shows one, or switch it off at the power.")
    expect(notice.text()).toContain('It will not be sent later.')
    await w.get('[data-tid="stop-try-again"]').trigger('click')
    expect(again).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(600_000)
    await w.vm.$nextTick()
    expect(w.find(NOTICE).exists()).toBe(true)
    await w.get('[data-tid="stop-close"]').trigger('click')
    expect(w.find(NOTICE).exists()).toBe(false)
  })

  const HERE = 'http://hazel.local'
  const SIGN_IN = 'If you have a sign-in for this printer, sign in and press stop again.'
  it.each([
    ['the page asks for its login and has none', HERE, false, true],
    ['the address has not proved it is this printer', 'https://hazel.local', false, false],
    ['already signed in', HERE, true, false],
    ['a printer the page is not on', 'http://oak.local', false, false],
    ['a printer reached only by its key', '', false, false]
  ] as const)('refused, %s: a sign-in is named only where one is offered', (_, apiUrl, signedIn, named) => {
    Object.assign(stopState, { printerName: 'Hazel', why: 'refused', phase: 'failed', apiUrl, proven: !apiUrl.startsWith('https'), trying: false, otherPrinter: null, sentTo: '' })
    const $store = { state: { config: { apiUrl: apiUrl.startsWith('https') ? apiUrl : HERE }, socket: { apiConnected: true } }, getters: { 'auth/getAuthenticated': signedIn } }
    const text = shallowMount(StopNotice, { mocks: { $store } }).get(NOTICE).text()
    expect(text).toContain('NOT stopped: Hazel did not take the stop')
    expect(text).toContain("Use the stop on the printer's screen if it shows one, or switch it off at the power.")
    expect(text.includes(SIGN_IN)).toBe(named)
  })

  it('says that nothing could be sent, where the only address it was known at is nobody knows whose (KAN-13412)', () => {
    const notice = show({ phase: 'failed', why: 'withheld' })
    expect(notice.get(NOTICE).text()).toContain("Couldn't send the stop to Hazel.")
    expect(notice.get(NOTICE).text()).toContain("Use the stop on the printer's screen if it shows one, or switch it off at the power.")
    expect(notice.find('[data-tid="stop-try-again"]').exists()).toBe(true)
  })

  it('says Control is not connected, when it was not and nothing left', () => {
    const text = show({ phase: 'failed', why: 'unreachable', offline: true }).get(NOTICE).text()
    expect(text).toContain("Not connected to Hazel. Use the stop on the printer's screen if it shows one, or switch it off at the power.")
  })

  it('a printer saved nowhere here took it at the address: by another name a different printer, by its own most likely this one set up afresh, never "Stopped"', () => {
    for (const trying of [true, false]) {
      const text = show({ phase: 'failed', why: 'elsewhere', otherPrinter: 'Wellie', newIdentity: true, newName: 'Wellie', trying }).get(NOTICE).text()
      expect(text).toContain('Hazel: not confirmed.')
      expect(text).toContain("A different printer is at Hazel's address. Use the stop on the printer's screen if it shows one, or switch it off at the power.")
      expect(text).not.toMatch(/new identity|stopped\./i)
    }
    const own = show({ phase: 'failed', why: 'elsewhere', otherPrinter: 'another printer', newIdentity: true, setUpAfresh: true, newName: 'Hazel', trying: true }).get(NOTICE).text()
    expect(own).toContain('It may have been set up afresh: add it again afterwards.')
    expect(own).not.toMatch(/new identity|different printer|stopped\./i)
  })

  it('a printer saved nowhere here took it at the address and gave no real name: plain "not confirmed", never a different printer', () => {
    const text = show({ phase: 'failed', why: 'elsewhere', otherPrinter: 'another printer', newIdentity: true, newName: '', socketOther: true, stranger: true, trying: true }).get(NOTICE).text()
    expect(text).toContain('Hazel: not confirmed.')
    expect(text).toContain("Use the stop on the printer's screen if it shows one, or switch it off at the power.")
    expect(text).not.toMatch(/different printer|stopped\./i)
  })

  it('another printer saved here answered at the address and nobody else since: still said once the press is over', () => {
    const text = show({ phase: 'failed', why: 'unreachable', trying: false, savedThere: true }).get(NOTICE).text()
    expect(text).toContain('Hazel: not confirmed.')
    expect(text).toContain("A different printer is at Hazel's address. Use the stop on the printer's screen if it shows one, or switch it off at the power.")
    expect(text).toContain('It will not be sent later.')
  })

  it('another printer saved here answers at the address while nothing has gone out: "nothing was sent" stays, with a different printer and what to do', () => {
    const taken = show({ phase: 'failed', why: 'taken', trying: true, socketOther: true, there: 'Wellie', savedThere: true }).get(NOTICE).text()
    expect(taken).toContain('NOT stopped: nothing was sent to Hazel')
    expect(taken).toContain("A different printer is at Hazel's address.")
    expect(taken).toContain('To stop Hazel, use the stop on its own screen if it shows one, or switch it off at the power.')
    const none = show({ phase: 'failed', why: 'unconfirmed', trying: true, nothingSent: true, savedThere: true }).get(NOTICE).text()
    expect(none).toContain('NOT stopped: nothing was sent to Hazel')
    expect(none).toContain("A different printer is at Hazel's address. Use the stop on the printer's screen if it shows one, or switch it off at the power.")
    const sent = show({ phase: 'failed', why: 'unconfirmed', trying: true, savedThere: true }).get(NOTICE).text()
    expect(sent).toContain('Hazel: not confirmed.')
    expect(sent).toContain("A different printer is at Hazel's address. Use the stop on the printer's screen if it shows one, or switch it off at the power.")
    expect(sent).not.toContain('nothing was sent')
  })

  it('a printer known here that the page shows at the address took it: named, not called a new identity', () => {
    const text = show({ phase: 'failed', why: 'elsewhere', otherPrinter: 'Walnut', newIdentity: true, newKnown: true, newName: 'Walnut' }).get(NOTICE).text()
    expect(text).toContain("NOT confirmed: Walnut answers at Hazel's address and took the stop")
    expect(text).toContain('If Hazel was installed afresh, this is that printer')
    expect(text).not.toMatch(/new identity|calls itself|stopped\./i)
  })

  it('says that nothing has been sent yet, as long as nothing has left', () => {
    const words = (state: object) => show({ phase: 'failed', why: 'unconfirmed', trying: true, ...state }).get(NOTICE).text()
    expect(words({ nothingSent: true })).toContain('Hazel: nothing sent yet. Still trying.')
    expect(words({ nothingSent: true, printerName: 'the printer' })).toContain('Nothing sent yet. Still trying.')
    expect(words({})).toContain('Hazel: not confirmed yet. Still trying.')
  })

  it('another printer was the last to answer at the address, and nothing was sent: said once, with what to do', () => {
    const text = show({ phase: 'failed', why: 'taken', trying: true, socketOther: true, there: 'Wellie' }).get(NOTICE).text()
    expect(text).toContain('NOT stopped: nothing was sent to Hazel')
    expect(text).toContain("Wellie was the last to answer at Hazel's address, and has its own stop under All printers. To stop Hazel, use the stop on its own screen if it shows one, or switch it off at the power.")
    expect(text).toContain('Muon3D Print is still asking there for Hazel.')
    expect(text).not.toMatch(/not confirmed|different printer/i)
    expect(show({ phase: 'failed', why: 'taken' }).get(NOTICE).text()).toContain("Another printer was the last to answer at Hazel's address")
  })

  it('a printer the person said it is not has its address: other words than for the last one to answer there (KAN-13412)', () => {
    const text = show({ phase: 'failed', why: 'denied', printerName: 'Workshop' }).get(NOTICE).text()
    expect(text).toContain("NOT stopped: another printer has Workshop's address now")
    expect(text).toContain('Nothing was sent to that one. Treat Workshop as still running: use the stop on its own screen if it shows one, or switch it off at the power.')
    expect(text).toContain('It will not be sent later.')
    expect(text).not.toMatch(/last to answer|still asking/)
  })

  it('names the printer that took the stop when it was a different one, and what to do about the one that was meant', () => {
    const text = show({ phase: 'failed', why: 'elsewhere', otherPrinter: 'Oak', trying: true }).get(NOTICE).text()
    expect(text).toContain('NOT stopped: the stop reached a different printer, not Hazel')
    expect(text).toContain("Oak is at Hazel's address now, and it took the stop. Treat Hazel as still running: use the stop on its own screen if it shows one, or switch it off at the power.")
    expect(text).not.toContain('Hazel stopped.')
    const both = show({ phase: 'stopped', otherPrinter: 'another printer' }).get(NOTICE).text()
    expect(both).toContain('Hazel stopped.')
    expect(both).toContain('Another printer, now at its old address, took the stop too.')
  })

  it('not confirmed, for a printer saved without an identity: what the one that answered calls itself (KAN-14192)', () => {
    const text = (answersAs: string) => show({ phase: 'failed', why: 'unproven', printerName: 'Hazel', sentTo: '192.0.2.7', answersAs }).get(NOTICE).text()
    expect(text('Oak')).toContain("Oak answers there. Use the stop on the printer's screen if it shows one, or switch it off at the power.")
    expect(text('')).not.toContain('answers there')
  })

  it.each([['Hazel', "it's Hazel"], ['the printer', 'which printer it is']])('names the address when nobody could say which printer took it (%s)', (printerName, what) => {
    const text = show({ phase: 'failed', why: 'unproven', printerName, sentTo: '192.0.2.7', trying: true }).get(NOTICE).text()
    expect(text).toContain(`NOT confirmed: sent to 192.0.2.7, which did not say ${what}`)
    expect(text).toContain("Use the stop on the printer's screen if it shows one, or switch it off at the power.")
  })

  it('does not say an entry stopped because the printer at its address before did (KAN-13412)', () => {
    const text = show({ phase: 'failed', why: 'unsettled', printerName: 'Workshop' }).get(NOTICE).text()
    expect(text).toContain('NOT confirmed: nothing says Workshop has stopped')
    expect(text).toContain("The printer that had Workshop's address before got the stop and stopped. If Workshop is another one, treat it as still running: use the stop on its own screen if it shows one, or switch it off at the power.")
    expect(text).not.toContain('Stopped Workshop')
  })

  describe('the printer met at the address before may have been stopped too (KAN-13412)', () => {
    const ALSO = '[data-tid="stop-also"]'
    it.each([
      ['by its name', 'Maple · E5CA', 'Maple · E5CA may have been stopped too.'],
      ['without one', '', "The printer that had Workshop's address before may have been stopped too."]
    ])('%s, whether this one is confirmed or not', (_, alsoSent, line) => {
      for (const phase of ['failed', 'stopped'] as const) {
        const w = show({ phase, why: phase === 'failed' ? 'unproven' : null, printerName: 'Workshop', sentTo: '192.0.2.7', alsoSent })
        expect(w.get(ALSO).text()).toBe(line)
      }
    })

    it('is not said while the address has named nobody, nor before anything is known', () => {
      expect(show({ phase: 'failed', why: 'unproven', printerName: 'Workshop' }).find(ALSO).exists()).toBe(false)
      expect(show({ phase: 'failed', why: 'unsettled', printerName: 'Workshop' }).find(ALSO).exists()).toBe(false)
      expect(show({ phase: 'sending', printerName: 'Workshop', alsoSent: 'Maple' }).find(ALSO).exists()).toBe(false)
    })
  })

  describe('stopped, and another printer saved for the entry has not answered (KAN-13412)', () => {
    const NOT_MINE = '[data-tid="stop-not-mine"]'
    it('says both, stays until it is answered, and then goes by itself', async () => {
      const w = show({ phase: 'stopped', silentOther: true, mayDeny: true })
      expect(w.get(NOTICE).text()).toContain('Hazel stopped.')
      expect(w.get('[data-tid="stop-silent"]').text()).toBe("Another printer saved for this entry hasn't answered.")
      vi.advanceTimersByTime(60_000)
      await w.vm.$nextTick()
      expect(w.find(NOTICE).exists()).toBe(true)
      expect(w.get(NOT_MINE).text()).toBe("The other one isn't my printer")
      w.get(NOT_MINE).trigger('click')
      expect(notMine).toHaveBeenCalledOnce()
      stopState.silentOther = false
      await w.vm.$nextTick()
      expect(w.find('[data-tid="stop-silent"]').exists()).toBe(false)
      expect(w.find(NOT_MINE).exists()).toBe(false)
      vi.advanceTimersByTime(6000)
      await w.vm.$nextTick()
      expect(w.find(NOTICE).exists()).toBe(false)
    })

    it('offers no answer where there is no saved entry to keep it with', () => {
      const w = show({ phase: 'stopped', silentOther: true })
      expect(w.find('[data-tid="stop-silent"]').exists()).toBe(true)
      expect(w.find(NOT_MINE).exists()).toBe(false)
    })
  })

  it('says when no printer is open, with nothing to try again', () => {
    const w = show({ phase: 'none' })
    expect(w.get(NOTICE).text()).toContain('No printer is open')
    expect(w.find('[data-tid="stop-try-again"]').exists()).toBe(false)
  })

  it.each([
    ['Hazel', 'Hazel: not confirmed yet. Still trying.'],
    ['the printer', 'Not confirmed yet. Still trying.']
  ])('from 2 s, while the press lasts, a stop not confirmed yet says so once: %s', (printerName, words) => {
    const text = show({ phase: 'failed', why: 'unconfirmed', printerName, trying: true }).get(NOTICE).text()
    expect(text.split(words)).toHaveLength(2)
    expect(text).toContain("Use the stop on the printer's screen if it shows one, or switch it off at the power.")
    expect(text).toContain('Try again')
  })

  it('with no name known, says the printer, never the product\'s name', () => {
    const text = show({ phase: 'stopped', printerName: 'the printer' }).get(NOTICE).text()
    expect(text).toContain('The printer stopped.')
  })

  it('says a different printer is at the address when the socket had named one', () => {
    const text = show({ phase: 'failed', why: 'unconfirmed', trying: true, socketOther: true }).get(NOTICE).text()
    expect(text).toContain("A different printer is at Hazel's address.")
    expect(show({ phase: 'failed', why: 'unconfirmed', trying: true, socketOther: true, there: 'Wellie' }).get(NOTICE).text())
      .toContain("A different printer, Wellie, is at Hazel's address. Its own stop is under All printers.")
  })

  it.each([
    ['stopped', 'Hazel stopped.', 'Another printer answered at its address too.', 'A different printer'],
    ['failed', 'Hazel: not confirmed.', "A different printer is at Hazel's address.", 'answered at its address too']
  ] as const)('another printer that nobody here knows answered there as well (%s): said in one line, with no card to look for', (phase, title, line, not) => {
    const text = show({ phase, why: phase === 'failed' ? 'unproven' : null, sentTo: 'hazel.local', socketOther: true, stranger: true }).get(NOTICE).text()
    expect(text.trim().startsWith(title)).toBe(true)
    expect(text.split(line)).toHaveLength(2)
    expect(text).not.toContain(not)
    expect(text).not.toContain('All printers')
  })

  it('one that has a new id and this one\'s own name: what to do now comes first (KAN-14344)', () => {
    const text = show({ phase: 'failed', why: 'elsewhere', trying: true, otherPrinter: 'another printer', newIdentity: true, newName: 'Hazel', setUpAfresh: true }).get(NOTICE).text()
    expect(text.trim().startsWith('Hazel: not confirmed.')).toBe(true)
    expect(text).toContain("Use the stop on the printer's screen if it shows one, or switch it off at the power. It may have been set up afresh: add it again afterwards.")
    expect(text).not.toMatch(/stopped\./i)
  })

  it.each([
    ['Oak', 'Hazel', 'Oak stopped. Hazel: not confirmed.'],
    ['', 'Hazel', 'Hazel: not confirmed.'],
    ['Oak', 'the printer', 'Oak stopped. This printer: not confirmed.']
  ])('only the printer whose id was learned during the press has stopped (%s, pressed for %s)', (learnedStopped, printerName, title) => {
    const text = show({ phase: 'failed', why: 'unproven', trying: true, printerName, learnedStopped }).get(NOTICE).text()
    expect(text.trim().startsWith(title)).toBe(true)
    expect(text).toContain("Use the stop on the printer's screen if it shows one, or switch it off at the power.")
    expect(text).toContain('Still trying.')
    expect(text).toContain('Try again')
  })

  it('never says a stop will not be sent while it still may be', () => {
    const text = show({ phase: 'failed', why: 'unreachable', trying: true }).get(NOTICE).text()
    expect(text).toContain('Still trying')
    expect(text).not.toContain('will not be sent')
  })
})

describe('KAN-14806 visual strip', () => {
  const name = 'M'.repeat(40)

  it.each(noticeCases)('%j shows %s for the intended printer only', (state, verdict) => {
    const w = show({ noWay: false, printerName: name, ...state })
    const strip = w.get('.stop-notice__strip')
    expect(strip.attributes('aria-hidden')).toBe('true')
    expect(strip.attributes('hidden')).toBeDefined()
    expect(w.get('.stop-notice__text').classes()).toContain('stop-notice__text--paired')
    expect(strip.get(':first-child').text()).toBe(verdict)
    expect(strip.find('bdi').exists()).toBe(state.phase !== 'none')
    if (state.phase !== 'none') expect(strip.get('bdi').text()).toBe(name)
    if (state.phase === 'failed' || (state.phase === 'sending' && state.noWay)) {
      expect(strip.get('small').text()).toBe('Switch it off at the power')
    } else if (state.phase === 'stopped' && state.silentOther) {
      expect(strip.get('small').text()).toBe('Another printer: no answer')
    } else expect(strip.find('small').exists()).toBe(false)
    expect(w.get('strong').text().startsWith(`${name} stopped.`)).toBe(verdict === 'Stopped')
    expect(w.find('[data-tid="stop-try-again"]').exists()).toBe(state.phase === 'failed' && state.why !== 'unsent')
    w.destroy()
  })

  it('fits above the first visible dots at page top and rechecks overflow after a resize', async () => {
    let resize!: () => void
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor (callback: () => void) { resize = callback }
      observe () {}
      disconnect = disconnect
    })
    vi.stubGlobal('scrollY', 40)
    const page = document.createElement('main')
    page.className = 'muon-main printers'
    page.innerHTML = '<button class="printer-more" hidden></button><button class="printer-more"></button>'
    document.body.append(page)
    const w = show({ phase: 'failed', why: 'unconfirmed', noWay: false })
    try {
      const notice = w.get(NOTICE).element as HTMLElement
      notice.style.display = 'grid'
      notice.style.rowGap = '4px'
      const text = w.get('.stop-notice__text').element
      vi.spyOn(notice, 'getBoundingClientRect').mockReturnValue({ top: 60 } as DOMRect)
      vi.spyOn(page.lastElementChild!, 'getBoundingClientRect').mockReturnValue({ top: 210, width: 44 } as DOMRect)
      Object.defineProperties(text, { scrollHeight: { value: 180 }, clientHeight: { value: 90, configurable: true } })
      resize()
      expect(notice.style.getPropertyValue('--notice-space')).toBe('186px')
      expect(notice.hasAttribute('data-overflow')).toBe(true)
      page.remove()
      Object.defineProperty(w.get('.stop-notice__more').element, 'offsetHeight', { value: 16 })
      Object.defineProperty(text, 'clientHeight', { value: 160 })
      resize()
      expect(notice.style.getPropertyValue('--notice-space')).toBe('')
      expect(notice.hasAttribute('data-overflow')).toBe(true)
      Object.defineProperty(text, 'clientHeight', { value: 200 })
      resize()
      expect(notice.hasAttribute('data-overflow')).toBe(true)
      // On a tall page the viewport can shrink without resizing a single line or the page.
      notice.removeAttribute('data-overflow')
      Object.defineProperty(text, 'clientHeight', { value: 179 })
      window.dispatchEvent(new Event('resize'))
      expect(notice.hasAttribute('data-overflow')).toBe(true)
      disconnect.mockClear()
      stopState.phase = 'idle'
      await w.vm.$nextTick()
      expect(disconnect).toHaveBeenCalled()
      notice.removeAttribute('data-overflow')
      window.dispatchEvent(new Event('resize'))
      expect(notice.hasAttribute('data-overflow')).toBe(false)
    } finally {
      w.destroy()
      page.remove()
      vi.unstubAllGlobals()
    }
  })

  it('drops the old room on navigation even when the page size stays the same', async () => {
    Object.assign(stopState, { phase: 'failed', why: 'unconfirmed' })
    const w = shallowMount(StopNotice, { mocks: { $route: { fullPath: '/' } } })
    const notice = w.get(NOTICE).element as HTMLElement
    notice.style.setProperty('--notice-space', '40px')
    notice.setAttribute('data-overflow', '')
    w.vm.$route.fullPath = '/wifi'
    await w.vm.$nextTick()
    expect(notice.style.getPropertyValue('--notice-space')).toBe('')
    expect(notice.hasAttribute('data-overflow')).toBe(true)
    stopState.phase = 'idle'
    await w.vm.$nextTick()
    stopState.phase = 'sending'
    await w.vm.$nextTick()
    expect(w.get(NOTICE).element.hasAttribute('data-overflow')).toBe(false)
    w.destroy()
  })

  it('keeps the scrolling hint and advice outside the words and out of the announcement', () => {
    const w = show({ phase: 'failed', why: 'elsewhere', noWay: false })
    const more = w.get('.stop-notice__more')
    expect(more.attributes('aria-hidden')).toBe('true')
    expect(more.attributes('hidden')).toBeDefined()
    expect(more.get('small').text()).toBe('Switch it off at the power')
    expect(more.text()).toContain('More')
    expect(w.get('.stop-notice__text').text()).not.toContain('Switch it off at the power')
    w.destroy()
  })

  it('keeps the full title, detail and retry if the short wording fails', () => {
    const fault = vi.spyOn(words, 'stripVerdict').mockImplementationOnce(() => { throw new Error() })
    try {
      const w = show({ phase: 'failed', why: 'unconfirmed', noWay: false, printerName: name })
      expect(w.find('.stop-notice__strip').exists()).toBe(false)
      expect(w.get(NOTICE).classes()).toContain('stop-notice--fallback')
      expect(w.get('.stop-notice__more small').text()).toBe('Switch it off at the power')
      expect(w.get('.stop-notice__text').classes()).not.toContain('stop-notice__text--paired')
      expect(w.get('strong').text()).toBe(`${name}'s stop is not confirmed. ${words.OR_ELSE}`)
      expect(w.get('.stop-notice__text').text()).toContain('It will not be sent later.')
      expect(w.get('[data-tid="stop-try-again"]').text()).toBe('Try again')
      w.destroy()
    } finally {
      fault.mockRestore()
    }
  })
})

it.each(['v-dialog--active', 'menuable__content__active', 'data-pinned'])('holds both edges until the last %s closes', async active => {
  const shell = document.createElement('div')
  shell.className = 'muon-shell'
  const w = shallowMount(StopNotice, { attachTo: shell.appendChild(document.createElement('div')) })
  const panel = shell.appendChild(document.createElement('div'))
  const room = () => shell.hasAttribute('data-notice-room')
  const toggle = (open: boolean) => {
    panel.className = active === 'data-pinned' ? 'home-card-menu' : open ? active : ''
    panel.toggleAttribute('data-pinned', open && active === 'data-pinned')
  }
  expect(room()).toBe(false)
  for (const present of [true, false]) {
    toggle(true)
    const second = shell.appendChild(panel.cloneNode() as Element)
    for (const phase of present ? ['sending', 'failed'] as const : ['idle'] as const) {
      stopState.phase = phase
      await w.vm.$nextTick()
      expect(room()).toBe(!present)
    }
    second.remove()
    await Promise.resolve()
    expect(room()).toBe(!present)
    toggle(false)
    await Promise.resolve()
    expect(room()).toBe(present)
  }
  toggle(true)
  stopState.phase = 'sending'
  await w.vm.$nextTick()
  w.destroy()
  panel.remove()
  await Promise.resolve()
  expect(room()).toBe(false)
})
