import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SetupFind from '../SetupFind.vue'
import HotspotSteps from '@/components/muon-setup/HotspotSteps.vue'
import i18n from '@/plugins/i18n'
import { nearbyState, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { appStores } from '@/services/muon-setup/scan'
import { findNewPrinters } from '@/services/muon-setup/find'
import { refreshCloudNearby } from '@/services/muon-cloud/discovery'

const ble = vi.hoisted(() => ({ supported: false, look: vi.fn(), available: vi.fn() }))
vi.mock('@/services/muon-ble/nearby', () => ({ lookNearby: ble.look, nearbyState: { printers: [], radio: 'unknown' } }))
vi.mock('@/services/muon-ble/webBluetooth', () => ({ bluetoothSupport: () => ({ supported: ble.supported }), bluetoothAvailable: ble.available }))
vi.mock('@/services/muon-cloud/discovery', () => ({ refreshCloudNearby: vi.fn(), discoveryState: { cloud: [] } }))
vi.mock('@/services/muon-setup/find', () => ({ findNewPrinters: vi.fn() }))
vi.mock('@/components/muon-ble/BluetoothSetupDialog.vue', () => ({ default: { name: 'BluetoothSetupDialog', props: ['printer', 'wanted', 'value'] } }))
const note = vi.hoisted(() => vi.fn())
vi.mock('@/services/muon-setup/waiting', async importOriginal => ({ ...await importOriginal<object>(), noteFoundNew: note }))
const fresh = { id: 'ab'.repeat(32), name: 'Osprey', origin: 'https://printer.invalid', suffix: '85ca' }
const p = fresh.id.slice(0, 16)
const find = vi.mocked(findNewPrinters)
const push = vi.fn(async () => {})
const mount = (query: object = {}, name = 'setup') => shallowMount(SetupFind, {
  i18n,
  mocks: { $route: { name, fullPath: name, query }, $router: { push } },
  stubs: { 'router-link': true, HotspotSteps }
})
const browser = '[data-tid="setup-browser"]'
const app = 'a[href^="muon3d:"]'
const lan = '[data-tid="setup-network"]'
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }
const start = async (query: object = {}) => {
  const page = mount(query)
  await page.get(browser).trigger('click')
  await flush()
  return page
}
beforeEach(() => {
  vi.clearAllMocks()
  ble.supported = false
  ble.available.mockResolvedValue(true)
  find.mockResolvedValue([])
})
afterEach(() => {
  nearbyState.printers = []
  appStores.android = ''
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it.each(['setup', 'setup-find'])('offers both ways on %s without contacting any printer', async name => {
  vi.useFakeTimers()
  const page = mount({ p, id: '85ca', next: 'junk' }, name)
  await flush()
  expect(page.get('h1').text()).toBe('Set up your M1')
  expect(page.get(browser).text()).toBe('Set up in this browser')
  expect(page.get(app).text()).toBe('Open in the app')
  expect(page.get(app).attributes('href')).toBe('muon3d:///?add=1&p=' + p + '&id=85ca')
  expect(page.find('[data-tid="setup-estop"]').exists()).toBe(false)
  page.get(app).element.addEventListener('click', event => event.preventDefault())
  await page.get(app).trigger('click')
  await vi.advanceTimersByTimeAsync(1499)
  expect(page.text()).not.toContain('coming')
  await vi.advanceTimersByTimeAsync(1)
  expect(page.text()).toContain("Don't have the app yet?")
  expect(page.text()).toContain('The app is coming to the App Store and Google Play')
  expect(refreshCloudNearby).not.toHaveBeenCalled()
  expect(find).not.toHaveBeenCalled()
  expect(ble.look).not.toHaveBeenCalled()
  page.destroy()
})

it('cancels the store prompt when the app takes over', async () => {
  vi.useFakeTimers()
  const page = mount()
  page.get(app).element.addEventListener('click', event => event.preventDefault())
  await page.get(app).trigger('click')
  window.dispatchEvent(new Event('pagehide'))
  await vi.advanceTimersByTimeAsync(2000)
  expect(page.text()).not.toContain('coming')
  page.destroy()
})

it('opens the filtered chooser in the click and pins the full identity in the dialog', async () => {
  ble.supported = true
  const printer = { localName: 'osprey-85ca', endpointId: fresh.id }
  ble.look.mockResolvedValue(printer)
  const page = mount({ p, id: '85CA' })
  const click = page.get(browser).trigger('click')
  expect(ble.look).toHaveBeenCalledWith({ endpointId: p })
  await click
  await flush()
  expect(page.getComponent({ name: 'BluetoothSetupDialog' }).props()).toMatchObject({ printer, wanted: fresh.id, value: true })
  expect(push).not.toHaveBeenCalled()
  page.destroy()
})

it.each([{ p: 'cd'.repeat(8) }, { id: '1234' }])('refuses a different Bluetooth printer for %j', async query => {
  ble.supported = true
  ble.look.mockResolvedValue({ localName: 'osprey-85ca', endpointId: fresh.id })
  const page = await start(query)
  expect(page.findComponent({ name: 'BluetoothSetupDialog' }).exists()).toBe(false)
  expect(page.get('[role="alert"]').text()).toContain('different printer')
  page.destroy()
})

it.each([false, true])('offers retry and Wi-Fi after Bluetooth fails (available %s)', async available => {
  ble.supported = true
  ble.available.mockResolvedValue(available)
  ble.look.mockResolvedValue(null)
  const page = await start({ id: '85ca' })
  expect(page.get('[role="alert"]').text()).toContain(available ? 'Allow Bluetooth' : 'Turn Bluetooth on')
  expect(page.text()).toContain('ends with 85ca')
  await page.get('[data-tid="setup-retry"]').trigger('click')
  expect(ble.look).toHaveBeenCalledTimes(2)
  page.destroy()
})

it('gives three Wi-Fi steps and copies the address without claiming a connection', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText }, userAgent: 'iPhone' })
  const page = await start({ id: '85CA' })
  const steps = page.findAll('ol li')
  expect(steps.length).toBe(3)
  expect(steps.at(0).text()).toContain("Open your phone's Wi-Fi settings")
  expect(steps.at(1).text()).toContain('the network that starts with Muon- and ends with 85ca')
  expect(steps.at(1).text()).toContain("It's on the printer's screen")
  expect(steps.at(2).text()).toContain("Set-up opens by itself. If it doesn't, open 10.42.0.1")
  await steps.at(2).get('button').trigger('click')
  expect(writeText).toHaveBeenCalledWith('10.42.0.1')
  expect(page.get(app).text()).toBe('Use the app instead')
  expect(page.text()).not.toContain('connected')
  page.destroy()
})

it.each(['http://printer.local', 'https://printer.invalid'])('rechecks the one network answer before handoff (%s)', async origin => {
  find.mockResolvedValue([{ ...fresh, origin }])
  const page = await start({ p, id: '85ca' })
  expect(find).toHaveBeenCalledWith(p, expect.any(AbortSignal), '85ca')
  expect(page.get('h1').text()).toBe('Set up Osprey')
  expect(page.text()).toContain('Join Muon-osprey-85ca')
  expect(page.text()).not.toContain('Which one')
  expect(push).not.toHaveBeenCalled()
  expect(page.get(lan).text()).toBe("It's already on your network: go on")
  await page.get(lan).trigger('click')
  await flush()
  expect(find).toHaveBeenLastCalledWith(fresh.id, expect.any(AbortSignal))
  expect(note.mock.calls).toEqual([[origin, fresh.suffix, fresh.id]])
  expect(push.mock.calls).toEqual([[{ path: '/printers/new/85ca', query: { p: fresh.id } }]])
  expect(note.mock.invocationCallOrder[0]).toBeLessThan(push.mock.invocationCallOrder[0])
  page.destroy()
})

it('asks which printer only for multiple answers and respects the choice', async () => {
  const second = { ...fresh, name: 'Walnut', id: 'cd'.repeat(32), suffix: '1234' }
  find.mockResolvedValueOnce([fresh, second]).mockResolvedValueOnce([second])
  const page = await start()
  expect(page.text()).toContain('Which one is yours?')
  const choices = page.findAll('[data-tid="setup-choice"]')
  expect(choices.length).toBe(2)
  expect(choices.at(1).text()).toContain('Walnut')
  await choices.at(1).trigger('click')
  await flush()
  expect(push).toHaveBeenCalledWith({ path: '/printers/new/1234', query: { p: second.id } })
  page.destroy()
})

it('keeps the hotspot way when the printer names no setup page', async () => {
  find.mockResolvedValue([{ ...fresh, suffix: '' }])
  const page = await start({ p })
  expect(page.find(lan).exists()).toBe(false)
  expect(page.text()).toContain('the network that starts with Muon-')
  expect(push).not.toHaveBeenCalled()
  page.destroy()
})

it.each([{ id: 'bad', p }, { id: ['abcd'] }, { id: 'abcd', p: 'unknown' }, { p: p + '&next=bad' }])('discards a foreign code %j as a whole', async query => {
  const page = await start(query)
  expect(page.get(app).attributes('href')).toBe('muon3d:///?add=1')
  expect(find).toHaveBeenCalledWith('', expect.any(AbortSignal), '')
  expect(page.text()).toContain('Join the network that starts with Muon-')
  expect(page.text()).not.toContain('ends with')
  expect(page.find('[role="alert"]').exists()).toBe(false)
  expect(push).not.toHaveBeenCalled()
  page.destroy()
})

it.each([{ id: 'ef'.repeat(32) }, { suffix: '1234' }])('never hands over a changed identity %j', async change => {
  find.mockResolvedValueOnce([fresh]).mockResolvedValueOnce([{ ...fresh, ...change }])
  const page = await start({ p })
  await page.get(lan).trigger('click')
  await flush()
  expect(push).not.toHaveBeenCalled()
  expect(note).not.toHaveBeenCalled()
  expect(page.text()).toContain('Try again')
  page.destroy()
})

it('uses the one matching recent Bluetooth sighting without a chooser', async () => {
  ble.supported = true
  const printer = { endpointId: fresh.id, localName: 'osprey-85ca', heardAt: Date.now() }
  nearbyState.printers.push(printer as NearbyPrinter)
  const page = mount({ p, id: '85ca' })
  expect(page.get('h1').text()).toBe('Set up Osprey')
  await page.get(browser).trigger('click')
  expect(ble.look).not.toHaveBeenCalled()
  expect(page.getComponent({ name: 'BluetoothSetupDialog' }).props('wanted')).toBe(fresh.id)
  page.destroy()
})

it('ignores a network answer that arrives after the page is left', async () => {
  let finish!: (targets: typeof fresh[]) => void
  find.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const page = await start({ p })
  const signal = find.mock.calls[0][1]
  page.destroy()
  finish([fresh])
  await flush()
  expect(signal?.aborted).toBe(true)
  expect(push).not.toHaveBeenCalled()
})

it('offers the configured Android listing only after the wait', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { userAgent: 'Android' })
  appStores.android = 'https://example.invalid/android'
  const page = mount()
  expect(page.get(app).classes()).toContain('main')
  expect(page.find('a[href^="https:"]').exists()).toBe(false)
  page.get(app).element.addEventListener('click', event => event.preventDefault())
  await page.get(app).trigger('click')
  await vi.advanceTimersByTimeAsync(1500)
  expect(page.get('a[href="https://example.invalid/android"]').text()).toBe('Get the app')
  page.destroy()
})

it('lets a retry pick again after a Bluetooth mismatch', async () => {
  ble.supported = true
  const printer = { endpointId: fresh.id, localName: 'osprey-85ca', heardAt: Date.now() }
  nearbyState.printers.push(printer as NearbyPrinter)
  const page = await start({ p })
  const dialog = page.getComponent({ name: 'BluetoothSetupDialog' })
  dialog.vm.$emit('input', false)
  dialog.vm.$emit('another')
  await flush()
  ble.look.mockResolvedValue(null)
  await page.get('[data-tid="setup-retry"]').trigger('click')
  expect(ble.look).toHaveBeenCalledOnce()
  page.destroy()
})

it('makes browser setup the main desktop action and accepts Enter', async () => {
  const page = mount({ id: '85ca' })
  expect(page.get(browser).classes()).toContain('main')
  expect(page.get(app).classes()).toContain('quiet')
  await page.get('h1').trigger('keydown.enter')
  expect(page.findAll('ol li')).toHaveLength(3)
  page.destroy()
})
