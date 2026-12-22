/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12442: a reload of a printer this browser opened by its address, after the address moved.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import { FiltersPlugin } from '@/plugins/filters'
import type { InstanceConfig } from '@/store/config/types'
import { connectedByAddress, rememberByAddress } from '@/services/muon-cloud/direct-address-state'

const net = vi.hoisted(() => ({ find: vi.fn(), permission: 'granted' }))
vi.mock('@/services/muon-cloud/discovery', async (orig) => ({ ...(await orig<object>()), findById: net.find, localNetworkPermission: async () => net.permission }))
vi.mock('@/services/muon-cloud/ways-in', async (orig) => ({ ...(await orig<object>()), lnaSupported: () => true }))

Vue.use(FiltersPlugin)
const { whereItIsNow } = await import('@/init')

const FERRET = 'fe44'.repeat(16)
const identity = { endpoint_id: FERRET, derived_name: 'ferret', suffix: '80ed' }
const saved = (): InstanceConfig => ({ name: 'Ferret · 80ED', apiUrl: 'http://192.168.2.3', socketUrl: 'ws://192.168.2.3/websocket', active: true, endpointId: FERRET })

beforeEach(() => {
  localStorage.clear()
  net.permission = 'granted'
  net.find.mockReset()
  rememberByAddress(FERRET, '192.168.2.3')
})

describe('the printer a reload starts on', () => {
  it('is where the printer is now, and the saved entry follows it', async () => {
    net.find.mockResolvedValue({ found: { host: '192.168.137.177', identity }, others: [] })
    const list = [saved()]
    expect(await whereItIsNow(list[0], list)).toMatchObject({ apiUrl: 'http://192.168.137.177', socketUrl: 'ws://192.168.137.177/websocket', mdnsHost: 'muon-ferret-80ed.local' })
    expect(net.find.mock.calls[0]).toEqual([['muon-ferret-80ed.local', '192.168.2.3'], FERRET])
    expect(JSON.parse(localStorage.getItem('appInstances')!)[0].apiUrl).toBe('http://192.168.137.177')
    expect(connectedByAddress(FERRET, '192.168.137.177')).toBe(true)
  })

  it('is never another printer that has its old address now', async () => {
    net.find.mockResolvedValue({ found: null, others: [{ host: '192.168.2.3', identity: { endpoint_id: 'other' } }] })
    const list = [saved()]
    expect(await whereItIsNow(list[0], list)).toBeNull()
  })

  it('stays as saved when nothing answers, or the browser has not let the page look', async () => {
    net.find.mockResolvedValue({ found: null, others: [] })
    const list = [saved()]
    expect(await whereItIsNow(list[0], list)).toBe(list[0])
    net.permission = 'prompt'
    net.find.mockClear()
    expect(await whereItIsNow(list[0], list)).toBe(list[0])
    expect(net.find).not.toHaveBeenCalled()
  })
})
