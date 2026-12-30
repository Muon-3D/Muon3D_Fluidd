import Vue from 'vue'
import { DESIGN_URL, designTabEnabled } from './design-link'

// Even a credential-free CORS request sends Origin. Never probe from a printer address.
export async function checkDesign (origin: string, request: typeof fetch): Promise<boolean> {
  if (origin !== 'https://control.muon3d.com' && !/^http:\/\/localhost:\d+$/.test(origin)) return false
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 3000)
  try {
    const response = await request(DESIGN_URL, {
      method: 'HEAD',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: controller.signal
    })
    if (response.status !== 200 || response.headers.get('X-Frame-Options')) return false
    const policy = response.headers.get('Content-Security-Policy')
    if (!policy || policy.includes(',')) return false
    const rules = policy.split(';').map(rule => rule.trim().split(/\s+/)).filter(parts => parts[0].toLowerCase() === 'frame-ancestors')
    return rules.length === 1 && rules[0].slice(1).includes(origin)
  } catch {
    return false
  } finally {
    clearTimeout(timeout)
  }
}

export const designFrame = Vue.observable({ allowed: false })
let probe: Promise<boolean> | undefined

export function probeDesign () {
  if (!designTabEnabled()) return
  probe ??= checkDesign(window.location.origin, (...args) => window.fetch(...args)).then(allowed => {
    designFrame.allowed = allowed
    return allowed
  })
  return probe
}
