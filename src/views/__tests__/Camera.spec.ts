import { shallowMount, type Wrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventBus } from '@/eventBus'
import NoWayLine from '@/components/layout/NoWayLine.vue'
import * as stops from '@/services/control/emergency-stop'
import { discoveryState } from '@/services/muon-cloud/discovery'
import Camera, { redactCameraUrl } from '../Camera.vue'
import { cameraPage } from '@/services/camera/page-state'
import type { WebcamConfig } from '@/store/webcams/types'

const infoRequests = vi.hoisted(() => vi.fn())
vi.mock('@/api/socketActions', () => ({ SocketActions: { serverInfo: infoRequests } }))

const front: WebcamConfig = {
  uid: 'front',
  name: 'Front camera',
  source: 'database',
  service: 'webrtc-go2rtc',
  stream_url: 'https://viewer:secret@camera.local/live?token=private&quality=high',
  snapshot_url: '/webcam/snapshot?access_token=private',
  target_fps: 30,
  target_fps_idle: 5,
  rotation: 90,
  flip_horizontal: true
}

const side: WebcamConfig = {
  uid: 'side',
  name: 'Side camera',
  source: 'config'
}

function mountCamera (cameras: WebcamConfig[], cameraId = cameras[0]?.uid, phone = true, locked = false, extra: { manage?: string, protection?: { loaded?: boolean, has: boolean, status: unknown } } = {}): Wrapper<Camera> {
  return shallowMount(Camera, {
    mocks: {
      $vuetify: { breakpoint: { mobile: false } },
      $store: {
        dispatch: vi.fn(),
        getters: {
          'webcams/getEnabledWebcams': cameras,
          'server/componentSupport': (component: string) => component === 'muon_protection' && !!extra.protection?.has,
          'server/isMuonPrinter': extra.protection?.loaded === false ? null : true,
          'protection/isLocked': locked,
          'config/getDisplayName': 'M1'
        },
        state: { printer: { printer: {} }, config: { uiSettings: {} }, protection: { supported: extra.protection?.has ? true : null, status: extra.protection?.status ?? null } }
      }
    },
    computed: {
      cameras: () => cameras,
      camera: () => cameras.find(camera => camera.uid === cameraId) ?? cameras[0] ?? null,
      isMobileViewport: () => phone,
      ...(extra.manage ? { manage: () => extra.manage } : {}),
      facts: () => '',
      hasLights: () => false,
      printerPrinting: () => false,
      printerPaused: () => false
    },
    stubs: {
      'camera-item': true,
      NoWayLine,
      'camera-actions': true,
      'frame-icon': true,
      'camera-settings': { render: (h: any) => h('div', { attrs: { 'data-tid': 'camera-settings-stub' } }) },
      'protected-notice': { render: (h: any) => h('div', { attrs: { 'data-tid': 'protected-notice-stub' } }) },
      'v-dialog': { render (this: any, h: any) { return h('div', { attrs: { role: 'dialog' } }, this.$slots.default) } },
      'router-link': {
        props: { to: [String, Object], custom: Boolean },
        render (this: any, h: any) {
          if (this.custom) return this.$scopedSlots.default({ href: this.to, navigate: () => {} })[0]
          return h('router-link-stub', { attrs: { to: typeof this.to === 'string' ? this.to : JSON.stringify(this.to) } }, this.$slots.default)
        }
      }
    },
    attachTo: document.body
  })
}

describe('Camera stream details on a phone', () => {
  it('makes details reachable without a mode-specific camera stage', async () => {
    const wrapper = mountCamera([front])
    expect(wrapper.get('[data-tid="camera-stage"]').classes()).not.toContain('camera-stage--pro')
    const button = wrapper.get('[data-tid="camera-details-trigger"]')
    expect(wrapper.text()).not.toContain('Pro shows')
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(button.attributes('aria-controls')).toBe('camera-details')

    await button.trigger('click')

    expect(button.attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('#camera-details').text()).toContain('webrtc-go2rtc')
    expect(wrapper.get('#camera-details').text()).toContain('30 fps, 5 idle')
    expect(wrapper.get('#camera-details').text()).not.toContain('secret')
    expect(wrapper.get('#camera-details').text()).not.toContain('private')
    wrapper.destroy()
  })

  it('closes with Escape and returns focus to its native trigger', async () => {
    const wrapper = mountCamera([front])
    const button = wrapper.get('[data-tid="camera-details-trigger"]')
    ;(button.element as HTMLButtonElement).focus()
    await button.trigger('click')
    await wrapper.get('#camera-details').trigger('keydown.esc')
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button.element)
    wrapper.destroy()
  })

  it('shows unknown rather than blank for a camera without details', async () => {
    const wrapper = mountCamera([side])
    await wrapper.get('[data-tid="camera-details-trigger"]').trigger('click')
    expect(wrapper.findAll('#camera-details dd').wrappers.map(value => value.text())).toEqual([
      'Unknown', 'Unknown', 'Unknown', 'Unknown', 'Unknown'
    ])
    wrapper.destroy()
  })

  it('distinguishes an upright camera from missing turn information', async () => {
    const upright: WebcamConfig = {
      ...side,
      rotation: 0,
      flip_horizontal: false,
      flip_vertical: false
    }
    const wrapper = mountCamera([upright])
    await wrapper.get('[data-tid="camera-details-trigger"]').trigger('click')
    expect(wrapper.findAll('#camera-details dd').at(4).text()).toBe('Not turned')
    wrapper.destroy()
  })

  it('shows the selected camera when several cameras are available', async () => {
    const wrapper = mountCamera([front, side], 'side')
    await wrapper.get('[data-tid="camera-details-trigger"]').trigger('click')
    expect(wrapper.get('#camera-details').text()).not.toContain('webrtc-go2rtc')
    wrapper.destroy()
  })

  it('closes on an assistive outside click and returns hidden-panel focus to the trigger', async () => {
    const wrapper = mountCamera([front])
    const button = wrapper.get('[data-tid="camera-details-trigger"]')
    await button.trigger('click')
    expect(document.activeElement).toBe(wrapper.get('#camera-details').element)
    document.body.click()
    await wrapper.vm.$nextTick()
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button.element)
    wrapper.destroy()
  })

  it('keeps focus on a deliberately clicked outside control when closing', async () => {
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    const wrapper = mountCamera([front])
    const button = wrapper.get('[data-tid="camera-details-trigger"]')
    await button.trigger('click')
    outside.focus()
    outside.click()
    await wrapper.vm.$nextTick()
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(outside)
    wrapper.destroy()
    outside.remove()
  })

  it('lists the selected camera\'s stream in a side tile on a desktop', () => {
    const wrapper = mountCamera([front], 'front', false)
    expect(wrapper.find('[data-tid="camera-details-trigger"]').exists()).toBe(false)
    const info = wrapper.get('[data-tid="camera-info"]')
    expect(info.text()).toContain('Front camera')
    expect(info.text()).toContain('webrtc-go2rtc')
    expect(info.text()).toContain('30 fps, 5 idle')
    expect(info.text()).not.toContain('secret')
    expect(info.find('[data-tid="camera-settings"]').attributes('to')).toBe('{"path":"/camera","query":{"manage":"1"}}')
    wrapper.destroy()
  })

  it('redacts usernames, passwords, hashes, and every query value', () => {
    const https = redactCameraUrl('https://viewer:secret@camera.local/live?token=private&quality=high#token')
    expect(https).toBe('https://camera.local/live?token=[redacted]&quality=[redacted]')
    expect(https).not.toContain('viewer')
    expect(https).not.toContain('#token')
    expect(redactCameraUrl('rtsp://user:pass@camera.local/live')).toBe('rtsp://camera.local/live')
  })
})

describe('Camera full screen', () => {
  const toggle = '[data-tid="camera-stage-fullscreen"]'
  const root = document.documentElement
  let wrapper: Wrapper<Camera>
  let current: Element | null
  const change = (element: Element | null) => {
    current = element
    document.dispatchEvent(new Event('fullscreenchange'))
  }
  const enter = vi.fn(async () => change(root))
  const leave = vi.fn(async () => change(null))

  beforeEach(() => {
    current = null
    enter.mockClear()
    leave.mockClear()
    Object.defineProperty(root, 'requestFullscreen', { configurable: true, value: enter })
    Object.defineProperties(document, {
      fullscreenElement: { configurable: true, get: () => current },
      exitFullscreen: { configurable: true, value: leave }
    })
    wrapper = mountCamera([front])
  })

  afterEach(() => {
    wrapper.destroy()
    Reflect.deleteProperty(root, 'requestFullscreen')
    Reflect.deleteProperty(document, 'fullscreenElement')
    Reflect.deleteProperty(document, 'exitFullscreen')
    vi.restoreAllMocks()
    discoveryState.cloudChecked = false
    discoveryState.cloudAt = 0
  })

  it('keeps the whole page including the header and notice, and follows native exit', async () => {
    await wrapper.get(toggle).trigger('click')
    expect(enter).toHaveBeenCalledOnce()
    expect(current).toBe(root)
    expect(wrapper.get(toggle).text()).toBe('Exit full screen')
    change(null)
    await wrapper.vm.$nextTick()
    expect(wrapper.get(toggle).text()).toBe('Full screen')
    expect(leave).not.toHaveBeenCalled()
  })

  it('shows the existing reachability line only in the expanded picture for the current printer', async () => {
    const printer = { id: null, apiUrl: '', name: 'Printer', savedName: 'M1', store: null }
    const target = vi.spyOn(stops, 'openPrinter').mockReturnValue(printer)
    const noWay = vi.spyOn(stops, 'stopHasNoWay').mockReturnValue(true)
    // This network's list has been read: the line says it as a fact (KAN-15010).
    discoveryState.cloudChecked = true
    discoveryState.cloudAt = 1
    expect(wrapper.findComponent(NoWayLine).exists()).toBe(false)
    await wrapper.get(toggle).trigger('click')
    expect(wrapper.get('[data-tid="stop-no-way"]').text()).toContain("This browser can't reach M1.")
    expect(noWay).toHaveBeenCalledWith(printer, true)
    expect(target).toHaveBeenCalledWith(wrapper.vm.$store)
    await wrapper.get(toggle).trigger('click')
    expect(leave).toHaveBeenCalledOnce()
    expect(wrapper.findComponent(NoWayLine).exists()).toBe(false)
  })

  it.each(['missing', 'rejected', 'throws'])('leaves the page usable with one explanation when fullscreen is %s', async kind => {
    const message = vi.spyOn(EventBus, '$emit')
    if (kind === 'missing') Reflect.deleteProperty(root, 'requestFullscreen')
    if (kind === 'rejected') enter.mockRejectedValueOnce(new Error())
    if (kind === 'throws') enter.mockImplementationOnce(() => { throw new Error() })
    await wrapper.get(toggle).trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.get(toggle).text()).toBe('Full screen')
    expect(wrapper.find('.camera-stage--full').exists()).toBe(false)
    expect(wrapper.get('[data-tid="camera-details-trigger"]').element.closest('[inert]')).toBeNull()
    expect(message).toHaveBeenCalledOnce()
    expect(message.mock.calls[0][0]).toBe('Full screen is unavailable in this browser.')
    await wrapper.setData({ streamError: true })
    expect(wrapper.find(toggle).exists()).toBe(false)
    expect(leave).not.toHaveBeenCalled()
  })

  it('keeps Exit when the stream ends and restores the page with Escape', async () => {
    await wrapper.get(toggle).trigger('click')
    await wrapper.setData({ streamError: true })
    expect(wrapper.get(toggle).text()).toBe('Exit full screen')
    expect(wrapper.get('.camera-stage__item').element.closest('[inert]')).not.toBeNull()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await wrapper.vm.$nextTick()
    expect(wrapper.find(toggle).exists()).toBe(false)
    expect(leave).toHaveBeenCalledOnce()
  })

  it.each([true, false])('isolates the chips and details until native exit (phone %s)', async phone => {
    wrapper.destroy()
    wrapper = mountCamera([front, side], 'front', phone)
    const covered = ['camera-chips', phone ? 'camera-details-trigger' : 'camera-info']
    await wrapper.get(toggle).trigger('click')
    for (const tid of covered) expect(wrapper.get(`[data-tid="${tid}"]`).element.closest('[inert]')).not.toBeNull()
    expect(wrapper.get(toggle).element.closest('[inert]')).toBeNull()
    change(null)
    await wrapper.vm.$nextTick()
    for (const tid of covered) expect(wrapper.get(`[data-tid="${tid}"]`).element.closest('[inert]')).toBeNull()
  })

  it('does not call a stale frame live or offer its actions, then recovers without leaving full screen', async () => {
    await wrapper.get(toggle).trigger('click')
    await wrapper.setProps({ inert: '' })
    expect(wrapper.find('[data-tid="camera-live"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="camera-stage-snapshot"]').exists()).toBe(false)
    expect(wrapper.get(toggle).element.closest('[inert]')).toBeNull()
    await wrapper.setData({ streamError: true })
    expect(wrapper.get('[data-tid="camera-retry"]').element.closest('[inert]')).not.toBeNull()
    expect(wrapper.get(toggle).element.closest('[inert]')).toBeNull()
    await wrapper.setProps({ inert: undefined })
    expect(wrapper.get('[data-tid="camera-retry"]').element.closest('[inert]')).toBeNull()
    await wrapper.get('[data-tid="camera-retry"]').trigger('click')
    expect(wrapper.get('[data-tid="camera-stage-snapshot"]').element.closest('[inert]')).toBeNull()
    expect(wrapper.get(toggle).text()).toBe('Exit full screen')
  })

  it('allows another attempt after refusal and follows browser history exit', async () => {
    enter.mockRejectedValueOnce(new Error())
    await wrapper.get(toggle).trigger('click')
    await wrapper.vm.$nextTick()
    await wrapper.get(toggle).trigger('click')
    expect(enter).toHaveBeenCalledTimes(2)
    expect(wrapper.get(toggle).text()).toBe('Exit full screen')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await wrapper.vm.$nextTick()
    expect(wrapper.get(toggle).text()).toBe('Full screen')
    expect(leave).toHaveBeenCalledOnce()
  })

  it('leaves full screen before the page enters the back-forward cache', async () => {
    await wrapper.get(toggle).trigger('click')
    window.dispatchEvent(new Event('pagehide'))
    await wrapper.vm.$nextTick()
    expect(wrapper.get(toggle).text()).toBe('Full screen')
    expect(leave).toHaveBeenCalledOnce()
  })

  it('exits when switching printers', async () => {
    await wrapper.get(toggle).trigger('click')
    wrapper.vm.onPrinterSwitch()
    expect(leave).toHaveBeenCalledOnce()
  })

  it('exits when the last camera disappears', async () => {
    await wrapper.get(toggle).trigger('click')
    Object.defineProperty(wrapper.vm, 'camera', { value: null })
    wrapper.vm.onCameraChange()
    expect(leave).toHaveBeenCalledOnce()
  })

  it('leaves the camera fullscreen on navigation', async () => {
    await wrapper.get(toggle).trigger('click')
    wrapper.destroy()
    expect(leave).toHaveBeenCalledOnce()
  })

  it('leaves a different fullscreen element alone', async () => {
    await wrapper.get(toggle).trigger('click')
    change(document.body)
    await wrapper.vm.$nextTick()
    expect(wrapper.get(toggle).text()).toBe('Full screen')
    await wrapper.get(toggle).trigger('click')
    expect(leave).not.toHaveBeenCalled()
  })

  it('allows only one outstanding request and cancels it on page hide', async () => {
    let finish!: () => void
    const request = new Promise<void>(resolve => { finish = resolve })
    enter.mockImplementationOnce(() => request)
    await wrapper.get(toggle).trigger('click')
    expect(wrapper.get(toggle).text()).toBe('Full screen')
    await wrapper.get(toggle).trigger('click')
    expect(enter).toHaveBeenCalledOnce()
    window.dispatchEvent(new Event('pagehide'))
    change(root)
    finish()
    await request
    await wrapper.vm.$nextTick()
    expect(current).toBeNull()
    expect(wrapper.get(toggle).text()).toBe('Full screen')
    expect(leave).toHaveBeenCalledOnce()
  })

  it('releases a request that completes after navigation', async () => {
    let complete!: () => void
    const request = new Promise<void>(resolve => {
      complete = () => {
        change(root)
        resolve()
      }
    })
    Object.defineProperty(root, 'requestFullscreen', { value: () => request })
    await wrapper.get(toggle).trigger('click')
    expect(wrapper.get(toggle).text()).toBe('Full screen')
    expect(wrapper.find('.camera-stage--full').exists()).toBe(false)
    wrapper.destroy()
    complete()
    await request
    expect(document.fullscreenElement).toBeNull()
    expect(leave).toHaveBeenCalledOnce()
  })
})

describe('Camera v3 layout', () => {
  it('shows camera chips only when there is more than one camera', () => {
    const one = mountCamera([front], 'front', false)
    expect(one.find('[data-tid="camera-chips"]').exists()).toBe(false)
    one.destroy()

    const two = mountCamera([front, side], 'side', false)
    const chips = two.findAll('[data-tid="camera-chips"] a')
    expect(chips.wrappers.map(chip => chip.text())).toEqual(['Front camera', 'Side camera'])
    expect(chips.at(1).attributes('aria-current')).toBe('page')
    expect(chips.at(0).attributes('aria-current')).toBeUndefined()
    expect(chips.at(0).attributes('href')).toBe('/camera/front')
    two.destroy()
  })

  it('puts Snapshot and Full screen on the stream', () => {
    const wrapper = mountCamera([front], 'front', false)
    const stage = wrapper.get('[data-tid="camera-stage"]')
    expect(stage.find('[data-tid="camera-stage-snapshot"]').text()).toBe('Snapshot')
    expect(stage.find('[data-tid="camera-stage-fullscreen"]').text()).toBe('Full screen')
    expect(stage.find('[data-tid="camera-live"]').text()).toContain('30 fps')
    wrapper.destroy()
  })

  it('says so in the tile when the stream does not load, and draws it again on Retry', async () => {
    const wrapper = mountCamera([front], 'front', false)
    const stage = wrapper.get('[data-tid="camera-stage"]')
    const img = document.createElement('img')
    stage.element.appendChild(img)
    img.dispatchEvent(new Event('error'))
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-tid="camera-error"]').text()).toContain("Can't reach Front camera")
    expect(wrapper.find('[data-tid="camera-live"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="camera-stage-snapshot"]').exists()).toBe(false)
    const before = wrapper.get('camera-item-stub').element
    await wrapper.get('[data-tid="camera-retry"]').trigger('click')
    expect(wrapper.find('[data-tid="camera-error"]').exists()).toBe(false)
    expect(wrapper.get('camera-item-stub').element).not.toBe(before)
    wrapper.destroy()
  })

  it('names the printer under the page title and clears it on leaving', () => {
    const wrapper = mountCamera([front], 'front', false)
    expect(cameraPage.subtitle).toBe('Live view of M1')
    wrapper.destroy()
    expect(cameraPage.subtitle).toBe('')
  })

  it('offers to add a camera when the printer has none, and says nothing about a live view', () => {
    const wrapper = mountCamera([], undefined, false)
    expect(cameraPage.subtitle).toBe('')
    expect(wrapper.find('[data-tid="camera-tile"]').exists()).toBe(false)
    const empty = wrapper.get('[data-tid="camera-empty"]')
    expect(empty.text()).toContain('This printer has no camera set up')
    expect(empty.get('router-link-stub').attributes('to')).toBe('{"path":"/camera","query":{"manage":"add"}}')
    expect(empty.text()).not.toContain('built-in')
    wrapper.destroy()
  })

  describe('the camera settings over the page (?manage)', () => {
    const settings = (w: Wrapper<Camera>) => w.find('[data-tid="camera-settings-stub"]').exists()
    const notice = (w: Wrapper<Camera>) => w.find('protectednotice-stub').exists()
    const waiting = (w: Wrapper<Camera>) => w.text().includes('Checking access')

    it('opens for the owner of a printer without protection, with nothing to wait for', () => {
      const w = mountCamera([], undefined, false, false, { manage: '1', protection: { has: false, status: null } })
      expect([settings(w), notice(w), waiting(w)]).toEqual([true, false, false])
      w.destroy()
    })

    it('fails closed before server.info has loaded: no settings, no Add, whatever the protection state', () => {
      const w = mountCamera([], undefined, false, false, { manage: 'add', protection: { loaded: false, has: false, status: null } })
      expect([settings(w), notice(w), waiting(w)]).toEqual([false, false, true])
      expect(w.find('[data-tid="camera-add"]').exists()).toBe(false)
      w.destroy()
    })

    it('shows no Camera settings link before access is known or to a locked browser, and shows it to an owner', () => {
      const link = (w: Wrapper<Camera>) => w.find('[data-tid="camera-settings"]').exists()
      const unknown = mountCamera([front], 'front', false, false, { protection: { loaded: false, has: false, status: null } })
      const locked = mountCamera([front], 'front', false, true, { protection: { has: true, status: { level: 'protected' } } })
      const owner = mountCamera([front], 'front', false, false, { protection: { has: false, status: null } })
      expect([link(unknown), link(locked), link(owner)]).toEqual([false, false, true])
      unknown.destroy(); locked.destroy(); owner.destroy()
    })

    it('waits while the protection status is still loading', () => {
      const w = mountCamera([], undefined, false, false, { manage: '1', protection: { has: true, status: null } })
      expect([settings(w), notice(w), waiting(w)]).toEqual([false, false, true])
      w.destroy()
    })

    it('fails closed: a status that never arrives shows an error with Retry, never the settings', async () => {
      vi.useFakeTimers()
      const w = mountCamera([], undefined, false, false, { manage: '1', protection: { has: true, status: null } })
      vi.advanceTimersByTime(3100)
      await w.vm.$nextTick()
      expect(settings(w)).toBe(false)
      expect(w.find('[data-tid="camera-access-failed"]').exists()).toBe(true)
      expect(w.text()).toContain("Couldn't check access")
      expect(w.find('[data-tid="camera-access-retry"]').exists()).toBe(true)
      vi.useRealTimers()
      w.destroy()
    })

    it('offers Retry on the empty page once the status has not come in time, and Retry asks again', async () => {
      vi.useFakeTimers()
      const w = mountCamera([], undefined, false, false, { protection: { has: true, status: null } })
      expect(w.text()).toContain('Checking who may add a camera')
      expect(w.find('[data-tid="camera-empty-retry"]').exists()).toBe(false)
      vi.advanceTimersByTime(3100)
      await w.vm.$nextTick()
      expect(w.find('[data-tid="camera-add"]').exists()).toBe(false)
      await w.get('[data-tid="camera-empty-retry"]').trigger('click')
      expect((w.vm.$store.dispatch as any).mock.calls.map((c: unknown[]) => c[0])).toContain('protection/init')
      vi.useRealTimers()
      w.destroy()
    })

    it('Retry asks for server.info while it has not loaded, and never for protection the printer may lack', async () => {
      vi.useFakeTimers()
      const w = mountCamera([], undefined, false, false, { protection: { loaded: false, has: false, status: null } })
      vi.advanceTimersByTime(3100)
      await w.vm.$nextTick()
      await w.get('[data-tid="camera-empty-retry"]').trigger('click')
      expect(infoRequests).toHaveBeenCalledTimes(1)
      expect((w.vm.$store.dispatch as any).mock.calls.map((c: unknown[]) => c[0])).not.toContain('protection/init')
      vi.useRealTimers()
      w.destroy()
    })

    it('shows no Add a camera while protection is on the printer and its status is unknown', () => {
      const w = mountCamera([], undefined, false, false, { protection: { has: true, status: null } })
      expect(w.find('[data-tid="camera-add"]').exists()).toBe(false)
      w.destroy()
    })

    it('shows the protected notice, not the settings, to a locked browser', () => {
      const w = mountCamera([], undefined, false, true, { manage: '1', protection: { has: true, status: { level: 'protected' } } })
      expect([settings(w), notice(w), waiting(w)]).toEqual([false, true, false])
      w.destroy()
    })

    it('opens for an owner once the status has arrived', () => {
      const w = mountCamera([], undefined, false, false, { manage: 'add', protection: { has: true, status: { level: 'protected' } } })
      expect([settings(w), notice(w), waiting(w)]).toEqual([true, false, false])
      w.destroy()
    })

    it('names the dialog by its heading', async () => {
      const w = mountCamera([], undefined, false, false, { manage: '1' })
      await w.vm.$nextTick()
      await w.vm.$nextTick()
      const dialog = w.get('[role="dialog"]')
      const label = dialog.attributes('aria-labelledby')
      expect(label).toBe('camera-manage-title')
      expect(document.getElementById(label!)?.textContent).toBe('Camera settings')
      w.destroy()
    })

    it('is closed with no ?manage', () => {
      const w = mountCamera([], undefined, false)
      expect(settings(w)).toBe(false)
      w.destroy()
    })
  })

  it('offers no way to add a camera to a browser that is not the owner', () => {
    const wrapper = mountCamera([], undefined, false, true)
    const empty = wrapper.get('[data-tid="camera-empty"]')
    expect(empty.find('router-link-stub').exists()).toBe(false)
    expect(empty.text()).not.toContain('add it here')
    expect(empty.text()).toContain('owner')
    wrapper.destroy()
  })
})
