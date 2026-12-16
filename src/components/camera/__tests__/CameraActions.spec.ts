import { shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CameraActions from '../CameraActions.vue'
import { EventBus } from '@/eventBus'

/**
 * `loaded` false is server.info not yet loaded; `hasProtection` (default: a status was given) is the printer listing
 * `muon_protection`, so a protected printer with `status` null is still checking.
 */
function mountActions (cameras: unknown[], timelapse = false, phone = false, locked = false, status: unknown = null, loaded = true, hasProtection = status !== null) {
  return shallowMount(CameraActions, {
    mocks: {
      $vuetify: { breakpoint: { mobile: false } },
      $store: {
        state: { protection: { status } },
        getters: {
          'protection/isLocked': locked,
          'server/isMuonPrinter': loaded ? true : null,
          'webcams/getEnabledWebcams': cameras,
          'server/componentSupport': (name: string) => name === 'timelapse' ? timelapse : name === 'muon_protection' && hasProtection
        }
      }
    },
    computed: { isMobileViewport: () => phone },
    stubs: {
      'frame-icon': true,
      'router-link': { props: ['to'], template: '<a :href="to"><slot /></a>' },
      'v-menu': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /><slot /></div>' },
      'v-list': { template: '<div><slot /></div>' },
      'v-list-item': { props: ['to'], template: '<div :data-to="to" @click="$emit(\'click\')"><slot /></div>' },
      'v-list-item-title': { template: '<span><slot /></span>' }
    }
  })
}

describe('Camera header actions', () => {
  afterEach(() => { vi.restoreAllMocks() })

  // The gate came from develop (#868): on a phone the ··· menu holds only the camera settings, so it hides unless this browser may manage cameras.
  // Develop's checking case (hides settings while access is checking) is kept below, on desktop and phone.
  const front = [{ uid: 'front' }]
  const checking = {
    'server.info not loaded': () => mountActions(front, false, false, false, null, false),
    'protection status not yet read': () => mountActions(front, false, false, false, null, true, true)
  }
  const checkingOnPhone = {
    'server.info not loaded': () => mountActions(front, false, true, false, null, false),
    'protection status not yet read': () => mountActions(front, false, true, false, null, true, true)
  }

  it('hides the ··· menu on a phone while locked', () => {
    expect(mountActions(front, false, true, true).find('[data-tid="camera-more"]').exists()).toBe(false)
  })

  it.each(Object.keys(checkingOnPhone))('hides the ··· menu on a phone while access is checking (%s)', key => {
    expect(checkingOnPhone[key as keyof typeof checkingOnPhone]().find('[data-tid="camera-more"]').exists()).toBe(false)
  })

  it.each(Object.keys(checking))('on desktop, hides Camera settings but keeps Full screen while access is checking (%s)', key => {
    const w = checking[key as keyof typeof checking]()
    expect(w.find('[data-tid="camera-more-settings"]').exists()).toBe(false)
    expect(w.find('[data-tid="camera-fullscreen"]').exists()).toBe(true)
  })

  it('shows the ··· menu on a phone to the owner of a printer without protection', () => {
    expect(mountActions(front, false, true, false, null).find('[data-tid="camera-more"]').exists()).toBe(true)
  })

  it('shows nothing when the printer has no camera', () => {
    expect(mountActions([]).find('.camera-actions').exists()).toBe(false)
  })

  it('offers Snapshot and the ··· menu, and Timelapse only when the printer records them', () => {
    const without = mountActions([{ uid: 'front' }])
    expect(without.find('[data-tid="camera-snapshot"]').text()).toBe('Snapshot')
    expect(without.find('[data-tid="camera-timelapse"]').exists()).toBe(false)
    expect(without.find('[data-tid="camera-more"]').exists()).toBe(true)

    const withTimelapse = mountActions([{ uid: 'front' }], true)
    expect(withTimelapse.get('[data-tid="camera-timelapse"]').attributes('href')).toBe('/timelapse')
  })

  it('asks the page for a snapshot and for full screen, and links to the camera settings', async () => {
    const emit = vi.spyOn(EventBus.bus, '$emit')
    const wrapper = mountActions([{ uid: 'front' }])
    await wrapper.get('[data-tid="camera-snapshot"]').trigger('click')
    await wrapper.get('[data-tid="camera-fullscreen"]').trigger('click')
    expect(emit.mock.calls.map(call => call[0])).toEqual(['camera-snapshot', 'camera-fullscreen'])
    expect(wrapper.get('[data-tid="camera-more-settings"]').attributes('data-to')).toBe('/camera?manage=1')
    expect(wrapper.get('[data-tid="camera-fullscreen"]').text()).toContain('F')
  })

  it('has one link to the camera settings, not a second one for adding a camera', () => {
    const wrapper = mountActions([{ uid: 'front' }])
    expect(wrapper.findAll('[data-tid^="camera-more-"]')).toHaveLength(1)
    expect(wrapper.text()).not.toContain('Add a camera')
  })

  it('on a phone leaves Snapshot and Full screen to the picture, and keeps Timelapse and the settings', () => {
    const wrapper = mountActions([{ uid: 'front' }], true, true)
    expect(wrapper.find('[data-tid="camera-snapshot"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="camera-fullscreen"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="camera-timelapse"]').exists()).toBe(true)
    expect(wrapper.find('[data-tid="camera-more-settings"]').exists()).toBe(true)
  })

  it('offers the camera settings only to a browser that may change cameras', () => {
    expect(mountActions([{ uid: 'front' }], false, false, true, { level: 1 }).find('[data-tid="camera-more-settings"]').exists()).toBe(false)
    expect(mountActions([{ uid: 'front' }], false, false, false, { level: 1 }).find('[data-tid="camera-more-settings"]').exists()).toBe(true)
  })
})
