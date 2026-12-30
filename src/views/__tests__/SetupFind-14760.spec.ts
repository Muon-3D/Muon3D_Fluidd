import { shallowMount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import SetupFind from '../SetupFind.vue'
import { findNewPrinters } from '@/services/muon-setup/find'

const client = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), post: vi.fn(), get: vi.fn(), claimDriver: vi.fn() }))
vi.mock('@/services/muon-setup/route', () => ({ setupClientFor: () => client }))
vi.mock('@/services/muon-cloud/discovery', () => ({ refreshCloudNearby: vi.fn(), setupIdentity: vi.fn() }))
vi.mock('@/services/muon-setup/find', () => ({ findNewPrinters: vi.fn() }))
vi.mock('@/components/muon-setup/SetupWifiSteps.vue', () => ({ default: { name: 'SetupWifiSteps' } }))
const note = vi.hoisted(() => vi.fn())
vi.mock('@/services/muon-setup/waiting', () => ({ noteFoundNew: note }))
const fresh = { id: 'ab'.repeat(32), name: 'New', origin: 'https://printer.invalid', suffix: '1a2b' }
const find = vi.mocked(findNewPrinters)
const push = vi.fn(async () => {})
const mount = (name = 'setup-find') => shallowMount(SetupFind, {
  mocks: { $route: { name, fullPath: name, query: { p: fresh.id } }, $router: { push } },
  stubs: { 'router-link': true }
})
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }
beforeEach(() => {
  vi.clearAllMocks()
  find.mockResolvedValue([fresh])
})

// A saved printer used to start its own setup client on the hosted page.
/** Nothing of a set-up left the finder: no client of its own, so no claim and no write. */
const sentNothing = () => Object.values(client).forEach(call => expect(call).not.toHaveBeenCalled())

it('KAN-14760: Set up here preserves the link and only the finding page hands over the one verified printer', async () => {
  const door = mount('setup')
  expect(door.text()).toContain('Set up here')
  expect(find).not.toHaveBeenCalled()
  door.destroy()
  const page = mount()
  await flush()
  expect(find).toHaveBeenCalledWith(fresh.id, expect.any(AbortSignal), undefined)
  expect(push).not.toHaveBeenCalled()
  expect(page.get('button').text()).toBe('Set up New · ABAB')
  await page.get('button').trigger('click')
  await flush()
  // The set-up page is told where it answered and by which full id, before it is opened.
  expect(note.mock.calls).toEqual([[fresh.origin, fresh.suffix, fresh.id]])
  expect(push.mock.calls).toEqual([[{ path: '/printers/new/1a2b', query: { p: fresh.id } }]])
  expect(note.mock.invocationCallOrder[0]).toBeLessThan(push.mock.invocationCallOrder[0])
  page.destroy()
})

it.each(['http://printer.local', 'https://printer.invalid'])('KAN-14760: the finder hands over, and no set-up request ever leaves it (%s)', async origin => {
  find.mockResolvedValue([{ ...fresh, origin }])
  const page = mount()
  await flush()
  expect(page.text()).not.toContain('without encryption')
  await page.get('button').trigger('click')
  await flush()
  expect(push).toHaveBeenCalledOnce()
  expect(page.findComponent({ name: 'SetupWifiSteps' }).exists()).toBe(false)
  sentNothing()
  page.destroy()
  sentNothing()
})

it('KAN-14760: a printer that names no set-up page is set up on its own Wi-Fi', async () => {
  find.mockResolvedValue([{ ...fresh, suffix: '' }])
  const page = mount()
  await flush()
  await page.get('button').trigger('click')
  await flush()
  expect(push).not.toHaveBeenCalled()
  expect(page.text()).toContain('Join its Wi-Fi to set it up.')
  sentNothing()
  page.destroy()
})

// Never widen a directed link into an automatic choice of whoever is nearby.
it('KAN-14760: a malformed suffix cannot start the only other printer', async () => {
  const page = shallowMount(SetupFind, {
    mocks: { $route: { name: 'setup-find', fullPath: '/setup/find?id=bad', query: { id: 'bad' } } }
  })
  await flush()
  expect(find).not.toHaveBeenCalled()
  expect(push).not.toHaveBeenCalled()
  page.destroy()
})

it.each([1, 2])('KAN-14760: names and suffixes precede setup for %i secure candidates', async count => {
  const choices = [fresh, { ...fresh, id: 'cd'.repeat(32) }].slice(0, count)
  find.mockResolvedValueOnce(choices)
  const page = shallowMount(SetupFind, {
    mocks: { $route: { name: 'setup-find', fullPath: '/setup/find', query: {} }, $router: { push } }
  })
  await flush()
  expect(push).not.toHaveBeenCalled()
  const buttons = page.findAll('button')
  expect(buttons.length).toBe(count)
  choices.forEach((target, i) => expect(buttons.at(i).text()).toBe('Set up ' + target.name + ' · ' + target.id.slice(-4).toUpperCase()))
  await buttons.at(0).trigger('click')
  await flush()
  expect(find).toHaveBeenLastCalledWith(fresh.id, expect.any(AbortSignal))
  expect(push).toHaveBeenCalledOnce()
  page.destroy()
})

it('KAN-14760: a changed identity cannot inherit a press for the same name and origin', async () => {
  find.mockResolvedValueOnce([fresh]).mockResolvedValueOnce([{ ...fresh, id: 'ef'.repeat(32) }])
  const page = mount()
  await flush()
  await page.get('button').trigger('click')
  await flush()
  expect(push).not.toHaveBeenCalled()
  expect(page.text()).toContain("Couldn't verify")
  page.destroy()
})
