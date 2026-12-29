import { expect, it, vi } from 'vitest'
import { checkDesign, designSharesThread } from '../design-frame'

const origin = 'https://control.muon3d.com'
const policy = 'frame-ancestors ' + origin
function answer (csp: string, status = 200, xfo = '') {
  return vi.fn(async () => new Response(null, {
    status,
    headers: { 'Content-Security-Policy': csp, 'X-Frame-Options': xfo }
  }))
}

it('requires an explicit grant for this host without a printer, credentials or a referrer', async () => {
  const request = answer("default-src 'self'; " + policy)
  expect(await checkDesign(origin, request)).toBe(true)
  expect(request).toHaveBeenCalledWith('https://design.muon3d.com/', expect.objectContaining({
    method: 'HEAD', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error'
  }))
  request.mockClear()
  expect(await checkDesign('http://printer.local', request)).toBe(false)
  expect(request).not.toHaveBeenCalled()
})

it('keeps a link for missing, unreadable, denied or ambiguous policies', async () => {
  for (const csp of ['', "frame-ancestors 'none'", 'frame-ancestors *', policy + '.invalid', policy + ', ' + policy, policy + '; ' + policy]) {
    expect(await checkDesign(origin, answer(csp))).toBe(false)
  }
  expect(await checkDesign(origin, answer(policy, 403))).toBe(false)
  expect(await checkDesign(origin, answer(policy, 200, 'DENY'))).toBe(false)
  expect(await checkDesign(origin, async () => { throw Error() })).toBe(false)
})

it('frames Design only where it has a thread of its own, away from the stop (Chrome and Edge)', () => {
  const brands = (...names: string[]) => ({ userAgentData: { brands: names.map(brand => ({ brand })) } })
  expect(designSharesThread(brands('Not A;Brand', 'Chromium', 'Google Chrome') as never)).toBe(false)
  expect(designSharesThread(brands('Chromium', 'Microsoft Edge') as never)).toBe(false)
  // Safari, every browser on an iPhone, and Firefox say nothing of the kind.
  expect(designSharesThread({} as never)).toBe(true)
  expect(designSharesThread(brands('Other') as never)).toBe(true)
})
