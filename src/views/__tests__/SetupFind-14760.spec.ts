import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SetupFind from '../SetupFind.vue'
import HotspotSteps from '@/components/muon-setup/HotspotSteps.vue'
import i18n from '@/plugins/i18n'
import { nearbyState, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { appStores } from '@/services/muon-setup/scan'
import { findNewPrinters } from '@/services/muon-setup/find'
import { refreshCloudNearby } from '@/services/muon-cloud/discovery'

const client = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), post: vi.fn(), get: vi.fn(), claimDriver: vi.fn() }))
vi.mock('@/services/muon-setup/route', () => ({ setupClientFor: () => client }))
vi.mock('@/services/muon-setup/client', () => ({ setupClient: () => client, createSetupClient: () => client }))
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
/** Nothing of a set-up left the page: no client of its own, so no claim and no write. */
const sentNothing = () => Object.values(client).forEach(call => expect(call).not.toHaveBeenCalled())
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
  expect(steps.at(1).text()).toContain("Join it only if the printer's screen shows this name. A new printer has no password. If yours asks for one, it's on the screen.")
  expect(steps.at(2).text()).toContain("Set-up opens by itself. If it doesn't, open 10.42.0.1")
  await steps.at(2).get('button').trigger('click')
  expect(writeText).toHaveBeenCalledWith('10.42.0.1')
  expect(page.get(app).text()).toBe('Use the app instead')
  expect(page.text()).not.toContain('connected')
  page.destroy()
})

it('KAN-14760: Set up here preserves the link and only the finding page hands over the one verified printer', async () => {
  const page = mount({ p, id: '85ca' })
  expect(page.text()).toContain('Set up in this browser')
  expect(find).not.toHaveBeenCalled()
  find.mockResolvedValue([fresh])
  await page.get(browser).trigger('click')
  await flush()
  expect(find).toHaveBeenCalledWith(p, expect.any(AbortSignal), '85ca')
  expect(push).not.toHaveBeenCalled()
  expect(page.get('h1').text()).toBe('Set up Osprey')
  expect(page.text()).toContain('Join Muon-osprey-85ca')
  expect(page.text()).not.toContain('Which one')
  expect(page.get(lan).text()).toBe("It's already on your network: go on")
  await page.get(lan).trigger('click')
  await flush()
  // The set-up page is told where it answered and by which full id, before it is opened.
  expect(find).toHaveBeenLastCalledWith(fresh.id, expect.any(AbortSignal))
  expect(note.mock.calls).toEqual([[fresh.origin, fresh.suffix, fresh.id]])
  expect(push.mock.calls).toEqual([[{ path: '/printers/new/85ca', query: { p: fresh.id } }]])
  expect(note.mock.invocationCallOrder[0]).toBeLessThan(push.mock.invocationCallOrder[0])
  page.destroy()
})

it.each(['http://printer.local', 'https://printer.invalid'])('KAN-14760: the finder hands over, and no set-up request ever leaves it (%s)', async origin => {
  find.mockResolvedValue([{ ...fresh, origin }])
  const page = await start({ p })
  expect(page.text()).not.toContain('without encryption')
  await page.get(lan).trigger('click')
  await flush()
  expect(push).toHaveBeenCalledOnce()
  expect(note).toHaveBeenCalledWith(origin, fresh.suffix, fresh.id)
  expect(page.findComponent({ name: 'SetupWifiSteps' }).exists()).toBe(false)
  sentNothing()
  page.destroy()
  sentNothing()
})

it.each([{}, { id: 'bad', p }, { id: '6666' }])('names a printer the code does not name only on its own button (%j)', async query => {
  find.mockResolvedValue([{ ...fresh, name: 'Walnut', suffix: '6666' }])
  const page = await start(query)
  expect(page.get('h1').text()).toBe('Set up your M1')
  expect(page.get(lan).text()).toBe('Walnut · 6666 is on your network: go on')
  const join = page.findAll('ol li').at(1).text()
  expect(join).not.toMatch(/walnut/i)
  expect(join.includes('ends with 6666')).toBe('id' in query && query.id === '6666')
  await page.get(lan).trigger('click')
  await flush()
  expect(push).toHaveBeenCalledWith({ path: '/printers/new/6666', query: { p: fresh.id } })
  page.destroy()
})

it('writes a name in a choice only when it is a printer\'s name', async () => {
  find.mockResolvedValue([{ ...fresh, name: 'Osprey · 85CA (yours)', suffix: '6666' }, { ...fresh, id: 'cd'.repeat(32), name: 'walnut', suffix: '1234' }])
  const page = await start()
  expect(page.findAll('[data-tid="setup-choice"]').wrappers.map(choice => choice.text())).toEqual(['M1 · 6666', 'Walnut · 1234'])
  page.destroy()
})

it.each([1, 2])('KAN-14760: names and suffixes precede setup for %i secure candidates', async count => {
  const choices = [fresh, { ...fresh, name: 'Walnut', id: 'cd'.repeat(32), suffix: '1234' }].slice(0, count)
  find.mockResolvedValueOnce(choices)
  const page = await start()
  expect(push).not.toHaveBeenCalled()
  expect(page.text().includes('Which one is yours?')).toBe(count > 1)
  const buttons = page.findAll(count > 1 ? '[data-tid="setup-choice"]' : lan)
  expect(buttons.length).toBe(count)
  choices.forEach((target, i) => expect(buttons.at(i).text()).toContain(target.name + ' · ' + target.suffix.toUpperCase()))
  const chosen = choices[count - 1]
  find.mockResolvedValueOnce([chosen])
  await buttons.at(count - 1).trigger('click')
  await flush()
  expect(find).toHaveBeenLastCalledWith(chosen.id, expect.any(AbortSignal))
  expect(push.mock.calls).toEqual([[{ path: '/printers/new/' + chosen.suffix, query: { p: chosen.id } }]])
  page.destroy()
})

it('KAN-14760: a printer that names no set-up page is set up on its own Wi-Fi', async () => {
  find.mockResolvedValue([{ ...fresh, suffix: '' }])
  const page = await start({ p })
  expect(page.find(lan).exists()).toBe(false)
  expect(page.text()).toContain('the network that starts with Muon-')
  expect(push).not.toHaveBeenCalled()
  sentNothing()
  page.destroy()
})

// Never widen a directed link into an automatic choice of whoever is nearby.
it('KAN-14760: a malformed suffix cannot start the only other printer', async () => {
  find.mockResolvedValue([fresh])
  const page = await start({ id: 'bad' })
  expect(push).not.toHaveBeenCalled()
  expect(page.get('h1').text()).toBe('Set up your M1')
  expect(page.get(lan).text()).toBe('Osprey · 85CA is on your network: go on')
  sentNothing()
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

it.each([{ id: 'ef'.repeat(32) }, { suffix: '1234' }])('KAN-14760: a changed identity cannot inherit a press for the same name and origin', async change => {
  find.mockResolvedValueOnce([fresh]).mockResolvedValueOnce([{ ...fresh, ...change }])
  const page = await start({ p })
  await page.get(lan).trigger('click')
  await flush()
  expect(push).not.toHaveBeenCalled()
  expect(note).not.toHaveBeenCalled()
  expect(page.text()).toContain("Couldn't reach the same printer. Try again.")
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

// What the radio says of a printer, in the names it uses today: whole, or cut short.
it.each([
  ['muon-m1-maple-85ca', 'Maple · 85ca', { p }, 'Set up Maple'],
  ['muon-m1-mal85ca', 'M1 · 85ca', { p }, 'Set up your M1'],
  ['muon-m1-maple-85ca', 'Maple · 85ca', { id: '85ca' }, 'Set up your M1']
])('heard as %s: the title may say its name, the Wi-Fi step only its four characters', async (localName, display, query, title) => {
  ble.supported = true
  nearbyState.printers.push({ endpointId: fresh.id, localName, display, heardAt: Date.now() } as NearbyPrinter)
  const page = await start(query)
  expect(page.get('h1').text()).toBe(title)
  const dialog = page.getComponent({ name: 'BluetoothSetupDialog' })
  dialog.vm.$emit('input', false)
  await flush()
  const join = page.findAll('ol li').at(1).text()
  expect(join).toContain('starts with Muon- and ends with 85ca')
  expect(join).not.toMatch(/maple/i)
  page.destroy()
})

it('takes no name from a device whose characters were not the same', async () => {
  ble.supported = true
  nearbyState.printers.push({ endpointId: fresh.id, localName: 'muon-m1-maple-85ca', display: 'Maple · 85ca', heardAt: Date.now() } as NearbyPrinter)
  const page = await start({ p })
  const dialog = page.getComponent({ name: 'BluetoothSetupDialog' })
  dialog.vm.$emit('differed', dialog.props('printer'))
  dialog.vm.$emit('input', false)
  await flush()
  expect(page.get('[role="alert"]').text()).toContain('different printer')
  ble.look.mockResolvedValue(null)
  await page.get('[data-tid="setup-retry"]').trigger('click')
  await flush()
  expect(page.get('h1').text()).toBe('Set up your M1')
  expect(page.findAll('ol li').at(1).text()).not.toContain('85ca')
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
