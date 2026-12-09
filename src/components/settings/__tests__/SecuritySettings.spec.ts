import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import { cloudState } from '@/services/muon-cloud/state'
import SecuritySettings from '../SecuritySettings.vue'

const access = vi.hoisted(() => ({
  state: { owner: { kind: 'none' }, you: { level: 'admin', role: 'operator', trusted: true, principal: 'p' } } as Record<string, unknown>
}))
vi.mock('@/services/muon-access/api', async (orig) => ({ ...(await orig<object>()), currentPrinterAccess: () => ({ get: async () => access.state }) }))

const settle = () => new Promise(resolve => setTimeout(resolve))

const LIST = {
  claimed: true,
  knobs: [
    { id: 'wifi_change', value: 'owner_and_shared', default: 'owner_and_shared', read_only: false },
    { id: 'plate_clear', value: 'owner_and_shared', read_only: false },
    { id: 'dev_mode_first_entry', value: 'owner_at_printer', values: ['owner_at_printer'], read_only: true, fixed: true }
  ],
  switches: [{ id: 'hotspot_change_confirm', label: 'Confirm hotspot changes', value: false, default: false, read_only: false }]
}

function mounted (apiUrl: string, post: (url: string, body: unknown) => unknown = () => ({ status: 200, data: {} }), list: unknown = LIST) {
  const http = {
    get: vi.fn(async () => ({ status: 200, data: list })),
    post: vi.fn(async (url: string, body: unknown) => post(url, body))
  }
  const wrapper = mount(SecuritySettings as any, {
    computed: { isMuonPrinter: () => true, canManageAccess: () => true },
    mocks: {
      $httpClient: http,
      $store: { state: Vue.observable({ config: { apiUrl } }), getters: { 'config/getDisplayName': 'Boxwood' } }
    },
    stubs: { 'locked-row': { props: ['label', 'reasonText'], template: '<div data-tid="locked-row"><span data-tid="locked-row-label">{{ label }}</span></div>' }, 'can-manage-access': { template: '<div><slot /></div>' }, 'toggle-switch': { props: ['value', 'label'], template: '<button role="switch" :aria-label="label" @click="$emit(\'input\', !value)" />' } }
  })
  return { wrapper, http }
}

describe('Security settings routes', () => {
  it('reads and changes over /server/aux on the LAN, and shows the claimed default and the fixed row as printer only', async () => {
    // A printer without the batch route: the per-change routes are used.
    const { wrapper, http } = mounted('http://boxwood.local', (url: string) => (url.endsWith('/apply') ? { status: 404, data: {} } : { status: 200, data: {} }))
    await settle()
    expect(http.get).toHaveBeenCalledWith('/server/aux/permissions', expect.anything())
    // wifi_change reports owner_and_shared but plate_clear reports none (so it reads open): mixed, no default sentence.
    expect(wrapper.find('[data-tid="security-claimed"]').text()).toBe('A claimed printer. The owner can restrict each one.')
    const options = wrapper.find('[data-knob="wifi_change"] select').findAll('option').wrappers.map(o => o.text())
    expect(options).toEqual(['Anyone', 'Owner and shared users', 'Owner', 'Owner, at the printer'])
    expect(wrapper.find('[data-knob="plate_clear"] [data-tid="security-default"]').text()).toBe('Open by default. Now set to Owner and shared users.')
    const fixed = wrapper.find('[data-tid="security-printer-only"]')
    expect(fixed.text()).toContain('The first time developer mode is turned on')
    expect(fixed.find('select').exists()).toBe(false)

    await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
    await wrapper.find('[data-switch="hotspot_change_confirm"] button').trigger('click')
    await settle()
    expect(http.post).not.toHaveBeenCalled()
    await wrapper.find('[data-tid="security-save"]').trigger('click')
    await settle()
    expect(http.post).toHaveBeenCalledWith('/server/aux/permissions', { id: 'wifi_change', value: 'owner' }, expect.anything())
    expect(http.post).toHaveBeenCalledWith('/server/aux/permissions/switch', { id: 'hotspot_change_confirm', value: true }, expect.anything())
  })

  it('goes over /muon-link on a managed session, never /server/aux, and shows detail.message on a refusal', async () => {
    const refusal = { status: 403, data: { detail: { code: 'permission_restricted', knob: 'wifi_change', message: 'Only the owner may change Wi-Fi on this printer.' } } }
    const { wrapper, http } = mounted(MANAGED_API_URL, () => refusal)
    await settle()
    expect(http.get).toHaveBeenCalledWith('/muon-link/permissions', expect.anything())
    await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
    await wrapper.find('[data-tid="security-save"]').trigger('click')
    await settle()
    expect(http.post).toHaveBeenCalledWith('/muon-link/permissions/apply', { changes: [{ kind: 'knob', id: 'wifi_change', value: 'owner' }] }, expect.anything())
    expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('Only the owner may change Wi-Fi on this printer.')
    await wrapper.find('[data-switch="hotspot_change_confirm"] button').trigger('click')
    await wrapper.find('[data-tid="security-save"]').trigger('click')
    await settle()
    expect(http.post).toHaveBeenCalledWith('/muon-link/permissions/apply', { changes: [{ kind: 'knob', id: 'wifi_change', value: 'owner' }, { kind: 'switch', id: 'hotspot_change_confirm', value: true }] }, expect.anything())
    for (const call of [...http.get.mock.calls, ...http.post.mock.calls]) expect(String(call[0])).not.toContain('/server/aux')
  })

  describe('the default sentence is built from what the printer reports (KAN-2457)', () => {
    const knobs = (claimed: boolean, defaults: Array<string | undefined>) => ({
      claimed,
      knobs: defaults.map((d, i) => ({ id: ['wifi_change', 'hotspot_toggle', 'plate_clear'][i], value: 'owner', ...(d ? { default: d } : {}) })),
      switches: []
    })
    const line = async (list: unknown) => {
      const { wrapper } = mounted('http://boxwood.local', undefined, list)
      await settle()
      return wrapper.find('[data-tid="security-claimed"]').text()
    }

    it('says anyone when every setting reports anyone, whether or not claimed', async () => {
      expect(await line(knobs(true, ['anyone', 'anyone']))).toBe('A claimed printer: Anyone may do each of these by default. The owner can restrict each one.')
      expect(await line(knobs(false, ['anyone', 'anyone']))).toBe('An open printer: Anyone may do each of these by default. The owner can restrict each one.')
    })

    it('says owner and shared users for a train 12 printer that reports it', async () => {
      expect(await line(knobs(true, ['owner_and_shared', 'owner_and_shared']))).toBe('A claimed printer: Owner and shared users by default. The owner can restrict each one.')
    })

    it('says nothing about defaults when they differ', async () => {
      expect(await line(knobs(true, ['anyone', 'owner_and_shared']))).toBe('A claimed printer. The owner can restrict each one.')
    })
  })

  describe('owner-only edits, staged, with Save confirmed on the printer (KAN-9231)', () => {
    const asOwner = () => { access.state = { owner: { kind: 'none' }, you: { level: 'admin', role: 'operator', trusted: true, principal: 'p' } } }

    it('shows no controls to a member of someone else\'s printer', async () => {
      access.state = { owner: { kind: 'account', email: 'jack@example.com' }, you: { level: 'member', role: 'operator', trusted: false, principal: 'q' } }
      const { wrapper } = mounted('http://boxwood.local')
      await settle()
      expect(wrapper.find('[data-knob="wifi_change"] select').exists()).toBe(false)
      expect(wrapper.find('[data-tid="security-save"]').exists()).toBe(false)
      expect(wrapper.find('[data-knob="wifi_change"] [data-tid="locked-row"]').exists()).toBe(true)
      asOwner()
    })

    it('shows no controls while who is looking is unknown', async () => {
      access.state = null as never
      const { wrapper } = mounted('http://boxwood.local')
      await settle()
      expect(wrapper.find('[data-knob="wifi_change"] select').exists()).toBe(false)
      asOwner()
    })

    it('stages changes without sending, and Discard takes them back', async () => {
      asOwner()
      const { wrapper, http } = mounted('http://boxwood.local')
      await settle()
      expect(wrapper.find('[data-tid="security-save"]').exists()).toBe(false)
      await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
      expect(wrapper.find('[data-tid="security-save-count"]').text()).toContain('1 change not saved')
      expect(http.post).not.toHaveBeenCalled()
      await wrapper.find('[data-tid="security-discard"]').trigger('click')
      expect(wrapper.find('[data-tid="security-save-bar"]').exists()).toBe(false)
      expect((wrapper.find('[data-knob="wifi_change"] select').element as HTMLSelectElement).value).toBe('owner_and_shared')
    })

    it('a printer that applies at once (200, no panel step) is saved with nothing to wait for', async () => {
      asOwner()
      let list: unknown = LIST
      const { wrapper, http } = mounted('http://boxwood.local', (_url: string, body: any) => {
        list = { ...LIST, knobs: LIST.knobs.map(k => (k.id === body.changes[0].id ? { ...k, value: body.changes[0].value } : k)) }
        return { status: 200, data: { applied: true } }
      })
      await settle()
      http.get.mockImplementation(async () => ({ status: 200, data: list }))
      await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
      await wrapper.find('[data-tid="security-save"]').trigger('click')
      await settle()
      expect(wrapper.find('[data-tid="security-confirming"]').exists()).toBe(false)
      expect(wrapper.find('[data-tid="security-save-bar"]').exists()).toBe(false)
      expect(wrapper.find('[data-tid="security-save-note"]').text()).toBe('Saved.')
      expect((wrapper.find('[data-knob="wifi_change"] select').element as HTMLSelectElement).value).toBe('owner')
    })

    it('asks on the printer (202), re-sends with the challenge, and is saved when the panel confirms', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const replies: Array<{ status: number, data: unknown }> = [
          { status: 202, data: { consent_required: true, challenge_id: 'c1' } },
          { status: 409, data: {} },
          { status: 200, data: { applied: true } }
        ]
        const { wrapper, http } = mounted('http://boxwood.local', () => replies.shift()!)
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        expect(wrapper.find('[data-tid="security-confirming"]').text()).toContain("Confirm on Boxwood's screen")
        await vi.advanceTimersByTimeAsync(2100)
        expect(wrapper.find('[data-tid="security-confirming"]').exists()).toBe(true)
        await vi.advanceTimersByTimeAsync(2100)
        expect(http.post).toHaveBeenLastCalledWith('/server/aux/permissions/apply', { changes: [{ kind: 'knob', id: 'wifi_change', value: 'owner' }], challenge_id: 'c1' }, expect.anything())
        expect(wrapper.find('[data-tid="security-confirming"]').exists()).toBe(false)
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toBe('Saved.')
      } finally {
        vi.useRealTimers()
      }
    })

    it('says nothing changed when the printer says the request ran out (410)', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const replies = [{ status: 202, data: { consent_required: true, challenge_id: 'c1' } }, { status: 410, data: {} }]
        const { wrapper } = mounted('http://boxwood.local', () => replies.shift()!)
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(2100)
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('Nobody confirmed')
        // Nothing changed on the printer, and the edit stays staged for another try.
        expect((wrapper.find('[data-knob="wifi_change"] select').element as HTMLSelectElement).value).toBe('owner')
        expect(wrapper.find('[data-tid="security-save-count"]').text()).toContain('1 change not saved')
      } finally {
        vi.useRealTimers()
      }
    })

    it('says nothing changed when nobody confirms in time', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper } = mounted('http://boxwood.local', (_u: string, body: any) => (body.challenge_id ? { status: 409, data: {} } : { status: 202, data: { consent_required: true, challenge_id: 'c1' } }))
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(125000)
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('Nobody confirmed')
        // Nothing changed on the printer, and the edit stays staged for another try.
        expect((wrapper.find('[data-knob="wifi_change"] select').element as HTMLSelectElement).value).toBe('owner')
        expect(wrapper.find('[data-tid="security-save-count"]').text()).toContain('1 change not saved')
      } finally {
        vi.useRealTimers()
      }
    })

    it('a 429 on the first request says a change is already waiting at the printer', async () => {
      asOwner()
      const { wrapper } = mounted('http://boxwood.local', () => ({ status: 429, data: {} }))
      await settle()
      await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
      await wrapper.find('[data-tid="security-save"]').trigger('click')
      await settle()
      expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('already waiting for the knob')
      expect(wrapper.find('[data-tid="security-save-count"]').text()).toContain('1 change not saved')
    })

    it('a mismatch 409 ends with its own error, not Nobody confirmed', async () => {
      asOwner()
      const replies = [{ status: 202, data: { consent_required: true, challenge_id: 'c1' } }, { status: 409, data: { detail: { message: 'The request differs from the one that was asked.' } } }]
      vi.useFakeTimers()
      try {
        const { wrapper } = mounted('http://boxwood.local', () => replies.shift()!)
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(2100)
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('not the change it asked about')
        expect(wrapper.find('[data-tid="security-save-note"]').text()).not.toContain('Nobody confirmed')
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('Save is off') // the printer's prompt is still up
      } finally {
        vi.useRealTimers()
      }
    })

    it('Stop waiting keeps Save off, keeps checking quietly, and applies the change when the knob is pressed', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        let pressed = false
        const { wrapper, http } = mounted('http://boxwood.local', (_u: string, body: any) => (body.challenge_id ? (pressed ? { status: 200, data: { applied: true } } : { status: 409, data: { detail: { code: 'confirmation_pending' } } }) : { status: 202, data: { consent_required: true, challenge_id: 'c1' } }))
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-tid="security-stop-waiting"]').trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        const save = () => wrapper.find('[data-tid="security-save"]').element as HTMLButtonElement
        expect(save().disabled).toBe(true)
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('keeps checking quietly')
        const opens = () => http.post.mock.calls.filter((c: any[]) => !c[1].challenge_id).length
        expect(opens()).toBe(1)
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(10000)
        expect(opens()).toBe(1) // no second challenge
        pressed = true
        await vi.advanceTimersByTimeAsync(4000)
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('The change was applied')
        expect(save()).toBeUndefined()
        expect(opens()).toBe(1)
      } finally {
        vi.useRealTimers()
      }
    })

    it('Stop waiting, then nobody confirms: Save comes back when the prompt has run out', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper } = mounted('http://boxwood.local', (_u: string, body: any) => (body.challenge_id ? { status: 409, data: {} } : { status: 202, data: { consent_required: true, challenge_id: 'c1' } }))
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-tid="security-stop-waiting"]').trigger('click')
        await vi.advanceTimersByTimeAsync(125000)
        expect((wrapper.find('[data-tid="security-save"]').element as HTMLButtonElement).disabled).toBe(false)
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('Nobody confirmed')
        expect(wrapper.find('[data-tid="security-save-count"]').text()).toContain('1 change not saved')
      } finally {
        vi.useRealTimers()
      }
    })

    it('Discard after Stop waiting keeps the note that says why Save is off', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper } = mounted('http://boxwood.local', (_u: string, body: any) => (body.challenge_id ? { status: 409, data: {} } : { status: 202, data: { consent_required: true, challenge_id: 'c1' } }))
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-tid="security-stop-waiting"]').trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-tid="security-discard"]').trigger('click')
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('Save is off')
      } finally {
        vi.useRealTimers()
      }
    })

    const APPLIED = { ...LIST, knobs: LIST.knobs.map(k => (k.id === 'wifi_change' ? { ...k, value: 'owner' } : k)) }

    it('a request in flight when the person stops waiting is not dropped: the change it applied is reported (KAN-9435)', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        let release: (r: { status: number, data: unknown }) => void = () => {}
        const answers: Array<() => unknown> = [
          () => ({ status: 202, data: { consent_required: true, challenge_id: 'c1' } }),
          () => new Promise(resolve => { release = resolve })
        ]
        const { wrapper, http } = mounted('http://boxwood.local', () => answers.shift()!())
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(2100) // the re-POST is now in flight
        expect(http.post).toHaveBeenCalledTimes(2)
        await wrapper.find('[data-tid="security-stop-waiting"]').trigger('click')
        http.get.mockImplementation(async () => ({ status: 200, data: APPLIED })) // the knob was pressed: it applied
        release({ status: 200, data: { applied: true } })
        await vi.advanceTimersByTimeAsync(10000)
        const note = wrapper.find('[data-tid="security-save-note"]').text()
        expect(note).toContain('Saved.')
        expect(note).not.toContain('Nothing changed')
        expect(wrapper.find('[data-tid="security-save-count"]').exists()).toBe(false) // no longer staged
        expect(http.post).toHaveBeenCalledTimes(2) // and never polled a second time
      } finally {
        vi.useRealTimers()
      }
    })

    it('a quiet check that ends on 404 after the knob was pressed reads the printer: applied, not "nothing changed"', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper, http } = mounted('http://boxwood.local', (_u: string, body: any) => (body.challenge_id ? { status: 404, data: { detail: { code: 'unknown_confirmation' } } } : { status: 202, data: { consent_required: true, challenge_id: 'c1' } }))
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-tid="security-stop-waiting"]').trigger('click')
        http.get.mockImplementation(async () => ({ status: 200, data: APPLIED }))
        await vi.advanceTimersByTimeAsync(10000)
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('The change was applied')
        expect(wrapper.find('[data-tid="security-save-count"]').exists()).toBe(false)
      } finally {
        vi.useRealTimers()
      }
    })

    it('a quiet check that ends on 404 when the printer still shows the old value says nothing changed', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper } = mounted('http://boxwood.local', (_u: string, body: any) => (body.challenge_id ? { status: 404, data: {} } : { status: 202, data: { consent_required: true, challenge_id: 'c1' } }))
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-tid="security-stop-waiting"]').trigger('click')
        await vi.advanceTimersByTimeAsync(10000)
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('Nothing changed')
        expect(wrapper.find('[data-tid="security-save-count"]').text()).toContain('1 change not saved')
      } finally {
        vi.useRealTimers()
      }
    })

    it('a Save whose wait ends on 410 also reads the printer before saying nothing changed', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper, http } = mounted('http://boxwood.local', (_u: string, body: any) => (body.challenge_id ? { status: 410, data: {} } : { status: 202, data: { consent_required: true, challenge_id: 'c1' } }))
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        http.get.mockImplementation(async () => ({ status: 200, data: APPLIED }))
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(2100)
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toBe('Saved.')
      } finally {
        vi.useRealTimers()
      }
    })

    it('says so when the quiet check cannot go on', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        let first = true
        const { wrapper } = mounted('http://boxwood.local', (_u: string, body: any) => {
          if (!body.challenge_id) return { status: 202, data: { consent_required: true, challenge_id: 'c1' } }
          if (first) { first = false; return { status: 409, data: {} } }
          throw new Error('offline')
        })
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-tid="security-stop-waiting"]').trigger('click')
        await vi.advanceTimersByTimeAsync(10000)
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('Stopped checking')
        expect((wrapper.find('[data-tid="security-save"]').element as HTMLButtonElement).disabled).toBe(true) // held to the end of the prompt
        await vi.advanceTimersByTimeAsync(125000)
        expect((wrapper.find('[data-tid="security-save"]').element as HTMLButtonElement).disabled).toBe(false)
        expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('Stopped checking') // and the explanation stays
      } finally {
        vi.useRealTimers()
      }
    })

    const stopAfterAsk = async (wrapper: any) => {
      await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
      await wrapper.find('[data-tid="security-save"]').trigger('click')
      await vi.advanceTimersByTimeAsync(0)
      await wrapper.find('[data-tid="security-stop-waiting"]').trigger('click')
    }
    const note = (wrapper: any) => wrapper.find('[data-tid="security-save-note"]').text()

    it('Stop while a re-send is in flight and it answers 409: that answer is adopted, then one quiet poller carries on', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        let release: (r: { status: number, data: unknown }) => void = () => {}
        let pressed = false
        let posts = 0
        const { wrapper, http } = mounted('http://boxwood.local', (_u: string, body: any) => {
          posts++
          if (!body.challenge_id) return { status: 202, data: { consent_required: true, challenge_id: 'c1' } }
          if (posts === 2) return new Promise(resolve => { release = resolve })
          return pressed ? { status: 200, data: {} } : { status: 409, data: { detail: { code: 'confirmation_pending' } } }
        })
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(2100)
        await wrapper.find('[data-tid="security-stop-waiting"]').trigger('click')
        release({ status: 409, data: { detail: { code: 'confirmation_pending' } } })
        await vi.advanceTimersByTimeAsync(4100)
        const before = http.post.mock.calls.length
        expect(before).toBe(3) // the open, the one in flight, one quiet poller
        await vi.advanceTimersByTimeAsync(4000)
        expect(http.post.mock.calls.length - before).toBeLessThanOrEqual(2) // one poller: about one every 2 s, not two
        pressed = true
        http.get.mockImplementation(async () => ({ status: 200, data: APPLIED }))
        await vi.advanceTimersByTimeAsync(4000)
        expect(note(wrapper)).toContain('The change was applied')
      } finally {
        vi.useRealTimers()
      }
    })

    it('a mismatch found by the quiet check keeps Save off until the printer\'s prompt has run out', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper } = mounted('http://boxwood.local', (_u: string, body: any) => (body.challenge_id ? { status: 409, data: { detail: { code: 'confirmation_mismatch', message: 'x' } } } : { status: 202, data: { consent_required: true, challenge_id: 'c1' } }))
        await vi.advanceTimersByTimeAsync(0)
        await stopAfterAsk(wrapper)
        await vi.advanceTimersByTimeAsync(10000)
        expect(note(wrapper)).toContain('not the change it asked about')
        expect((wrapper.find('[data-tid="security-save"]').element as HTMLButtonElement).disabled).toBe(true)
        await vi.advanceTimersByTimeAsync(125000)
        expect((wrapper.find('[data-tid="security-save"]').element as HTMLButtonElement).disabled).toBe(false)
      } finally {
        vi.useRealTimers()
      }
    })

    it('says it could not check the printer, not "nothing changed", when the re-read fails', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper, http } = mounted('http://boxwood.local', (_u: string, body: any) => (body.challenge_id ? { status: 404, data: {} } : { status: 202, data: { consent_required: true, challenge_id: 'c1' } }))
        await vi.advanceTimersByTimeAsync(0)
        await stopAfterAsk(wrapper)
        http.get.mockImplementation(async () => { throw new Error('offline') })
        await vi.advanceTimersByTimeAsync(10000)
        expect(note(wrapper)).toContain("Couldn't check the printer")
        expect(note(wrapper)).not.toContain('Nothing changed')
        expect((wrapper.vm as any).staged.knobs).toEqual({ wifi_change: 'owner' }) // still staged
      } finally {
        vi.useRealTimers()
      }
    })

    it('a quiet check that errors re-reads the settings before it lets go: applied is reported', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        let first = true
        const { wrapper, http } = mounted('http://boxwood.local', (_u: string, body: any) => {
          if (!body.challenge_id) return { status: 202, data: { consent_required: true, challenge_id: 'c1' } }
          if (first) { first = false; return { status: 409, data: {} } }
          throw new Error('offline')
        })
        await vi.advanceTimersByTimeAsync(0)
        await stopAfterAsk(wrapper)
        http.get.mockImplementation(async () => ({ status: 200, data: APPLIED }))
        await vi.advanceTimersByTimeAsync(10000)
        expect(note(wrapper)).toContain('The change was applied')
      } finally {
        vi.useRealTimers()
      }
    })

    it('a late read from the printer that was switched away from does not land in the new one', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper, http } = mounted('http://boxwood.local')
        await vi.advanceTimersByTimeAsync(0)
        let late: (r: { status: number, data: unknown }) => void = () => {}
        http.get.mockImplementationOnce(() => new Promise(resolve => { late = resolve }))
        const reading = (wrapper.vm as any).load()
        http.get.mockImplementation(async () => ({ status: 200, data: { ...LIST, knobs: [{ id: 'plate_clear', value: 'owner', read_only: false }], switches: [] } }))
        ;(wrapper.vm as any).$store.state.config.apiUrl = 'http://walnut.local'
        await vi.advanceTimersByTimeAsync(10)
        late({ status: 200, data: LIST })
        expect(await reading).toBe(false)
        expect((wrapper.vm as any).knobs.map((k: any) => k.id)).toEqual(['plate_clear'])
      } finally {
        vi.useRealTimers()
      }
    })

    it('the setting rows are off while a prompt may still be live, and back when it has run out', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper } = mounted('http://boxwood.local', (_u: string, body: any) => (body.challenge_id ? { status: 409, data: {} } : { status: 202, data: { consent_required: true, challenge_id: 'c1' } }))
        await vi.advanceTimersByTimeAsync(0)
        await stopAfterAsk(wrapper)
        await vi.advanceTimersByTimeAsync(0)
        const select = () => wrapper.find('[data-knob="plate_clear"] select').element as HTMLSelectElement
        const toggle = () => wrapper.find('[data-switch="hotspot_change_confirm"] button')
        expect(select().disabled).toBe(true)
        expect(note(wrapper)).toContain('and so are these settings')
        await wrapper.find('[data-knob="plate_clear"] select').setValue('owner') // a disabled control cannot be re-staged
        expect((wrapper.vm as any).staged.knobs.plate_clear).toBeUndefined()
        expect(toggle().exists()).toBe(true)
        await vi.advanceTimersByTimeAsync(125000)
        expect(select().disabled).toBe(false)
      } finally {
        vi.useRealTimers()
      }
    })

    const ONLY_PLATE = { ...LIST, knobs: [{ id: 'plate_clear', value: 'owner', read_only: false }], switches: [] }
    /** A read of the current printer that answers only when told. */
    const slowRead = (http: any) => {
      let release: (r: { status: number, data: unknown }) => void = () => undefined
      http.get.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
      return (r: { status: number, data: unknown }) => release(r)
    }

    it('a switch that changes only the cloud printer id drops a late read too (KAN-9350)', async () => {
      vi.useFakeTimers()
      const before = cloudState.activePrinterId
      try {
        asOwner()
        const { wrapper, http } = mounted(MANAGED_API_URL)
        await vi.advanceTimersByTimeAsync(0)
        const answer = slowRead(http)
        const reading = (wrapper.vm as any).load()
        http.get.mockImplementation(async () => ({ status: 200, data: ONLY_PLATE }))
        cloudState.activePrinterId = 'printer-b'
        await vi.advanceTimersByTimeAsync(10)
        answer({ status: 200, data: LIST })
        expect(await reading).toBe(false)
        expect((wrapper.vm as any).knobs.map((k: any) => k.id)).toEqual(['plate_clear'])
      } finally {
        cloudState.activePrinterId = before
        vi.useRealTimers()
      }
    })

    it('A, B, A: the first read of A, answered after the way back to A, does not land', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper, http } = mounted('http://boxwood.local')
        await vi.advanceTimersByTimeAsync(0)
        const answer = slowRead(http)
        const reading = (wrapper.vm as any).load()
        const state = (wrapper.vm as any).$store.state
        state.config.apiUrl = 'http://walnut.local'
        await vi.advanceTimersByTimeAsync(10)
        http.get.mockImplementation(async () => ({ status: 200, data: ONLY_PLATE }))
        state.config.apiUrl = 'http://boxwood.local'
        await vi.advanceTimersByTimeAsync(10)
        answer({ status: 200, data: LIST })
        expect(await reading).toBe(true) // superseded by the newer read, which says what the page now holds
        expect((wrapper.vm as any).knobs.map((k: any) => k.id)).toEqual(['plate_clear'])
      } finally {
        vi.useRealTimers()
      }
    })

    it('a late access answer from the printer that was switched away from does not make the new one editable', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper } = mounted('http://boxwood.local')
        await vi.advanceTimersByTimeAsync(0)
        ;(wrapper.vm as any).access = null
        // The mocked module answers with access.state as it is when asked: A's read is asked as the owner, B's as a member.
        const first = { owner: { kind: 'none' }, you: { level: 'admin', role: 'operator', trusted: true, principal: 'p' } }
        const second = { owner: { kind: 'account', email: 'jack@example.com' }, you: { level: 'member', role: 'operator', trusted: false, principal: 'q' } }
        access.state = first
        const reading = (wrapper.vm as any).load()
        ;(wrapper.vm as any).$store.state.config.apiUrl = 'http://walnut.local'
        access.state = second
        await vi.advanceTimersByTimeAsync(10)
        await reading
        expect((wrapper.vm as any).access).toEqual(second)
      } finally {
        vi.useRealTimers()
      }
    })

    it('Stop waiting, then a switch: the quiet check and the hold do not reach the new printer', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper, http } = mounted('http://boxwood.local', (_u: string, body: any) => (body.challenge_id ? { status: 409, data: {} } : { status: 202, data: { consent_required: true, challenge_id: 'c1' } }))
        await vi.advanceTimersByTimeAsync(0)
        await stopAfterAsk(wrapper)
        expect((wrapper.vm as any).held).toBe(true)
        ;(wrapper.vm as any).$store.state.config.apiUrl = 'http://walnut.local'
        await vi.advanceTimersByTimeAsync(10)
        const posts = http.post.mock.calls.length
        const gets = http.get.mock.calls.length
        expect((wrapper.vm as any).held).toBe(false)
        expect((wrapper.vm as any).stopped).toBeNull()
        expect((wrapper.vm as any).lastAsk).toBeNull()
        await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
        expect(http.post.mock.calls.length).toBe(posts) // the quiet check stopped
        expect(http.get.mock.calls.length).toBe(gets) // the hold's re-read never fires for the new printer
        expect(wrapper.find('[data-tid="security-save-note"]').exists()).toBe(false)
      } finally {
        vi.useRealTimers()
      }
    })

    it('offers no Stop while a request is still being sent, shows Sending…, and offers it once the prompt is known', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        let answer: (r: { status: number, data: unknown }) => void = () => {}
        const { wrapper } = mounted('http://boxwood.local', () => new Promise(resolve => { answer = resolve }))
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        expect(wrapper.find('[data-tid="security-save"]').text()).toBe('Sending…')
        expect(wrapper.find('[data-tid="security-stop-waiting"]').exists()).toBe(false) // the first POST is in flight: no prompt to follow
        answer({ status: 202, data: { consent_required: true, challenge_id: 'c1' } })
        await vi.advanceTimersByTimeAsync(0)
        expect(wrapper.find('[data-tid="security-confirming"]').text()).toContain("Confirm on Boxwood's screen")
        expect(wrapper.find('[data-tid="security-stop-waiting"]').exists()).toBe(true)
      } finally {
        vi.useRealTimers()
      }
    })

    it('without the batch route there is no Stop at all: each change is waited out, and a refusal after a saved change is reported', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper } = mounted('http://boxwood.local', (url: string, body: any) => {
          if (url.endsWith('/apply')) return { status: 404, data: {} }
          if (url.endsWith('/switch')) return body.challenge_id ? { status: 410, data: {} } : { status: 202, data: { consent_required: true, challenge_id: 'B' } }
          return body.challenge_id ? { status: 200, data: {} } : { status: 202, data: { consent_required: true, challenge_id: 'A' } }
        })
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-switch="hotspot_change_confirm"] button').trigger('click')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        expect(wrapper.find('[data-tid="security-confirming"]').exists()).toBe(true)
        expect(wrapper.find('[data-tid="security-stop-waiting"]').exists()).toBe(false)
        await vi.advanceTimersByTimeAsync(2100) // the first is confirmed
        await vi.advanceTimersByTimeAsync(0)
        expect(wrapper.find('[data-tid="security-stop-waiting"]').exists()).toBe(false) // nor for the second
        await vi.advanceTimersByTimeAsync(2100) // the second ran out
        expect(note(wrapper)).toContain('1 of 2 saved.')
        expect(note(wrapper)).toContain("weren't confirmed")
        expect((wrapper.vm as any).staged.switches).toEqual({ hotspot_change_confirm: true })
      } finally {
        vi.useRealTimers()
      }
    })

    it('Stop on the batch route keeps its hold until the prompt would have run out, then reads the printer', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper, http } = mounted('http://boxwood.local', (_u: string, body: any) => (body.challenge_id ? { status: 409, data: { detail: { code: 'confirmation_pending' } } } : { status: 202, data: { consent_required: true, challenge_id: 'c1' } }))
        await vi.advanceTimersByTimeAsync(0)
        await stopAfterAsk(wrapper)
        await vi.advanceTimersByTimeAsync(60000)
        expect((wrapper.find('[data-tid="security-save"]').element as HTMLButtonElement).disabled).toBe(true) // still held
        expect(note(wrapper)).toContain('Save is off')
        const reads = http.get.mock.calls.length
        await vi.advanceTimersByTimeAsync(65000)
        expect((wrapper.find('[data-tid="security-save"]').element as HTMLButtonElement).disabled).toBe(false)
        expect(http.get.mock.calls.length).toBeGreaterThan(reads) // read again at the end
      } finally {
        vi.useRealTimers()
      }
    })

    it('after a switch the new printer reads as not yet asked, and its own read sets it', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const { wrapper, http } = mounted('http://boxwood.local')
        await vi.advanceTimersByTimeAsync(0)
        expect((wrapper.vm as any).loaded).toBe(true)
        const answer = slowRead(http)
        ;(wrapper.vm as any).$store.state.config.apiUrl = 'http://walnut.local'
        await vi.advanceTimersByTimeAsync(0)
        expect((wrapper.vm as any).loaded).toBe(false)
        answer({ status: 200, data: LIST })
        await vi.advanceTimersByTimeAsync(10)
        expect((wrapper.vm as any).loaded).toBe(true)
      } finally {
        vi.useRealTimers()
      }
    })

    it('switching printers drops a Save in flight and what was staged, and reads the new printer', async () => {
      vi.useFakeTimers()
      try {
        asOwner()
        const replies: Array<{ status: number, data: unknown }> = [{ status: 202, data: { consent_required: true, challenge_id: 'c1' } }]
        const { wrapper, http } = mounted('http://boxwood.local', () => replies.shift() ?? { status: 409, data: {} })
        await vi.advanceTimersByTimeAsync(0)
        await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
        await wrapper.find('[data-tid="security-save"]').trigger('click')
        await vi.advanceTimersByTimeAsync(0)
        expect(wrapper.find('[data-tid="security-confirming"]').exists()).toBe(true)
        const gets = http.get.mock.calls.length
        const posts = http.post.mock.calls.length
        ;(wrapper.vm as any).$store.state.config.apiUrl = 'http://walnut.local'
        await vi.advanceTimersByTimeAsync(10000)
        expect(http.post.mock.calls.length).toBe(posts) // nothing more goes to the other printer
        expect(wrapper.find('[data-tid="security-save-bar"]').exists()).toBe(false)
        expect(wrapper.find('[data-tid="security-save-note"]').exists()).toBe(false)
        expect(http.get.mock.calls.length).toBeGreaterThan(gets)
      } finally {
        vi.useRealTimers()
      }
    })

    it('keeps what was refused or unconfirmed staged, and says what was saved', async () => {
      asOwner()
      const replies = [{ status: 404, data: {} }, { status: 200, data: {} }, { status: 403, data: { detail: { message: 'Owner only.' } } }]
      const { wrapper } = mounted('http://boxwood.local', () => replies.shift()!)
      await settle()
      await wrapper.find('[data-knob="wifi_change"] select').setValue('owner')
      await wrapper.find('[data-switch="hotspot_change_confirm"] button').trigger('click')
      await wrapper.find('[data-tid="security-save"]').trigger('click')
      await settle()
      expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('1 of 2 saved.')
      expect(wrapper.find('[data-tid="security-save-note"]').text()).toContain('Owner only.')
      expect(wrapper.find('[data-tid="security-save-count"]').text()).toContain('1 change not saved')
    })
  })
})
