import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ControlTrackpad from '../ControlTrackpad.vue'
import { panelStore } from './panel-fixture'
import { M1_FULL_HEIGHT_SHAPES, M1_KEEP_OUT_SHAPES, M1_NOTCH_Z } from '@/services/control/notch-shape'
import { readNoGo } from '@/services/control/safe-move'

const noGo = readNoGo({}, M1_KEEP_OUT_SHAPES, M1_FULL_HEIGHT_SHAPES, M1_NOTCH_Z)
const bed = { min: [0, 0], max: [200, 200] } as any

function pad (props: Record<string, unknown>) {
  return mount(ControlTrackpad, { propsData: { bed, noGo, ...props }, mocks: { $store: panelStore() } })
}

describe('the trackpad draws the slicer outlines (KAN-9225)', () => {
  it('draws the notch and the outcrop while the plate is low', () => {
    const w = pad({ showNotch: true })
    expect(w.find('[data-tid="trackpad-notch"]').exists()).toBe(true)
    expect(w.find('[data-tid="trackpad-outcrop"]').exists()).toBe(true)
    expect(w.find('[data-tid="trackpad-notch-label"]').exists()).toBe(true)
    w.destroy()
  })

  it('draws the notch by default (callers that do not judge the height keep today\'s drawing)', () => {
    const w = pad({})
    expect(w.find('[data-tid="trackpad-notch"]').exists()).toBe(true)
    w.destroy()
  })

  it('hides the notch and its label, but never the full-height outcrop, once the plate is too high to hit it', () => {
    const w = pad({ showNotch: false })
    expect(w.find('[data-tid="trackpad-notch"]').exists()).toBe(false)
    expect(w.find('[data-tid="trackpad-notch-label"]').exists()).toBe(false)
    expect(w.find('[data-tid="trackpad-outcrop"]').exists()).toBe(true)
    w.destroy()
  })
})
