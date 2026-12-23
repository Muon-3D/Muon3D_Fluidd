import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ConnectionSubmenu from '../ConnectionSubmenu.vue'
import LostConnectionBanner from '../LostConnectionBanner.vue'
import BluetoothUnavailableNotice from '../BluetoothUnavailableNotice.vue'
import { FRAME_STATES, facts } from './states'

const tid = (id: string) => `[data-tid="${id}"]`
const mountFrame = (frame: string, props = {}) => mount(ConnectionSubmenu, { propsData: { name: 'Workshop M1', facts: FRAME_STATES[frame].facts, ...props } })

describe('ConnectionSubmenu', () => {
  it('lists Auto and the three routes with badges, lines and actions', () => {
    const w = mountFrame('2.16a')
    expect(w.text()).toContain('Connection · Workshop M1')
    expect(w.get(tid('connection-row-auto')).text()).toContain('Auto (recommended)')
    expect(w.get(tid('connection-badge-lan')).text()).toBe('Active')
    expect(w.get(tid('connection-badge-cloud')).text()).toBe('Standby')
    expect(w.get(tid('connection-badge-ble')).text()).toBe('Available')
    expect(w.find(tid('connection-action-lan')).exists()).toBe(false)
    expect(w.get(tid('connection-action-cloud')).text()).toBe('Connect')
    expect(w.findAll('[role="radio"]')).toHaveLength(4)
    expect(w.get(tid('connection-prefer-auto')).attributes('aria-checked')).toBe('true')
  })

  it('says what was pressed and changes nothing itself', async () => {
    const w = mountFrame('2.16a')
    await w.get(tid('connection-action-cloud')).trigger('click')
    await w.get(tid('connection-prefer-ble')).trigger('click')
    await w.get(tid('connection-prefer-auto')).trigger('click')
    expect(w.emitted('action')).toEqual([[{ route: 'cloud', kind: 'connect' }]])
    expect(w.emitted('prefer')).toEqual([['ble'], ['auto']])
    expect(w.get(tid('connection-prefer-ble')).attributes('aria-checked')).toBe('false')
  })

  it('emits sign-in, link and pair as their own kinds', async () => {
    const signedOut = mountFrame('2.16c')
    await signedOut.get(tid('connection-action-cloud')).trigger('click')
    expect(signedOut.emitted('action')![0]).toEqual([{ route: 'cloud', kind: 'sign-in' }])
    const unpaired = mountFrame('2.16e')
    await unpaired.get(tid('connection-action-ble')).trigger('click')
    expect(unpaired.emitted('action')![0]).toEqual([{ route: 'ble', kind: 'pair' }])
  })

  it('does not let a greyed route be preferred', async () => {
    const w = mountFrame('2.16d')
    const circle = w.get(tid('connection-prefer-cloud'))
    expect(circle.attributes('aria-disabled')).toBe('true')
    await circle.trigger('click')
    expect(w.emitted('prefer')).toBeUndefined()
  })

  it('shows the lost-connection banner while a link has dropped (2.16g)', () => {
    const w = mountFrame('2.16g')
    expect(w.get(tid('lost-connection-text')).text()).toBe('Lost connection · reconnecting over Local network… 3 s')
    expect(mountFrame('2.16a').find(tid('lost-connection')).exists()).toBe(false)
  })

  it('page variant has no menu title and says Automatic, Recommended', () => {
    const w = mountFrame('2.16a', { variant: 'page' })
    expect(w.text()).not.toContain('Connection · Workshop M1')
    expect(w.get(tid('connection-row-auto')).text()).toContain('Automatic')
    expect(w.get(tid('connection-row-auto')).text()).toContain('Recommended')
  })

  it('follows the facts it is given', async () => {
    const w = mountFrame('2.16a')
    await w.setProps({ facts: facts({ sessionMode: 'ble', bluetoothLinkUp: true, bluetoothCarrying: true }) })
    expect(w.get(tid('connection-badge-ble')).text()).toBe('Held')
    expect(w.get(tid('connection-prefer-ble')).attributes('aria-checked')).toBe('true')
  })
})

describe('LostConnectionBanner', () => {
  it('counts what it is told', async () => {
    const w = mount(LostConnectionBanner, { propsData: { route: 'cloud', secondsLeft: 12, next: 'ble' } })
    expect(w.get(tid('lost-connection-text')).text()).toBe('Lost connection · reconnecting over the cloud Cloud… 12 s')
    await w.setProps({ secondsLeft: 11 })
    expect(w.text()).toContain('… 11 s')
    await w.setProps({ secondsLeft: null })
    expect(w.get(tid('lost-connection-text')).text()).toBe('Lost connection · reconnecting over the cloud Cloud…')
    expect(w.attributes('role')).toBe('status')
  })
})

describe('BluetoothUnavailableNotice', () => {
  it('says why and offers the app or Close', async () => {
    const w = mount(BluetoothUnavailableNotice)
    expect(w.text()).toContain("Bluetooth isn't available in this browser")
    expect(w.text()).toContain('Use Chrome or Edge on a computer or Android, or the Muon3D app on iPhone.')
    await w.get(tid('bluetooth-unavailable-get-app')).trigger('click')
    await w.get(tid('bluetooth-unavailable-close')).trigger('click')
    await w.trigger('keydown', { key: 'Escape' })
    expect(w.emitted('get-app')).toHaveLength(1)
    expect(w.emitted('close')).toHaveLength(2)
  })
})
