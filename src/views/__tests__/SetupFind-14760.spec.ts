import { shallowMount } from '@vue/test-utils'
import { beforeEach, expect, it, vi } from 'vitest'
import SetupFind from '../SetupFind.vue'
import { findNewPrinters } from '@/services/muon-setup/find'

const client = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn() }))
vi.mock('@/services/muon-setup/route', () => ({ setupClientFor: () => client }))
vi.mock('@/services/muon-cloud/discovery', () => ({ refreshCloudNearby: vi.fn(), setupIdentity: vi.fn() }))
vi.mock('@/services/muon-setup/find', () => ({ findNewPrinters: vi.fn() }))
vi.mock('@/components/muon-setup/SetupWifiSteps.vue', () => ({ default: { name: 'SetupWifiSteps' } }))
const fresh = { id: 'ab'.repeat(32), name: 'New', origin: 'https://printer.invalid' }
const find = vi.mocked(findNewPrinters)
const mount = (name = 'setup-find') => shallowMount(SetupFind, {
  mocks: { $route: { name, fullPath: name, query: { p: fresh.id } } },
  stubs: { 'router-link': true }
})
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }
beforeEach(() => {
  vi.clearAllMocks()
  find.mockResolvedValue([fresh])
})

// A saved printer used to start its own setup client on the hosted page.
it('KAN-14760: Set up here preserves the link and only the finding page starts the one verified printer', async () => {
  const door = mount('setup')
  expect(door.text()).toContain('Set up here')
  expect(find).not.toHaveBeenCalled()
  door.destroy()
  const page = mount()
  await flush()
  expect(find).toHaveBeenCalledWith(fresh.id, expect.any(AbortSignal), undefined)
  expect(client.start).not.toHaveBeenCalled()
  expect(page.get('button').text()).toBe('Set up New · ABAB')
  await page.get('button').trigger('click')
  await flush()
  expect(client.start).toHaveBeenCalledOnce()
  expect(page.text()).toContain(fresh.name)
  page.destroy()
  expect(client.stop).toHaveBeenCalledOnce()
})

it('KAN-14760: setup waits for consent on a plain route and rechecks before starting', async () => {
  find.mockResolvedValueOnce([{ ...fresh, origin: 'http://printer.local' }]).mockResolvedValueOnce([])
  const page = mount()
  await flush()
  expect(client.start).not.toHaveBeenCalled()
  expect(page.text()).toContain("isn't encrypted")
  expect(page.get('button').text()).toBe('Continue without encryption New · ABAB')
  await page.find('button').trigger('click')
  await flush()
  expect(find).toHaveBeenCalledTimes(2)
  expect(client.start).not.toHaveBeenCalled()
  expect(page.text()).toContain("Couldn't verify")
  page.destroy()
})

// Never widen a directed link into an automatic choice of whoever is nearby.
it('KAN-14760: a malformed suffix cannot start the only other printer', async () => {
  const page = shallowMount(SetupFind, {
    mocks: { $route: { name: 'setup-find', fullPath: '/setup/find?id=bad', query: { id: 'bad' } } }
  })
  await flush()
  expect(find).not.toHaveBeenCalled()
  expect(client.start).not.toHaveBeenCalled()
  page.destroy()
})

it.each([1, 2])('KAN-14760: names and suffixes precede setup for %i secure candidates', async count => {
  const choices = [fresh, { ...fresh, id: 'cd'.repeat(32) }].slice(0, count)
  find.mockResolvedValueOnce(choices)
  const page = shallowMount(SetupFind, {
    mocks: { $route: { name: 'setup-find', fullPath: '/setup/find', query: {} } }
  })
  await flush()
  expect(client.start).not.toHaveBeenCalled()
  const buttons = page.findAll('button')
  expect(buttons.length).toBe(count)
  choices.forEach((target, i) => expect(buttons.at(i).text()).toBe('Set up ' + target.name + ' · ' + target.id.slice(-4).toUpperCase()))
  await buttons.at(0).trigger('click')
  await flush()
  expect(find).toHaveBeenLastCalledWith(fresh.id, expect.any(AbortSignal))
  expect(client.start).toHaveBeenCalledOnce()
  page.destroy()
})

it('KAN-14760: a changed identity cannot inherit a press for the same name and origin', async () => {
  find.mockResolvedValueOnce([fresh]).mockResolvedValueOnce([{ ...fresh, id: 'ef'.repeat(32) }])
  const page = mount()
  await flush()
  await page.get('button').trigger('click')
  await flush()
  expect(client.start).not.toHaveBeenCalled()
  expect(page.text()).toContain("Couldn't verify")
  page.destroy()
})
