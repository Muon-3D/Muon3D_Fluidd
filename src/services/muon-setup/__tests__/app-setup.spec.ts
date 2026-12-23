/**
 * The set-up of a printer that knows who is doing it (`capabilities.app_setup`, KAN-13103): the token, "held", the
 * question at the printer's screen, and the emergency stop. The answers are the printer's own sample ones.
 */
import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SetupWifiSteps from '@/components/muon-setup/SetupWifiSteps.vue'
import SetupStepCard from '@/components/muon-setup/SetupStepCard.vue'
import { createSetupClient, refusalOf, type SetupClient } from '../client'
import { accountCheck } from '../account'
import { holderName, thisDevice } from '../device'
import { cloudState } from '@/services/muon-cloud/state'
import { screenFor } from '../screen'
import { applyState, resetSetupState, setLocal, setupState } from '../state'
import type { SetupResult, SetupState } from '../types'
import free from './fixtures/state.01-new.json'
import ready from './fixtures/state.07-ready-self-test.json'
import heldState from './fixtures/app-setup.state.03-held-iphone.json'
import askFirst from './fixtures/app-setup.state.18-ask-first.json'
import driverOk from './fixtures/app-setup.answer.driver-ok.json'
import askAnswer from './fixtures/app-setup.error.ask_at_printer.json'
import noAnswer from './fixtures/app-setup.error.no_answer.json'
import turnedAway from './fixtures/app-setup.error.turned_away.json'
import heldAnswer from './fixtures/app-setup.error.held.json'
import busyAsk from './fixtures/app-setup.error.busy-another-question.json'

import codeAnswer from './fixtures/app-setup.answer.remote-ok-with-code.json'
import codeForOthers from './fixtures/app-setup.state.36-account-code-for-everybody-else.json'
import needsPress from './fixtures/app-setup.state.35-complete-needs-press.json'

const ME = 'aaaaaaaa-0000-4000-8000-000000000001'
const copy = <T>(value: unknown): T => JSON.parse(JSON.stringify(value))
const result = (fixture: unknown) => copy<SetupResult>(fixture)

const newPrinter = (extra: Partial<SetupState> = {}): SetupState => ({
  ...copy<SetupState>(free),
  capabilities: { ...copy<SetupState>(free).capabilities, app_setup: 1 },
  ...extra
})

beforeEach(() => {
  resetSetupState()
  setupState.local.clientId = ME
  setLocal({ droveSetup: false, changingWifi: false, joinRev: null, driverToken: null, refusal: null, refusalUntil: null, turnedAwayId: null })
})
afterEach(() => { vi.restoreAllMocks() })

/** A client whose printer answers every POST with `answer`; what was sent is kept. */
const clientAnswering = (answer: () => unknown, origin = 'http://10.42.0.1') => {
  const sent: Array<{ path: string, body: Record<string, unknown> | null }> = []
  const fetchImpl = vi.fn(async (url: RequestInfo | URL, init: RequestInit = {}) => {
    sent.push({ path: String(url).replace(origin, ''), body: init.body ? JSON.parse(String(init.body)) : null })
    return new Response(JSON.stringify(answer()), { status: 200 })
  })
  return { client: createSetupClient({ origin, fetchImpl: fetchImpl as unknown as typeof fetch, href: `${origin}/new` }), sent }
}

describe('the claim and the token', () => {
  it('says what this device is, keeps the token, and sends it with every later write', async () => {
    setupState.state = newPrinter()
    const answer = { ...copy<SetupResult>(driverOk), driver_token: 'tok-1' }
    const { client, sent } = clientAnswering(() => answer)
    await client.claimDriver()
    expect(sent[0].body).toMatchObject({ app_setup: 1, client_id: ME, kind: 'phone' })
    expect(sent[0].body).toHaveProperty('device')
    setupState.state = newPrinter({ rev: 99 })
    await client.post('name', { name: 'Walnut' })
    expect(sent[1].body).toMatchObject({ name: 'Walnut', driver_token: 'tok-1' })
  })

  it('sends an older printer exactly what it always got', async () => {
    setupState.state = copy(free)
    setLocal({ driverToken: 'left over' })
    const { client, sent } = clientAnswering(() => ({ result: { ok: true, error: null, state: null } }))
    await client.claimDriver()
    await client.post('name', { name: 'Walnut' })
    expect(Object.keys(sent[0].body as object).sort()).toEqual(['client_id', 'kind', 'rev'])
    expect(Object.keys(sent[1].body as object).sort()).toEqual(['name', 'rev'])
  })

  it('keeps the token that comes with "ask at the printer"', async () => {
    setupState.state = newPrinter()
    const { client } = clientAnswering(() => askAnswer)
    await client.claimDriver()
    expect(setupState.local.driverToken).toBe(askAnswer.driver_token)
    expect(setupState.local.refusal).toBe('ask_at_printer')
  })

  it('counts the time from now with the seconds the printer gives, never its clock', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    expect(refusalOf(result(askAnswer)).refusalUntil).toBe(61000)
    expect(refusalOf(result(noAnswer))).toMatchObject({ refusal: 'unanswered', refusalUntil: 1000 + 48000 })
    expect(refusalOf(result(busyAsk))).toMatchObject({ refusal: 'busy_ask', refusalUntil: null })
    expect(refusalOf(result(turnedAway))).toMatchObject({ refusal: 'turned_away', turnedAwayId: 'away_91c2' })
    expect(refusalOf(result(driverOk)).refusal).toBeNull()
  })

  it('stops at once, whoever holds the set-up and whatever this page was told', async () => {
    setupState.state = newPrinter()
    setupState.undecidedSince = 0
    setLocal({ refusal: 'turned_away' })
    const { client, sent } = clientAnswering(() => ({ result: 'ok' }))
    expect(await client.emergencyStop()).toBe(true)
    expect(sent).toEqual([{ path: '/printer/emergency_stop', body: null }])
  })
})

describe('what the printer\'s screen follows', () => {
  it('goes at most five a second and always sends the last one, and only with a token', async () => {
    vi.useFakeTimers()
    try {
      setupState.state = newPrinter()
      const { client, sent } = clientAnswering(() => ({ result: { ok: true, error: null } }))
      client.sendLive({ step: 'name' })
      expect(sent).toEqual([])
      setLocal({ driverToken: 'tok-1' })
      for (const text of ['W', 'Wa', 'Wal']) client.sendLive({ step: 'name', field: 'name', text })
      await vi.advanceTimersByTimeAsync(1000)
      expect(sent.map(s => (s.body as { live: { text: string } }).live.text)).toEqual(['W', 'Wal'])
      expect(sent[0]).toMatchObject({ path: '/server/muon/setup/driver/live', body: { driver_token: 'tok-1' } })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('which screen', () => {
  const local = () => setupState.local

  it('shows a second device who is setting it up, before any step', () => {
    expect(screenFor(copy(heldState), local())).toBe('SH')
  })

  it('leaves an older printer as it was', () => {
    const old = copy<SetupState>(heldState)
    delete old.capabilities.app_setup
    expect(screenFor(old, local())).not.toBe('SH')
  })

  it('waits for the printer\'s screen, says no, or offers to ask again', () => {
    setLocal({ refusal: 'ask_at_printer' })
    expect(screenFor(copy(askFirst), local())).toBe('SA')
    setLocal({ refusal: 'turned_away' })
    expect(screenFor(copy(askFirst), local())).toBe('SN')
    setLocal({ refusal: 'unanswered' })
    expect(screenFor(copy(askFirst), local())).toBe('SW')
  })
})

describe('who it is', () => {
  it('names a person, a device, or an older app', () => {
    expect(holderName({ device: 'iphone', person: 'Sam' })).toBe("Sam's iPhone")
    expect(holderName({ device: 'android' })).toBe('An Android phone')
    expect(holderName({ device: 'other' })).toBe('A device')
    expect(holderName({})).toBe('A phone')
  })

  it('knows an iPad that says it is a Mac', () => {
    expect(thisDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ipad')
    expect(thisDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('mac')
    expect(thisDevice('Mozilla/5.0 (Linux; Android 15)', 5)).toBe('android')
  })
})

describe('the steps on screen', () => {
  const Btn = { inheritAttrs: false, render (this: any, h: any) { return h('button', { attrs: this.$attrs, on: this.$listeners }, this.$slots.default) } }
  const fake = (claim: () => unknown = () => ({ ok: true, error: null, state: null })) => {
    const order: string[] = []
    return {
      order,
      client: {
        start: vi.fn(),
        stop: vi.fn(),
        get: vi.fn(async () => null),
        post: vi.fn(async (path: string) => { order.push(path); return { ok: true, error: null, state: null } }),
        claimDriver: vi.fn(async () => { order.push('driver'); return claim() }),
        postClock: vi.fn(async () => { order.push('clock'); return null }),
        sendLive: vi.fn(),
        emergencyStop: vi.fn(async () => { order.push('stop'); return true }),
        networks: vi.fn(async () => ({ ok: true, networks: [] })),
        options: vi.fn(async () => ({ languages: [] })),
        uploadCaCert: vi.fn()
      } as unknown as SetupClient
    }
  }
  const mount = (client: SetupClient, props: Record<string, unknown> = {}) =>
    shallowMount(SetupWifiSteps, { propsData: { client, ...props }, stubs: { SetupStepCard, AppBtn: Btn, VBtn: Btn }, mocks: { $t: (k: string) => k } })
  const flush = async (wrapper: ReturnType<typeof mount>) => {
    await new Promise(resolve => setTimeout(resolve, 0))
    await wrapper.vm.$nextTick()
  }

  it('claims first, then the clock and language, so every write has the token', async () => {
    setupState.state = newPrinter()
    const { client, order } = fake()
    const wrapper = mount(client)
    await (wrapper.vm as any).start()
    expect(order).toEqual(['driver', 'clock', 'language'])
  })

  it('a second device sees who, and following never takes over by itself', async () => {
    setupState.state = copy(heldState)
    const { client, order } = fake()
    const wrapper = mount(client, { autoStart: true })
    await flush(wrapper)
    expect(wrapper.text()).toContain("Sam's iPhone is setting Walnut up")
    // The other one goes quiet: now it is offered, not taken.
    const quiet = copy<SetupState>(heldState)
    quiet.driver!.lapsed = true
    setupState.state = quiet
    await flush(wrapper)
    expect(wrapper.find('[data-tid="setup-start"]').text()).toBe('Take over')
    expect(order).toEqual([])
  })

  it('writes nothing while another holds it', async () => {
    setupState.state = newPrinter()
    const { client, order } = fake(() => result(heldAnswer))
    const wrapper = mount(client)
    await (wrapper.vm as any).start()
    expect(order).toEqual(['driver'])
  })

  it('after nobody answered, waits out the pause and asks again only when pressed', async () => {
    vi.useFakeTimers()
    try {
      setupState.state = copy(askFirst)
      setLocal({ refusal: 'unanswered', refusalUntil: Date.now() + 3000 })
      const { client, order } = fake()
      const wrapper = mount(client, { autoStart: true })
      const button = () => wrapper.find('[data-tid="setup-ask-again-button"]')
      expect(wrapper.text()).toContain('Nobody answered at the printer')
      expect(button().attributes('disabled')).toBeTruthy()
      await vi.advanceTimersByTimeAsync(120_000)
      expect(button().text()).toBe('Ask again')
      expect(button().attributes('disabled')).toBeFalsy()
      expect(order).toEqual([])
      wrapper.destroy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('after a No says where to go, and offers again once let in at the printer', async () => {
    setupState.state = copy(askFirst)
    setLocal({ refusal: 'turned_away', turnedAwayId: 'away_91c2' })
    const { client } = fake()
    const wrapper = mount(client)
    await flush(wrapper)
    expect(wrapper.text()).toContain('said no')
    expect(wrapper.text()).toContain('at its screen')
    expect(wrapper.find('[data-tid="setup-again"]').exists()).toBe(false)
    setupState.state = { ...copy<SetupState>(askFirst), turned_away: [] }
    await flush(wrapper)
    expect(wrapper.find('[data-tid="setup-again"]').exists()).toBe(true)
    wrapper.destroy()
  })

  it('tells the screen how long the password is, never what it is', async () => {
    const state = copy<SetupState>(heldState)
    state.driver!.client_id = ME
    state.cursor = 'network'
    setupState.state = state
    const { client } = fake()
    const wrapper = mount(client)
    await flush(wrapper)
    Object.assign(wrapper.vm, { networks: [{ ssid: 'HomeWiFi', security: 'wpa2' }], selected: 'HomeWiFi', password: 'secret words' })
    await wrapper.vm.$nextTick()
    const said = vi.mocked(client.sendLive).mock.calls
    expect(said[said.length - 1][0]).toEqual({ step: 'network', choice: 'HomeWiFi', field: 'password', length: 12 })
    expect(JSON.stringify(said)).not.toContain('secret')
  })

  it('keeps the account code over a read that leaves it out, and claims for it', async () => {
    vi.useFakeTimers()
    try {
      const state = copy<SetupState>(codeAnswer.state)
      state.driver!.client_id = ME
      setupState.state = null
      applyState(state)
      applyState(copy<SetupState>(codeForOthers), { fromGet: true })
      expect((setupState.state as unknown as SetupState).steps.remote.link).toMatchObject({ code: '482913' })
      setupState.state!.driver!.client_id = ME
      const { client, order } = fake()
      const wrapper = mount(client)
      await vi.advanceTimersByTimeAsync(4100)
      expect(order).toEqual(['driver', 'driver'])
      wrapper.destroy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('waits in line behind another question and asks again by itself', async () => {
    vi.useFakeTimers()
    try {
      setupState.state = copy(askFirst)
      setLocal({ refusal: 'busy_ask' })
      const { client, order } = fake()
      const wrapper = mount(client)
      expect(wrapper.text()).toContain('asking about another device')
      await vi.advanceTimersByTimeAsync(10_100)
      expect(order).toEqual(['driver', 'driver'])
      wrapper.destroy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('says to press the knob once when nobody has at a printer that is set up', async () => {
    setupState.state = copy(needsPress)
    const wrapper = mount(fake().client)
    await flush(wrapper)
    expect(wrapper.text()).toContain('Press the knob on Walnut once')
  })

  const withNetwork = (wrapper: ReturnType<typeof mount>, security = 'wpa2') => Object.assign(wrapper.vm, {
    password: 'correct horse battery', selected: 'HomeWiFi', networks: [{ ssid: 'HomeWiFi', security }]
  })

  it('on the printer\'s own Wi-Fi asks once before a password, and sends nothing for "At the printer"', async () => {
    setupState.state = newPrinter()
    const { client, order } = fake()
    const wrapper = mount(client, { ownWifi: true })
    withNetwork(wrapper)
    const vm = wrapper.vm as any
    await vm.join(vm.networks[0])
    expect(vm.plainAsk.ownWifi).toBe('readable')
    vm.takeWay('printer')
    expect(order).toEqual([])
    expect(vm.writeError).toContain("on Walnut's screen")
  })

  it('asks in the words for a sealed password only where it really is sealed, and not without one', async () => {
    setupState.state = newPrinter()
    const sealing = Object.assign(fake().client, { seals: () => true })
    const wrapper = mount(sealing, { ownWifi: true })
    withNetwork(wrapper)
    const vm = wrapper.vm as any
    await vm.join(vm.networks[0])
    expect(vm.plainAsk.ownWifi).toBe('sealed')
    vm.plainAsk = null
    await vm.join({ ssid: 'Cafe', security: 'open' })
    expect(vm.plainAsk).toBeNull()
  })

  it.each([
    ['somebody else\'s', 'other@example.com', ['remote/cancel', 'remote']],
    ['one\'s own', 'sam@example.com', []]
  ])('replaces a waiting account request only when it is %s', async (_whose, asking, expected) => {
    cloudState.account = { email: ' Sam@Example.com ' } as never
    const state = newPrinter({ cursor: 'remote' })
    state.driver = { kind: 'web', client_id: ME, since: 1, renewed: 1, lapsed: false }
    state.steps.remote = { status: 'pending', mode: 'cloud', error: null, link: { phase: 'offer', account: '', authority: 'Muon3D', fingerprint: 'f', account_check: accountCheck(asking) } }
    setupState.state = state
    const { client, order } = fake()
    const wrapper = mount(client)
    await flush(wrapper)
    await flush(wrapper)
    expect(order).toEqual(expected)
    cloudState.account = null
  })

  it('over Bluetooth compares the six characters once before a password, and sends nothing if they differ', async () => {
    setupState.state = newPrinter()
    const { client, order } = fake()
    const wrapper = mount(client, { overBluetooth: true, code: 'F6Q TDH' })
    withNetwork(wrapper)
    const vm = wrapper.vm as any
    await vm.join(vm.networks[0])
    await wrapper.vm.$nextTick()
    expect(order).toEqual([])
    expect(vm.comparing).not.toBeNull()
    vm.codeDiffers()
    expect(wrapper.emitted('code-differs')).toHaveLength(1)
    expect(order).toEqual([])
    vm.password = 'correct horse battery'
    await vm.join(vm.networks[0])
    await vm.codeMatches()
    expect(order).toEqual(['network'])
    vm.password = 'correct horse battery'
    await vm.join(vm.networks[0])
    expect(order).toEqual(['network', 'network'])
  })

  it('claims for the account after set-up while linking still waits', () => {
    setLocal({ droveSetup: true })
    const state = newPrinter({ state: 'complete', cursor: 'finish' })
    state.steps.remote = { status: 'pending', mode: 'cloud', error: null, link: { phase: 'code', code: '', expires_at: 9, url: '' } }
    expect(screenFor(state, setupState.local)).toBe('S6')
    state.steps.remote = { status: 'done', mode: 'cloud', error: null, link: null }
    expect(screenFor(state, setupState.local)).toBe('S8')
  })

  it('has the red emergency stop during the checks, one press, no question', async () => {
    const state = copy<SetupState>(ready)
    state.driver!.client_id = ME
    setupState.state = state
    const { client, order } = fake()
    const wrapper = mount(client)
    await flush(wrapper)
    await wrapper.find('[data-tid="setup-estop"]').trigger('click')
    expect(order).toContain('stop')
  })

  it('over Bluetooth an older printer takes no stop, so it says where to stop', async () => {
    const state = copy<SetupState>(ready)
    state.driver!.client_id = ME
    setupState.state = state
    const { client } = fake()
    const wrapper = mount(client, { overBluetooth: true })
    await flush(wrapper)
    expect(wrapper.find('[data-tid="setup-estop"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="setup-estop-at-printer"]').text()).toContain('screen')
  })
})
