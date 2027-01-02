import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SignedOut from '../SignedOut.vue'

vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { ready: true, account: null } }))
vi.mock('@/store', () => ({ default: {} }))
const nearby = vi.hoisted(() => vi.fn())
vi.mock('@/services/muon-cloud/api', () => ({ cloudApi: { nearby } }))
vi.mock('@/services/muon-cloud/centralLogin', () => ({ centralLoginEnabled: () => false, consoleServesPage: () => false }))
vi.mock('@/services/account/state', () => ({ describe: (e: Error) => e.message }))
vi.mock('@/services/account/sign-in', () => ({}))
const settle = () => new Promise(resolve => setTimeout(resolve))

function open (stubDialog = false, hosted = true) {
  nearby.mockResolvedValue({ printers: [{ printer_id: 'p1', name: 'Sample M1', local_addrs: ['127.0.0.1:9876'] }] })
  return mount(SignedOut, {
    mocks: { $router: { replace: vi.fn() }, $store: { state: {}, getters: { 'config/getHostConfig': { hosted } } } },
    stubs: { 'router-link': { template: '<a><slot /></a>' }, 'frame-icon': true, PrinterThumb: true, ...(stubDialog && { CloudAccountDialog: true }) }
  })
}

describe('nearby printer state after signing out', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })
  it.each([true, false])('limits the offline line in the standalone product menu to printer pages (hosted %s)', async hosted => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })))
    const w = open(true, hosted)
    try {
      window.dispatchEvent(new Event('offline'))
      await w.get('[data-tid=suite-selector]').trigger('click')
      await settle()
      expect(w.get('[data-tid=suite-menu]').text().includes('These need the internet.')).toBe(!hosted)
      window.dispatchEvent(new Event('online'))
      await settle()
      expect(w.text()).not.toContain('These need the internet.')
    } finally {
      w.destroy()
      window.dispatchEvent(new Event('online'))
    }
  })
  it('has the public product list, home route and the existing sign-in action in one header', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })))
    const w = open(true)
    await settle()
    const header = w.get('header[data-muon-bar=control]')
    expect(w.get('[aria-label="Muon3D home"]').text()).toBe('Back to Muon3D Print')
    expect(header.find('[data-tid=account]').exists()).toBe(false)
    await header.get('[data-tid=suite-selector]').trigger('click')
    expect(header.findAll('[role=menuitem]').length).toBe(6)
    expect(header.get('[data-tid=suite-item-discover]').attributes('target')).toBe('_blank')
    expect(header.get('[data-tid=suite-item-slicer]').attributes()).toMatchObject({
      href: 'https://slicer.muon3d.com/', target: '_blank', rel: 'noopener noreferrer'
    })
    await header.get('[data-tid=topbar-sign-in]').trigger('click')
    expect((w.vm as SignedOut).accountDialog).toBe(true)
    w.destroy()
  })
  it.each([['standby', 'Ready'], ['printing', 'Printing'], ['paused', 'Paused']] as const)('shows %s using Control status words', async (state, label) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ result: { status: { webhooks: { state: 'ready' }, print_stats: { state } } } }))))
    const w = open()
    await settle()
    expect(w.find('[data-tid="nearby-status"]').exists()).toBe(true)
    expect(w.find('[data-tid="nearby-status"]').text()).toBe(label)
    expect(w.find('[data-tid="nearby-open"]').exists()).toBe(true)
    w.destroy()
  })
  it.each([[401, 'Needs access'], [503, 'Error']] as const)('keeps Open available when the status read answers %s', async (status, label) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status })))
    const w = open()
    await settle()
    expect(w.find('[data-tid="nearby-status"]').exists()).toBe(true)
    expect(w.find('[data-tid="nearby-status"]').text()).toBe(label)
    expect(w.find('[data-tid="nearby-open"]').exists()).toBe(true)
    w.destroy()
  })
  it('says status is unavailable when local access is blocked', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('blocked') }))
    const w = open()
    await settle()
    expect(w.find('[data-tid="nearby-status"]').exists()).toBe(true)
    expect(w.find('[data-tid="nearby-status"]').text()).toBe('Status unavailable')
    w.destroy()
  })
})

describe('the line after the person\'s own credential change (KAN-1389)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); sessionStorage.clear() })
  it.each([
    ['password', 'Your password was changed. Sign in again.'],
    ['email', 'Your email address was changed. Sign in again.'],
    ['two-step', 'Your two-step sign-in was changed. Sign in again.']
  ] as const)('says so for a %s change', async (reason, text) => {
    sessionStorage.setItem('muon.account.signedOut', JSON.stringify({ at: Date.now(), scope: 'browser', reason }))
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('blocked') }))
    const w = open()
    await settle()
    expect(w.find('[data-tid="signed-out-line"]').text()).toBe(text)
    w.destroy()
  })
})

describe('the line after the console ended the session (KAN-2509)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); sessionStorage.clear() })
  const lines: Array<[string, string, string]> = [
    ['password_changed', 'browser', 'You were signed out because your password changed.'],
    ['password_reset', 'browser', 'You were signed out because your password changed.'],
    ['email_changed', 'browser', 'You were signed out because your email address changed.'],
    ['two_step_changed', 'browser', 'You were signed out because two-step sign-in changed.'],
    ['passkey_changed', 'browser', 'You were signed out because your sign-in methods changed.'],
    ['identity_changed', 'browser', 'You were signed out because your sign-in methods changed.'],
    ['signed_out_everywhere', 'everywhere', 'You were signed out on every device.'],
    ['session_revoked', 'browser', 'This device was signed out from another device.'],
    ['refresh_reuse', 'browser', 'You were signed out to protect your account. Sign in again.'],
    ['staff_action', 'browser', 'You were signed out by Muon3D support.']
  ]
  it.each(lines)('says it for %s', async (reason, scope, text) => {
    sessionStorage.setItem('muon.account.signedOut', JSON.stringify({ at: Date.now(), scope, reason }))
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('blocked') }))
    const w = open()
    await settle()
    expect(w.find('[data-tid="signed-out-line"]').text()).toBe(text)
    expect(w.find('[data-tid="signed-out-line"]').text()).not.toContain('_')
    w.destroy()
  })

  it.each([
    ['account_deleted', 'deleted', 'Your account is being deleted'],
    ['signed_out', 'browser', 'signed out of Muon3D Print and Slice in this browser'],
    ['session_expired', 'browser', 'signed out of Muon3D Print and Slice in this browser'],
    ['a_reason_from_a_newer_console', 'browser', 'signed out of Muon3D Print and Slice in this browser']
  ])('says the existing or generic text for %s, never the raw key', async (reason, scope, part) => {
    sessionStorage.setItem('muon.account.signedOut', JSON.stringify({ at: Date.now(), scope, reason }))
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('blocked') }))
    const w = open()
    await settle()
    expect(w.find('[data-tid="signed-out-line"]').text()).toContain(part)
    expect(w.find('[data-tid="signed-out-line"]').text()).not.toContain(reason)
    w.destroy()
  })

  it('a note up to 15 minutes old still says why, an older one does not', async () => {
    const { readSignedOut } = await import('@/services/account/signed-out-note')
    const at = Date.now()
    sessionStorage.setItem('muon.account.signedOut', JSON.stringify({ at, scope: 'browser', reason: 'password_changed' }))
    expect(readSignedOut(at + 14 * 60 * 1000)?.reason).toBe('password_changed')
    expect(readSignedOut(at + 16 * 60 * 1000)).toBeNull()
  })
})

// KAN-14831: the hosted signed-out view also gets candidates from the public connection.
it('KAN-14831: the signed-out list never claims local presence from an address alone', async () => {
  vi.stubGlobal('location', { protocol: 'https:', hostname: 'control.invalid' })
  try {
    const w = open(true)
    await settle()
    expect(w.get('[data-tid="signed-out-nearby"]').text()).not.toMatch(/on this network|127\./i)
    expect(w.get('[data-tid="nearby-status"]').text()).toBe("This browser can't check")
    w.destroy()
  } finally { vi.unstubAllGlobals() }
})

it('KAN-14831: signed out HTTPS shows Checking without trying the listing', async () => {
  const discovery = await import('@/services/muon-cloud/discovery')
  const secure = vi.spyOn(discovery, 'pageIsSecure').mockReturnValue(true)
  const permission = vi.spyOn(discovery, 'localNetworkPermission').mockResolvedValue('granted')
  const w = open(true)
  try {
    await settle()
    expect(w.get('[data-tid="nearby-status"]').text()).toBe('Not checked yet')
  } finally { w.destroy(); secure.mockRestore(); permission.mockRestore() }
})
