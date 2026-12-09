import { beforeEach, describe, expect, it } from 'vitest'
import { dismissLinkOffer, linkOfferDismissed, shouldOfferLink, type LinkOfferPrinter, type LinkOfferSession } from '../link-offer'

const printer = (over: Partial<LinkOfferPrinter> = {}): LinkOfferPrinter => ({ id: 'p1', linkedTo: 'none', connectedLocally: true, ...over })
const session = (over: Partial<LinkOfferSession> = {}): LinkOfferSession => ({ signedIn: true, dismissed: false, ...over })

beforeEach(() => localStorage.clear())

describe('shouldOfferLink (I-879)', () => {
  it('offers for an unlinked printer connected locally, signed in', () => {
    expect(shouldOfferLink(printer(), session())).toBe(true)
  })
  it('never when signed out', () => {
    expect(shouldOfferLink(printer(), session({ signedIn: false }))).toBe(false)
  })
  it.each(['mine', 'other', 'unknown'] as const)('never when the printer is %s (only an explicit "nobody" offers)', linkedTo => {
    expect(shouldOfferLink(printer({ linkedTo }), session())).toBe(false)
  })
  it('never when not connected locally, or when the printer has no id', () => {
    expect(shouldOfferLink(printer({ connectedLocally: false }), session())).toBe(false)
    expect(shouldOfferLink(printer({ id: null }), session())).toBe(false)
  })
  it('not after Not now', () => {
    expect(shouldOfferLink(printer(), session({ dismissed: true }))).toBe(false)
  })
})

describe('Not now is remembered per printer in this browser', () => {
  it('hides it for that printer only, and keeps it across a reload', () => {
    expect(linkOfferDismissed('p1')).toBe(false)
    dismissLinkOffer('p1')
    expect(linkOfferDismissed('P1')).toBe(true)
    expect(linkOfferDismissed('p2')).toBe(false)
    expect(linkOfferDismissed(null)).toBe(false)
  })
})
