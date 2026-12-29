/**
 * @vitest-environment-options { "url": "https://control.e2e.test/" }
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import store from '@/store'
import { cloudApi, storeToken, type NearbyAnswer } from '@/services/muon-cloud/api'
import { discoveryState, NEARBY_WAIT_MS, refreshCloudNearby } from '@/services/muon-cloud/discovery'
import { cloudState } from '@/services/muon-cloud/state'
import { stopRoutes } from '@/services/control/stop-ways'
import { afterFirstPaint } from '@/services/startup/idle'
import { cancelNearbyRetry, installPrinterPages, openPrinterAt, printerPagesState, slugForInstance } from '..'

vi.mock('@/services/startup/idle', () => ({ afterFirstPaint: vi.fn() }))
vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))

const id = 'ab'.repeat(32)
const saved = { name: 'Test', apiUrl: 'http://printer.local', socketUrl: 'ws://printer.local/websocket', active: false, endpointId: id }
const slug = slugForInstance(saved)
const route = { params: { printer: slug } }
const secure = 'abcdefghijklmnopqrst.muonlan.net'
const row = { printer_id: id, name: saved.name, model: 'M1', linked: false, secure_name: secure }
const wt = { ...row, secure_name: null, local_addrs: ['192.168.1.20'], wt: { port: 7128, cert_hashes: ['a'.repeat(43) + '='] } }
const connect = vi.fn()
const direct = vi.fn()
const cloud = vi.fn()
const noWay = () => stopRoutes.noWay!({ id, name: saved.name, apiUrl: saved.apiUrl, store: null })
const tick = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('WebTransport', class {})
  vi.stubGlobal('Request', class {})
  vi.stubGlobal('navigator', { userAgent: 'Firefox', onLine: true })
  localStorage.clear()
  sessionStorage.clear()
  storeToken(null)
  route.params.printer = slug
  store.replaceState({ ...store.state, config: { ...store.state.config, instances: [saved], apiUrl: '' } })
  Object.assign(cloudState, { ready: true, printers: [], account: null })
  Object.assign(discoveryState, { cloudChecked: false, cloudAt: 0, cloudFailed: false, cloud: [], lastListed: [] })
  Object.assign(printerPagesState, { reason: null, notOpened: null })
  vi.spyOn(cloudApi, 'nearby').mockResolvedValue({ printers: [] })
  vi.spyOn(cloudApi, 'nearby6').mockResolvedValue(null)
  connect.mockResolvedValue({ ok: true })
  installPrinterPages({ currentRoute: route, afterEach: vi.fn() } as never, {
    activateLocalPrinter: direct,
    activateCloudPrinter: cloud,
    secure: { connectInPlace: connect, connectByAddress: direct, permissionLine: () => null, openFailureLine: () => null }
  })
})

afterEach(async () => {
  route.params.printer = 'left'
  await vi.advanceTimersByTimeAsync(NEARBY_WAIT_MS)
  cancelNearbyRetry(slug)
  storeToken(null)
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function paint () {
  await tick()
  expect(cloudApi.nearby).not.toHaveBeenCalled()
  for (const [run] of vi.mocked(afterFirstPaint).mock.calls) run()
  await tick()
  expect(cloudApi.nearby).toHaveBeenCalledOnce()
  expect(cloudApi.nearby6).toHaveBeenCalledOnce()
}

for (const session of ['signed in', 'signed out']) {
  it(`KAN-14760: saved page ${session} reads once after paint and explains an empty list`, async () => {
    if (session === 'signed in') {
      storeToken('test')
      cloudState.account = { id: 'test' } as never
    }
    const opening = openPrinterAt(slug)
    expect(noWay()).toBe(false)
    await paint()
    expect(printerPagesState.notOpened?.line).toContain("doesn't see Test on the same network")
    expect(printerPagesState.notOpened?.line).toContain('Chrome')
    expect(await opening).toBe(false)
    expect(noWay()).toBe(session === 'signed out')
    await vi.advanceTimersByTimeAsync(65000)
    await openPrinterAt(slug)
    expect(cloudApi.nearby).toHaveBeenCalledOnce()
    expect(direct).not.toHaveBeenCalled()
  })
}

it('KAN-14760: a failed nearby read explains the service failure and proves no absence', async () => {
  vi.mocked(cloudApi.nearby).mockRejectedValue(new Error('offline'))
  const opening = openPrinterAt(slug)
  await paint()
  expect(noWay()).toBe(false)
  expect(printerPagesState.notOpened?.line).toContain("can't reach Muon3D")
  expect(await opening).toBe(false)
  expect(direct).not.toHaveBeenCalled()
})

function slow () {
  let answer!: (value: NearbyAnswer) => void
  vi.mocked(cloudApi.nearby).mockReturnValue(new Promise(resolve => { answer = resolve }))
  return answer
}

it('KAN-14760: a slow list leaves the page usable and corrects its words when finally empty', async () => {
  const answer = slow()
  const opening = openPrinterAt(slug)
  await paint()
  await vi.advanceTimersByTimeAsync(NEARBY_WAIT_MS)
  expect(await opening).toBe(false)
  expect(printerPagesState.notOpened?.line).toContain("hasn't answered yet")
  expect(noWay()).toBe(false)
  answer({ printers: [] })
  await tick()
  expect(printerPagesState.notOpened?.line).toContain("doesn't see Test on the same network")
  expect(printerPagesState.reason).toBe(printerPagesState.notOpened?.line)
  expect(noWay()).toBe(true)
  expect(cloudApi.nearby).toHaveBeenCalledOnce()
})

for (const [way, listed] of [['secure name', row], ['WebTransport', wt]] as const) {
  it(`KAN-14760: late ${way} opens only the saved id among two printers with one name`, async () => {
    const answer = slow()
    const opening = openPrinterAt(slug)
    await paint()
    await vi.advanceTimersByTimeAsync(NEARBY_WAIT_MS)
    expect(await opening).toBe(false)
    answer({ printers: [{ ...row, printer_id: 'cd'.repeat(32) }, listed] })
    await tick()
    expect(connect).toHaveBeenCalledOnce()
    expect(connect).toHaveBeenCalledWith(expect.objectContaining({ printerId: id, name: listed.secure_name }))
    expect(printerPagesState.notOpened).toBeNull()
    expect(cloud).not.toHaveBeenCalled()
    expect(direct).not.toHaveBeenCalled()
  })
}

it('KAN-14760: leaving the page during the read prevents a late open or explanation', async () => {
  const answer = slow()
  const opening = openPrinterAt(slug)
  await paint()
  route.params.printer = 'other'
  answer({ printers: [row] })
  await tick()
  expect(await opening).toBe(false)
  expect(connect).not.toHaveBeenCalled()
  expect(printerPagesState.notOpened).toBeNull()
})

it('KAN-14760: an in-flight Home read suffices and a namesake alone opens nothing', async () => {
  const answer = slow()
  const home = refreshCloudNearby()
  const opening = openPrinterAt(slug)
  for (const [run] of vi.mocked(afterFirstPaint).mock.calls) run()
  expect(cloudApi.nearby).toHaveBeenCalledOnce()
  answer({ printers: [{ ...row, printer_id: 'cd'.repeat(32) }] })
  await home
  expect(await opening).toBe(false)
  expect(connect).not.toHaveBeenCalled()
})

it('KAN-14760: the first empty answer does not rule out a WebTransport way still being read', async () => {
  let answer!: (value: NearbyAnswer) => void
  vi.mocked(cloudApi.nearby6).mockReturnValue(new Promise(resolve => { answer = resolve }))
  const opening = openPrinterAt(slug)
  await paint()
  expect(noWay()).toBe(false)
  answer({ printers: [wt] })
  await tick()
  expect(await opening).toBe(true)
  expect(connect).toHaveBeenCalledWith(expect.objectContaining({ printerId: id, name: null }))
  expect(direct).not.toHaveBeenCalled()
})

it('KAN-14760: the first answer can open the saved printer before the second one arrives', async () => {
  let finish!: (value: null) => void
  vi.mocked(cloudApi.nearby6).mockReturnValue(new Promise(resolve => { finish = resolve }))
  vi.mocked(cloudApi.nearby).mockResolvedValue({ printers: [row] })
  const opening = openPrinterAt(slug)
  await paint()
  expect(connect).toHaveBeenCalledWith(expect.objectContaining({ printerId: id, name: secure }))
  finish(null)
  expect(await opening).toBe(true)
})

it('KAN-14760: after the wait a late route stays off a different page', async () => {
  const answer = slow()
  const opening = openPrinterAt(slug)
  await paint()
  await vi.advanceTimersByTimeAsync(NEARBY_WAIT_MS)
  expect(await opening).toBe(false)
  route.params.printer = 'other'
  printerPagesState.notOpened = { slug: 'other', line: 'Other', ask: false }
  answer({ printers: [wt] })
  await tick()
  expect(connect).not.toHaveBeenCalled()
  expect(printerPagesState.notOpened?.line).toBe('Other')
})

// KAN-14760: a saved secure name can stop resolving before the current list arrives.
it('KAN-14760: a replacement secure name for the same open printer wins after the saved one fails', async () => {
  const old = 'bbbbbbbbbbbbbbbbbbbb.muonlan.net'
  const named = { ...saved, apiUrl: 'https://' + old, socketUrl: 'wss://' + old + '/websocket' }
  store.replaceState({ ...store.state, config: { ...store.state.config, instances: [named] } })
  route.params.printer = slugForInstance(named)
  const answer = slow()
  connect.mockResolvedValueOnce({ ok: false, why: 'unreachable' })
  const opening = openPrinterAt(route.params.printer)
  await paint()
  expect(await opening).toBe(false)
  expect(connect).toHaveBeenCalledWith(expect.objectContaining({ name: old }))
  answer({ printers: [{ ...row, access: 'open' }] })
  await tick()
  expect(connect).toHaveBeenLastCalledWith(expect.objectContaining({ name: secure, printerId: id }))
  expect(printerPagesState.notOpened).toBeNull()
  expect(direct).not.toHaveBeenCalled()
})

// The browser can have WebTransport while the list has no private address it can use.
it('KAN-14760: unusable WebTransport is explained at once without promising another answer', async () => {
  vi.mocked(cloudApi.nearby).mockResolvedValue({ printers: [{ ...wt, local_addrs: [] }] })
  const opening = openPrinterAt(slug)
  await paint()
  expect(await opening).toBe(false)
  expect(printerPagesState.notOpened?.line).toContain('no usable local address')
  expect(printerPagesState.notOpened?.line).toContain('network')
  expect(connect).not.toHaveBeenCalled()
  expect(direct).not.toHaveBeenCalled()
})
