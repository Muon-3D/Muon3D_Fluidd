import { enableAutoDestroy, shallowMount } from '@vue/test-utils'
import Vue from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import HotspotManagerCard from '../HotspotManagerCard.vue'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { refusedHere } from '@/services/wifi/panel-only'
import { hotspotState, normalizeStations } from '@/services/hotspot/model'

const apShowCredentials = vi.fn()
const apDeviceStatus = vi.fn()
const apModify = vi.fn()
const apUp = vi.fn()
const apDown = vi.fn()
const apChange = vi.fn()
const apStations = vi.fn()

vi.mock('@/aux_api/useAuxApi', () => ({
  useAuxApi: () => ({
    ap: {
      wifiStatusWifiApDeviceStatusGet: apDeviceStatus,
      apShowCredentialsWifiApShowGet: apShowCredentials,
      apModifyWifiApModifyPost: apModify,
      apUpWifiApUpPost: apUp,
      apDownWifiApDownPost: apDown
    },
    apChange,
    apStations
  })
}))

// The card reads this at import; a test sets `value` to put the page on the
// printer's hotspot.
const hotspot = vi.hoisted(() => ({ value: false }))
vi.mock('@/aux_api/useHotspotCheck', () => ({
  useHotspotCheck: () => ({ onHotspot: hotspot })
}))

// The printer's access mode and who this browser is (`muon_access` get). The
// hotspot password and join code follow it (I-890, D-272).
const accessGet = vi.fn()
vi.mock('@/services/muon-access/api', async () => ({
  ...(await vi.importActual<typeof import('@/services/muon-access/api')>('@/services/muon-access/api')),
  currentPrinterAccess: () => ({ get: accessGet })
}))

const access = (entry: 'open' | 'protected', level: 'signed-out-guest' | 'signed-in-guest' | 'member' | 'admin') => ({
  owner: { kind: 'none' }, entry, you: { level, role: 'viewer', trusted: false, principal: 'test' }
})

const emit = vi.fn()
vi.mock('@/eventBus', () => ({
  EventBus: { $emit: (...args: unknown[]) => emit(...args) }
}))

const dispatch = vi.fn()

/** `locked`: MuonOS network protection is on and this browser has no identity. */
const mocks = (locked = false) => ({
  $t: (key: string) => key,
  $store: { getters: { 'protection/isLocked': locked }, dispatch }
})

/** Moonraker's refusal, as axios hands it to the card. */
const refused = (message: string) => Object.assign(new Error('Request failed with status code 403'), {
  response: { status: 403, statusText: 'Forbidden', data: { error: { code: 403, message } } }
})

const panelOnly = () => Object.assign(new Error('Request failed with status code 403'), {
  response: { status: 403, statusText: 'Forbidden', data: { detail: 'panel_only' } }
})

// A card polls on a real interval until destroyed. Without this, a wrapper
// from one test keeps calling the Aux API during the next.
enableAutoDestroy(afterEach)

describe('HotspotManagerCard', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    hotspot.value = false
    hotspotState.stations = null
    accessGet.mockReset()
    accessGet.mockResolvedValue(access('open', 'signed-out-guest'))
    apStations.mockReset()
    apStations.mockRejectedValue({ response: { status: 404 } })
    apModify.mockResolvedValue({ data: { status: 'modified', ssid: 'Muon-M1' } })
    apUp.mockResolvedValue({ data: { status: 'activation-requested' } })
    apDown.mockResolvedValue({ data: { status: 'deactivation-requested' } })
    apDeviceStatus.mockResolvedValue({
      data: {
        device: 'ap0',
        device_type: 'wifi',
        state: 'connected',
        connection: 'ap0-con'
      }
    })
    apShowCredentials.mockResolvedValue({
      data: {
        ssid: 'Muon-M1',
        password: null,
        autoconnect: true,
        security_enabled: true
      }
    })
  })

  it('keeps the hotspot key out of account autofill when hidden or shown', async () => {
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await new Promise(resolve => setTimeout(resolve, 0))
    const key = () => wrapper.get('[data-tid=hotspot-key]')
    await wrapper.setData({ passwordVisible: true })
    expect(key().attributes('type')).toBe('text')
    expect(key().attributes('label')).toBe('Wi-Fi key')
    expect(key().attributes('aria-label')).toBe('Wi-Fi key, shown')
    expect(key().attributes('autocomplete')).toBe('off')
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    hidden.mockRestore()
    await wrapper.vm.$nextTick()
    expect(key().attributes('type')).toBe('password')
    expect(key().attributes('autocomplete')).toBe('off')
  })

  it('says whose password it is, and leaves the name as it was typed', async () => {
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(wrapper.get('.hs__form small').text()).toBe('app.wifi.hotspot_key_hint')
    expect(wrapper.get('[data-tid=hotspot-name]').attributes()).toMatchObject({
      autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false'
    })
  })

  it('lists who is on the hotspot when the printer says (KAN-4297)', async () => {
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await new Promise(resolve => setTimeout(resolve, 0))
    hotspotState.stations = normalizeStations({
      up: true,
      count: 2,
      auto_off_at: null,
      clients: [
        { name: 'Jack phone', ip: '10.42.0.7', mac: 'aa:bb:cc:••:••:ef', connected_s: 720, signal_dbm: -52, you: true },
        { name: null, ip: '10.42.0.9', mac: '11:22:33:••:••:99', connected_s: 30, signal_dbm: null, you: false }
      ]
    })
    await wrapper.vm.$nextTick()
    // The count inside the card is gone (KAN-9222): the rail/tab count shows it once.
    expect(wrapper.find('[data-tid="hotspot-badge"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="hotspot-state"]').exists()).toBe(false)
    const rows = wrapper.findAll('[data-tid="hotspot-client"]')
    expect(rows).toHaveLength(2)
    expect(rows.at(0).text()).toContain('Jack phone')
    expect(rows.at(0).text()).toContain('This device')
    expect(rows.at(0).find('[data-tid="hotspot-client-ip"]').text()).toBe('10.42.0.7')
    expect(rows.at(0).find('[data-tid="hotspot-client-mac"]').text()).toBe('aa:bb:cc:••:••:ef')
    expect(rows.at(0).find('[data-tid="hotspot-client-connected"]').text()).toBe('connected 12 min')
    expect(rows.at(0).find('[data-tid="hotspot-client-signal"]').text()).toBe('-52 dBm')
    expect(rows.at(1).text()).toContain('Unnamed device')
    expect(rows.at(1).text()).not.toContain('This device')
  })

  it('renders a client name as plain text, never as markup', async () => {
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await new Promise(resolve => setTimeout(resolve, 0))
    hotspotState.stations = normalizeStations({
      up: true,
      count: 1,
      auto_off_at: null,
      clients: [{ name: '<img src=x onerror=alert(1)>', ip: '10.42.0.7', mac: 'aa:bb:cc:••:••:ef', connected_s: 5, signal_dbm: -60, you: false }]
    })
    await wrapper.vm.$nextTick()
    const row = wrapper.find('[data-tid="hotspot-client"]')
    expect(row.find('img').exists()).toBe(false)
    expect(row.text()).toContain('<img src=x onerror=alert(1)>')
  })

  it('shows no count in the card on a printer that sends no client list (the rail shows it), the empty line when nobody is on, and nothing when down', async () => {
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await new Promise(resolve => setTimeout(resolve, 0))
    hotspotState.stations = normalizeStations({ up: true, count: 1, auto_off_at: null })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-tid="hotspot-badge"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="hotspot-devices-count"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="hotspot-clients"]').exists()).toBe(false)
    hotspotState.stations = normalizeStations({ up: true, count: 0, auto_off_at: null })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-tid="hotspot-devices-count"]').text()).toBe('No devices connected')
    hotspotState.stations = normalizeStations({ up: false, count: 0, auto_off_at: null })
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-tid="hotspot-devices"]').exists()).toBe(false)
  })

  it('reflects an unsecured hotspot reported by the API', async () => {
    apShowCredentials.mockResolvedValueOnce({
      data: {
        ssid: 'Muon-M1',
        password: null,
        autoconnect: true,
        security_enabled: false
      }
    })
    const wrapper = shallowMount(HotspotManagerCard, {
      mocks: mocks()
    })

    await new Promise(resolve => setTimeout(resolve, 0))

    expect((wrapper.vm as any).form.securityEnabled).toBe(false)
  })

  it('refuses an invalid key without quoting its characters or sending it on Enter', async () => {
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await new Promise(resolve => setTimeout(resolve, 0))
    await wrapper.get('[data-tid=hotspot-edit]').trigger('click')
    wrapper.vm.form.password = 'example-ß'
    const message = wrapper.vm.passwordRules[0](wrapper.vm.form.password)
    expect(message).not.toBe(true)
    expect(message).not.toContain('ß')
    wrapper.get('[data-tid=hotspot-key]').vm.$emit('keydown', new KeyboardEvent('keydown', { key: 'Enter' }))
    await wrapper.vm.$nextTick()
    expect(apModify).not.toHaveBeenCalled()
    expect(apChange).not.toHaveBeenCalled()
  })

  it('masks an editable hotspot key and discards changes on pagehide', async () => {
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await new Promise(resolve => setTimeout(resolve, 0))
    await wrapper.get('[data-tid="hotspot-edit"]').trigger('click')
    expect(wrapper.find('v-form-stub').exists()).toBe(false)
    expect(wrapper.get('[data-tid=hotspot-key]').attributes('type')).toBe('password')
    wrapper.vm.form.password = 'correct horse'
    window.dispatchEvent(new Event('pagehide'))
    expect(wrapper.vm.form.password).toBe('')
  })

  it('updates the hotspot switch when the device changes outside Fluidd', async () => {
    vi.useFakeTimers()
    apDeviceStatus
      .mockResolvedValueOnce({
        data: {
          device: 'ap0',
          device_type: 'wifi',
          state: 'connected',
          connection: 'ap0-con'
        }
      })
      .mockResolvedValueOnce({
        data: {
          device: 'ap0',
          device_type: 'wifi',
          state: 'disconnected',
          connection: null
        }
      })
    const wrapper = shallowMount(HotspotManagerCard, {
      mocks: mocks()
    })

    await vi.advanceTimersByTimeAsync(0)
    await wrapper.vm.$nextTick()
    expect((wrapper.vm as any).apState).toBe(true)

    await vi.advanceTimersByTimeAsync(1000)
    await wrapper.vm.$nextTick()

    expect((wrapper.vm as any).apState).toBe(false)
    wrapper.destroy()
    vi.useRealTimers()
  })

  it('does not rewrite or reload hotspot credentials just to turn it off', async () => {
    const wrapper = shallowMount(HotspotManagerCard, {
      mocks: mocks()
    })
    await new Promise(resolve => setTimeout(resolve, 10))
    await wrapper.vm.$nextTick()

    await (wrapper.vm as any).confirmToggle()

    expect(apDown).toHaveBeenCalledTimes(1)
    expect(apModify).not.toHaveBeenCalled()
    expect(apShowCredentials).toHaveBeenCalledTimes(1)
    expect((wrapper.vm as any).apState).toBe(false)
  })

  it('keeps the password setter enabled when the API redacts the current password', async () => {
    const wrapper = shallowMount(HotspotManagerCard, {
      mocks: mocks()
    })

    await wrapper.vm.$nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))

    expect((wrapper.vm as any).form).toEqual({
      ssid: 'Muon-M1',
      password: '',
      securityEnabled: true
    })
  })

  it('keeps the password setter enabled after saving a new password', async () => {
    const wrapper = shallowMount(HotspotManagerCard, {
      mocks: mocks()
    })
    await new Promise(resolve => setTimeout(resolve, 0))

    const card = wrapper.vm as any
    card.form.password = 'new-password'
    await card.$nextTick()
    await card.applyChanges()
    await card.$nextTick()

    expect(apModify).toHaveBeenCalledWith({
      ssid: 'Muon-M1',
      password: 'new-password'
    })
    expect(card.form.securityEnabled).toBe(true)
  })

  it('queues hotspot activation only once after saving while it is off', async () => {
    apDeviceStatus.mockResolvedValue({
      data: {
        device: 'ap0',
        device_type: 'wifi',
        state: 'disconnected',
        connection: null
      }
    })
    const wrapper = shallowMount(HotspotManagerCard, {
      mocks: mocks()
    })
    await new Promise(resolve => setTimeout(resolve, 0))

    const card = wrapper.vm as any
    card.form.password = 'new-password'
    await card.$nextTick()
    await card.confirmApply()

    expect(apModify).toHaveBeenCalledTimes(1)
    expect(apUp).toHaveBeenCalledTimes(1)
  })

  describe('hotspot password and join code follow the access mode (I-890, D-272)', () => {
    const SECRET = 'secret-key'
    const withKey = () => apShowCredentials.mockResolvedValue({ data: { ssid: 'Muon-M1', password: SECRET, autoconnect: true, security_enabled: true } })

    const mounted = async () => {
      withKey()
      const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
      await new Promise(resolve => setTimeout(resolve, 0))
      await wrapper.vm.$nextTick()
      return wrapper
    }

    const expectShown = (wrapper: Awaited<ReturnType<typeof mounted>>) => {
      expect((wrapper.vm as any).QrValue).toBe(`WIFI:T:WPA;S:Muon-M1;P:${SECRET};;`)
      expect(wrapper.find('qrcode-vue-stub').exists()).toBe(true)
      expect(wrapper.find('[data-tid="hotspot-password-value"]').text()).toBe(SECRET)
    }

    const expectHidden = (wrapper: Awaited<ReturnType<typeof mounted>>) => {
      expect((wrapper.vm as any).QrValue).toBe('')
      expect((wrapper.vm as any).form.password).toBe('')
      expect(wrapper.find('qrcode-vue-stub').exists()).toBe(false)
      expect(wrapper.find('[data-tid="hotspot-password-value"]').exists()).toBe(false)
      expect(wrapper.html()).not.toContain(SECRET)
    }

    it('OPEN: anyone who reaches Control sees them, signed in or not', async () => {
      for (const level of ['signed-out-guest', 'signed-in-guest'] as const) {
        accessGet.mockResolvedValue(access('open', level))
        expectShown(await mounted())
      }
    })

    it('LOCKED-DOWN: a guest, signed in or not, sees neither, and the key is not kept in the card', async () => {
      for (const level of ['signed-out-guest', 'signed-in-guest'] as const) {
        accessGet.mockResolvedValue(access('protected', level))
        expectHidden(await mounted())
      }
    })

    it('LOCKED-DOWN: the owner and members see them', async () => {
      for (const level of ['member', 'admin'] as const) {
        accessGet.mockResolvedValue(access('protected', level))
        expectShown(await mounted())
      }
    })

    it('a printer with no access settings is OPEN, so its key shows', async () => {
      const { AccessUnavailable } = await import('@/services/muon-access/api')
      accessGet.mockRejectedValue(new AccessUnavailable())
      expectShown(await mounted())
    })

    it('hides the key when the printer is asked and does not say, never on a guess', async () => {
      accessGet.mockRejectedValue(Object.assign(new Error('refused'), { status: 403 }))
      expectHidden(await mounted())
    })

    it('an open hotspot has no key to hide: its join code draws for a guest too', async () => {
      accessGet.mockResolvedValue(access('protected', 'signed-in-guest'))
      apShowCredentials.mockResolvedValue({ data: { ssid: 'Muon-M1', autoconnect: true, security_enabled: false } })
      const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
      await new Promise(resolve => setTimeout(resolve, 0))
      expect((wrapper.vm as any).QrValue).toBe('WIFI:S:Muon-M1;T:nopass;H:false;;')
    })
  })

  describe('under network protection (SEC-8, legacy level)', () => {
    it('says it is protected, and asks the Aux API nothing', async () => {
      vi.useFakeTimers()
      const wrapper = shallowMount(HotspotManagerCard, {
        mocks: mocks(true)
      })
      await vi.advanceTimersByTimeAsync(3000)

      expect(wrapper.find('protectednotice-stub').exists()).toBe(true)
      expect(wrapper.find('[data-tid=hotspot-body]').exists()).toBe(false)
      expect(wrapper.find('[data-tid=hotspot-switch]').attributes('disabled')).toBe('true')
      expect(apDeviceStatus).not.toHaveBeenCalled()
      expect(apShowCredentials).not.toHaveBeenCalled()
      wrapper.destroy()
    })

    it('disables the switch when protection comes on after the card has loaded', async () => {
      const $store = Vue.observable({ getters: { 'protection/isLocked': false }, dispatch })
      const wrapper = shallowMount(HotspotManagerCard, {
        mocks: { $t: (key: string) => key, $store }
      })
      await new Promise(resolve => setTimeout(resolve, 10))
      expect(wrapper.find('[data-tid=hotspot-switch]').attributes('disabled')).toBeUndefined()

      $store.getters['protection/isLocked'] = true
      await wrapper.vm.$nextTick()

      expect(wrapper.find('[data-tid=hotspot-switch]').attributes('disabled')).toBe('true')
      expect(wrapper.find('protectednotice-stub').exists()).toBe(true)
      wrapper.destroy()
    })

    it('loads the hotspot settings it skipped once protection comes off', async () => {
      // Mounted while locked, the card never asked for its settings. The status
      // poll resumes on its own, but only reads the state, so without this the
      // SSID stayed empty and the switch disabled until the page was reloaded.
      const $store = Vue.observable({ getters: { 'protection/isLocked': true }, dispatch })
      const wrapper = shallowMount(HotspotManagerCard, { mocks: { $t: (key: string) => key, $store } })
      await new Promise(resolve => setTimeout(resolve, 10))
      expect(apShowCredentials).not.toHaveBeenCalled()

      $store.getters['protection/isLocked'] = false
      await wrapper.vm.$nextTick()
      await new Promise(resolve => setTimeout(resolve, 10))

      expect(apShowCredentials).toHaveBeenCalledTimes(1)
      expect((wrapper.vm as any).apCredentials?.ssid).toBe('Muon-M1')
    })

    it('does not toast a refused load nobody asked for', async () => {
      // Opening the Wi-Fi page directly can mount the card before the level has
      // arrived. The refusal is expected; the notice explains it a moment later.
      apDeviceStatus.mockRejectedValue(refused("'/server/aux/wifi/ap/device/status' is protected on this printer."))
      shallowMount(HotspotManagerCard, { mocks: mocks() })
      await new Promise(resolve => setTimeout(resolve, 10))

      expect(emit).not.toHaveBeenCalled()
      expect(dispatch).toHaveBeenCalledWith('protection/onRefused')
    })

    it('a toggle the printer keeps refusing as busy (409) says so in words, never the raw text (KAN-7498)', async () => {
      vi.useFakeTimers()
      apDown.mockRejectedValue({ response: { status: 409, data: { detail: 'at most 4 Wi-Fi operations may be in flight at once' } } })
      const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
      await vi.advanceTimersByTimeAsync(10)

      const done = (wrapper.vm as any).confirmToggle()
      await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 8000)
      await done

      expect(apDown).toHaveBeenCalledTimes(5)
      expect(emit).toHaveBeenCalledWith('app.wifi.msg.hotspot.toggle_error app.wifi.msg.busy', { type: 'error', timeout: 5000 })
      expect(JSON.stringify(emit.mock.calls)).not.toContain('in flight')
      wrapper.destroy()
    })

    it("shows Moonraker's reason when a toggle is refused, and asks for the level again", async () => {
      const reason = "'/server/aux/wifi/ap/down' is protected on this printer."
      apDown.mockRejectedValueOnce(refused(reason))
      const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
      await new Promise(resolve => setTimeout(resolve, 10))

      await (wrapper.vm as any).confirmToggle()

      expect(emit).toHaveBeenCalledWith(
        `app.wifi.msg.hotspot.toggle_error ${reason}`,
        { type: 'error', timeout: 5000 }
      )
      expect(dispatch).toHaveBeenCalledWith('protection/onRefused')
      expect((wrapper.vm as any).apState).toBe(true)
      wrapper.destroy()
    })
  })

  describe('join code', () => {
    const credentials = (data: Record<string, unknown>) => {
      apShowCredentials.mockResolvedValueOnce({ data: { ssid: 'Muon-M1', autoconnect: true, ...data } })
    }

    const mounted = async () => {
      const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
      await new Promise(resolve => setTimeout(resolve, 0))
      await wrapper.vm.$nextTick()
      return wrapper
    }

    it('draws none for a secured hotspot whose key the API redacts, and says where it is', async () => {
      credentials({ password: null, security_enabled: true })
      const wrapper = await mounted()

      // Never T:nopass: that would send a phone to an open network that does not exist.
      expect((wrapper.vm as any).QrValue).toBe('')
      expect(wrapper.find('qrcode-vue-stub').exists()).toBe(false)
      expect(wrapper.text()).toContain('app.wifi.hotspot_code_on_printer')
    })

    it('draws none when the API says neither the key nor whether one is set', async () => {
      credentials({ password: null })
      const wrapper = await mounted()

      expect((wrapper.vm as any).QrValue).toBe('')
    })

    it('draws a WPA join code and shows the key when the printer reports it (KAN-9222)', async () => {
      credentials({ password: 'secret-key' })
      const wrapper = await mounted()

      expect((wrapper.vm as any).QrValue).toBe('WIFI:T:WPA;S:Muon-M1;P:secret-key;;')
      expect(wrapper.find('qrcode-vue-stub').exists()).toBe(true)
      expect(wrapper.find('qrcode-vue-stub').attributes('value')).toBe('WIFI:T:WPA;S:Muon-M1;P:secret-key;;')
      expect((wrapper.vm as any).form.password).toBe('secret-key')
      expect(wrapper.find('[data-tid="hotspot-password-value"]').text()).toBe('secret-key')
      expect(wrapper.text()).not.toContain('app.wifi.hotspot_code_on_printer')
    })

    it('draws an open-network code, escaped, only for a hotspot the API says is open', async () => {
      apShowCredentials.mockResolvedValueOnce({
        data: { ssid: 'Muon;M1', password: null, autoconnect: true, security_enabled: false }
      })
      const wrapper = await mounted()

      expect((wrapper.vm as any).QrValue).toBe('WIFI:S:Muon\\;M1;T:nopass;H:false;;')
      expect(wrapper.find('qrcode-vue-stub').exists()).toBe(true)
      expect(wrapper.text()).not.toContain('app.wifi.hotspot_code_on_printer')
    })
  })

  describe('on the printer\'s hotspot', () => {
    it('asks before turning the hotspot off, and says why', async () => {
      hotspot.value = true
      const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
      await new Promise(resolve => setTimeout(resolve, 10))

      await (wrapper.vm as any).requestToggle()
      await wrapper.vm.$nextTick()

      expect(apDown).not.toHaveBeenCalled()
      expect((wrapper.vm as any).showToggleWarningDialog).toBe(true)
      // The dialog only opens on the hotspot, so its warning must not be
      // hidden there (it was, behind v-if="!onHotspot").
      expect(wrapper.text()).toContain('app.wifi.modal.warning.message')
    })

    it('turns the hotspot off at once from anywhere else', async () => {
      const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
      await new Promise(resolve => setTimeout(resolve, 10))

      await (wrapper.vm as any).requestToggle()

      expect(apDown).toHaveBeenCalledTimes(1)
      expect((wrapper.vm as any).showToggleWarningDialog).toBe(false)
    })
  })
})

describe('HotspotManagerCard over Iroh (07 §3)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    apDeviceStatus.mockResolvedValue({ data: { device: 'ap0', device_type: 'wifi', state: 'connected', connection: 'ap0-con' } })
    apShowCredentials.mockResolvedValue({ data: { ssid: 'Muon-M1', password: null, autoconnect: true, security_enabled: true } })
  })

  afterEach(() => {
    printerTransportBinding.remote = false
    vi.useRealTimers()
  })

  it('reads the hotspot over muon-link and shows its form, never the Aux device status', async () => {
    printerTransportBinding.remote = true
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(5000)

    expect(apShowCredentials).toHaveBeenCalledTimes(1)
    expect(apDeviceStatus).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('app.wifi.remote_read_only')
    expect(wrapper.find('[data-tid="hotspot-edit"]').exists()).toBe(true)
    // The route cannot say whether it is up: two plain buttons in place of the switch, and a line saying why.
    expect(wrapper.find('[data-tid="hotspot-turn-on"]').exists()).toBe(true)
    expect(wrapper.find('[data-tid="hotspot-turn-off"]').exists()).toBe(true)
    expect(wrapper.find('[data-tid="hotspot-state-unknown"]').exists()).toBe(true)
    wrapper.destroy()
  })

  it('asks before turning it on, then sends the one call', async () => {
    printerTransportBinding.remote = true
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)

    await wrapper.find('[data-tid="hotspot-turn-on"]').trigger('click')
    expect((wrapper.vm as any).showToggleWarningDialog).toBe(true)
    expect(apUp).not.toHaveBeenCalled()

    await (wrapper.vm as any).confirmToggle()
    expect(apUp).toHaveBeenCalledTimes(1)
    expect(apDown).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('changes the name through /change, never /modify, after a warning', async () => {
    printerTransportBinding.remote = true
    apChange.mockResolvedValue({ status: 202, data: { id: 'c1' } })
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    const vm = wrapper.vm as any
    vm.toggleEditing()
    vm.form.ssid = 'Muon-New'
    await vm.requestApplyChanges()
    expect(vm.showChangeWarningDialog).toBe(true)
    expect(apChange).not.toHaveBeenCalled()

    await vm.confirmApply()
    expect(apChange).toHaveBeenCalledWith({ ssid: 'Muon-New' })
    expect(apModify).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('says so, in place of the form, when this muon-link has no hotspot route', async () => {
    printerTransportBinding.remote = true
    apShowCredentials.mockRejectedValueOnce({ response: { status: 404, data: 'Not Found' } })
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)

    expect(wrapper.find('[data-tid="hotspot-route-problem"]').text()).toContain("can't change the hotspot over this connection yet")
    expect(wrapper.find('[data-tid="hotspot-body"]').exists()).toBe(false)
    wrapper.destroy()

    apShowCredentials.mockRejectedValueOnce({ response: { status: 404, data: { error: 'not_found' } } })
    const wrapperJson = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)

    expect(wrapperJson.find('[data-tid="hotspot-route-problem"]').text()).toContain("can't change the hotspot over this connection yet")
    expect(wrapperJson.find('[data-tid="hotspot-body"]').exists()).toBe(false)
    wrapperJson.destroy()
  })

  it('renames an already-open hotspot over Bluetooth without refusing as panel-only (KAN-2767)', async () => {
    printerTransportBinding.remote = true
    apShowCredentials.mockResolvedValueOnce({ data: { ssid: 'Muon-Open', password: null, autoconnect: true, security_enabled: false } })
    apChange.mockResolvedValue({ status: 202, data: { id: 'c2' } })
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    const vm = wrapper.vm as any
    vm.toggleEditing()
    vm.form.ssid = 'Muon-Open-2'
    await vm.confirmApply()

    expect(apChange).toHaveBeenCalledWith({ ssid: 'Muon-Open-2' })
    expect(apModify).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('keeps security enabled on a secured hotspot over Bluetooth if a typed password is cleared back to empty (KAN-2767)', async () => {
    printerTransportBinding.remote = true
    apChange.mockResolvedValue({ status: 202, data: { id: 'c3' } })
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    const vm = wrapper.vm as any
    vm.toggleEditing()
    vm.form.ssid = 'Muon-Renamed'
    vm.form.password = 'temp'
    await vm.$nextTick()
    vm.form.password = ''
    await vm.$nextTick()
    expect(vm.form.securityEnabled).toBe(true)

    await vm.confirmApply()
    expect(apChange).toHaveBeenCalledWith({ ssid: 'Muon-Renamed' })
    wrapper.destroy()
  })

  it('loads the device status once the printer is reached on its own network again', async () => {
    printerTransportBinding.remote = true
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)

    printerTransportBinding.remote = false
    await vi.advanceTimersByTimeAsync(0)

    expect(apShowCredentials).toHaveBeenCalledTimes(2)
    expect(apDeviceStatus).toHaveBeenCalled()
    wrapper.destroy()
  })
})

describe('HotspotManagerCard on a printer with MuonOS #492 (KAN-1799)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    hotspot.value = false
    refusedHere.hotspotOff = false
    refusedHere.hotspotEdit = false
    apChange.mockResolvedValue({ status: 202, data: { challenge_id: 'c1' } })
    apModify.mockResolvedValue({ data: {} })
    apUp.mockResolvedValue({ data: {} })
    apDown.mockResolvedValue({ data: {} })
    apDeviceStatus.mockResolvedValue({ data: { device: 'ap0', device_type: 'wifi', state: 'connected', connection: 'ap0-con' } })
    apShowCredentials.mockResolvedValue({ data: { ssid: 'Muon-M1', password: null, security_enabled: true } })
  })

  const mountLoaded = async () => {
    const wrapper = shallowMount(HotspotManagerCard, { mocks: mocks() })
    await new Promise(resolve => setTimeout(resolve, 0))
    return wrapper
  }

  it('changes the name or key through /wifi/ap/change when /wifi/ap/modify is refused, and tells you to confirm at the printer', async () => {
    apModify.mockRejectedValueOnce(panelOnly())
    const wrapper = await mountLoaded()
    const card = wrapper.vm as any
    card.form.password = 'new-password-1'
    await card.$nextTick()

    await card.applyChanges()

    expect(apModify).toHaveBeenCalledTimes(1)
    expect(apChange).toHaveBeenCalledWith({ password: 'new-password-1' })
    expect(emit).toHaveBeenCalledWith(expect.stringContaining('Press the knob on the printer to confirm'), { type: 'primary', timeout: 10000 })
    expect(apUp).not.toHaveBeenCalled()
  })

  it('goes straight to /wifi/ap/change once it has seen the refusal', async () => {
    apModify.mockRejectedValueOnce(panelOnly())
    const wrapper = await mountLoaded()
    const card = wrapper.vm as any
    card.form.password = 'new-password-1'
    await card.applyChanges()
    card.form.securityEnabled = true
    card.form.password = 'another-password'
    await card.applyChanges()

    expect(apModify).toHaveBeenCalledTimes(1)
    expect(apChange).toHaveBeenCalledTimes(2)
  })

  it.each(['pagehide', 'edit'])('keeps the confirmed rename and key together after %s during /modify', async action => {
    apShowCredentials.mockResolvedValueOnce({ data: { ssid: 'Muon-M1', password: null, security_enabled: false } })
    const wrapper = await mountLoaded()
    const card = wrapper.vm
    card.toggleEditing()
    const change = { ssid: 'Workshop', password: 'new-password-1' }
    Object.assign(card.form, change, { securityEnabled: true })
    await card.$nextTick()
    apModify.mockImplementationOnce(async () => {
      if (action === 'pagehide') window.dispatchEvent(new Event('pagehide'))
      else Object.assign(card.form, { ssid: 'Other', password: '', securityEnabled: false })
      throw Object.assign(new Error('Not found'), { response: { status: 404 } })
    })

    await card.confirmApply()

    expect(apModify).toHaveBeenCalledWith(change)
    expect(apChange).toHaveBeenCalledWith(change)
    expect(card.editing).toBe(false)
  })

  it('falls back on a 404 too, for a printer that does not have /wifi/ap/modify', async () => {
    apModify.mockRejectedValueOnce(Object.assign(new Error('nf'), { response: { status: 404, data: {} } }))
    const wrapper = await mountLoaded()
    const card = wrapper.vm as any
    card.form.password = 'new-password-1'
    await card.applyChanges()

    expect(apChange).toHaveBeenCalledTimes(1)
  })

  it('does not fall back on any other failure of /wifi/ap/modify', async () => {
    apModify.mockRejectedValueOnce(Object.assign(new Error('bad'), { response: { status: 500, data: { detail: 'nmcli failed' } } }))
    const wrapper = await mountLoaded()
    const card = wrapper.vm as any
    card.form.password = 'new-password-1'
    await card.applyChanges()

    expect(apChange).not.toHaveBeenCalled()
    expect(emit).toHaveBeenCalledWith('app.wifi.msg.hotspot.apply_error nmcli failed', { type: 'error', timeout: 5000 })
  })

  it('cannot make the hotspot open through /wifi/ap/change, and says so', async () => {
    apModify.mockRejectedValueOnce(panelOnly())
    const wrapper = await mountLoaded()
    const card = wrapper.vm as any
    card.form.securityEnabled = false
    await card.applyChanges()

    expect(apChange).not.toHaveBeenCalled()
    expect(emit).toHaveBeenCalledWith(expect.stringContaining("Do this at the printer's screen"), { type: 'error', timeout: 8000 })
  })

  it('shows a refused /wifi/ap/change as a message, never silently', async () => {
    refusedHere.hotspotEdit = true
    apChange.mockRejectedValueOnce(panelOnly())
    const wrapper = await mountLoaded()
    const card = wrapper.vm as any
    card.form.password = 'new-password-1'
    await card.applyChanges()

    expect(emit).toHaveBeenCalledWith(expect.stringContaining("Do this at the printer's screen"), { type: 'error', timeout: 8000 })
  })

  it('swaps the off switch for the note when /wifi/ap/down is refused', async () => {
    apDown.mockRejectedValueOnce(panelOnly())
    const wrapper = await mountLoaded()
    const card = wrapper.vm as any

    await card.confirmToggle()
    await card.$nextTick()

    expect(emit).toHaveBeenCalledWith(expect.stringContaining("Do this at the printer's screen"), { type: 'error', timeout: 8000 })
    expect(card.hotspotOffIsPanelOnly).toBe(true)
    expect(card.apState).toBe(true)
    expect(dispatch).not.toHaveBeenCalledWith('protection/onRefused')
  })

  it('says to do it at the printer when /wifi/ap/up is refused (strict mode), and keeps the switch', async () => {
    apDeviceStatus.mockResolvedValue({ data: { device: 'ap0', device_type: 'wifi', state: 'disconnected', connection: null } })
    apUp.mockRejectedValueOnce(panelOnly())
    const wrapper = await mountLoaded()
    const card = wrapper.vm as any

    await card.confirmToggle()

    expect(emit).toHaveBeenCalledWith(expect.stringContaining("Do this at the printer's screen"), { type: 'error', timeout: 8000 })
    expect(card.hotspotOffIsPanelOnly).toBe(false)
    expect(card.apState).toBe(false)
  })

  it('turning the hotspot on is still /wifi/ap/up', async () => {
    refusedHere.hotspotOff = true
    apDeviceStatus.mockResolvedValue({ data: { device: 'ap0', device_type: 'wifi', state: 'disconnected', connection: null } })
    const wrapper = await mountLoaded()
    const card = wrapper.vm as any

    await card.confirmToggle()

    expect(apUp).toHaveBeenCalledTimes(1)
  })
})
