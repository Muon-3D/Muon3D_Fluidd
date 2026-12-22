/** KAN-9628: only a printer open over WebTransport gets the session viewer; every other route keeps its own. */
import { shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import CameraItem from '../CameraItem.vue'
import SessionCamera from '../SessionCamera.vue'
import { WT_API_URL } from '@/services/muon-cloud/origin'

const camera = (over: Record<string, unknown> = {}) => ({ uid: 'a', service: 'mjpegstreamer-adaptive', snapshot_url: '/webcam/?action=snapshot', stream_url: '/webcam/?action=stream', ...over })

function item (apiUrl: string, over: Record<string, unknown> = {}) {
  Object.defineProperty(document, 'URL', { configurable: true, get: () => 'https://control.muon3d.com/' })
  return shallowMount(CameraItem, {
    propsData: { camera: camera(over) },
    mocks: {
      $store: { state: { config: { apiUrl, uiSettings: { general: {} } }, server: {} } },
      $filters: { startCase: (v: string) => v.replace(/(^|-)(\w)/g, (_m, _d, c) => ` ${c.toUpperCase()}`).trim() }
    },
    stubs: { 'router-link': true, 'v-sheet': { template: '<div><slot /></div>' }, 'v-icon': true }
  })
}

afterEach(() => { Reflect.deleteProperty(document, 'URL') })

describe('which viewer', () => {
  it('over WebTransport, the printer camera of any stream type with a picture address comes through the session', () => {
    for (const service of ['mjpegstreamer', 'mjpegstreamer-adaptive', 'webrtc-go2rtc', 'hlsstream']) {
      const view = item(WT_API_URL, { service })
      expect((view.vm as any).cameraComponent).toBe(SessionCamera)
      expect((view.vm as any).insecure).toBe('')
    }
  })

  it('a camera with no picture address keeps the plain line', () => {
    const view = item(WT_API_URL, { snapshot_url: '', stream_url: '/webcam/webrtc' })
    expect(view.text()).toContain('The camera is not available over this connection yet.')
  })

  it('on the secure name route the camera type keeps its own viewer', () => {
    const view = item('https://printer.example')
    expect((view.vm as any).cameraComponent).not.toBe(SessionCamera)
    expect((view.vm as any).carried).toBe(false)
  })
})
