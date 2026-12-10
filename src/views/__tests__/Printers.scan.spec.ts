import { describe, expect, it, vi } from 'vitest'
import Printers from '../Printers.vue'

describe('the Printers page scans for Find printer (frames 2.1c, 2.14)', () => {
  it('runs the page’s own onScan, so the notices it leaves show on this page', () => {
    const onScan = vi.fn(async () => {})
    const methods = (Printers as unknown as { options: { methods: Record<string, (this: unknown) => void> } }).options.methods
    methods.onScanFromFind.call({ onScan })
    expect(onScan).toHaveBeenCalledTimes(1)
  })
})

type Methods = Record<string, (this: unknown, ...args: unknown[]) => void>
const methods = () => (Printers as unknown as { options: { methods: Methods } }).options.methods

/** The page's answer-time state, as the view starts with it. */
function page (searching: boolean) {
  return { searching, searchEnded: false, searchStartedAt: 1000, answeredAt: {} as Record<string, number>, v3: false }
}

describe('"answered in" times on the found cards (frame 2.14)', () => {
  it('the first search counts from page open: a printer listed just before the sweep still gets a time', () => {
    const view = page(false)
    // The service lists the printer while the sweep has not yet said it is searching.
    methods().onDiscoveredCards.call(view, [{ key: 'a' }], [])
    expect(view.answeredAt).toHaveProperty('a')
    // Then the sweep reports it is searching: the first search does not start afresh.
    methods().onSearching.call(view, true, false)
    expect(view.searchStartedAt).toBe(1000)
    expect(view.answeredAt).toHaveProperty('a')
  })

  it('a later search resets the times and starts at that moment', () => {
    const view = page(true)
    methods().onDiscoveredCards.call(view, [{ key: 'a' }], [])
    methods().onSearching.call(view, false, true)
    expect(view.searchEnded).toBe(true)
    methods().onSearching.call(view, true, false)
    expect(view.answeredAt).toEqual({})
    expect(view.searchStartedAt).toBeGreaterThan(1000)
  })

  it('a printer that turns up after the first search ended has no time', () => {
    const view = page(true)
    view.searching = false
    methods().onSearching.call(view, false, true)
    methods().onDiscoveredCards.call(view, [{ key: 'a' }], [])
    expect(view.answeredAt).toEqual({})
  })

  it('the first call with the page already searching is not an end', () => {
    const view = page(false)
    methods().onSearching.call(view, false, undefined)
    expect(view.searchEnded).toBe(false)
  })
})
