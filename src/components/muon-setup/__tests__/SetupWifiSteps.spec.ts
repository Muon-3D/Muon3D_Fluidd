import { mount as mountPage, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SetupWifiSteps from '../SetupWifiSteps.vue'
import SetupGateCard from '../SetupGateCard.vue'
import { joinErrorCopy, validPsk, writeErrorCopy } from '@/services/muon-setup/wifiCopy'
import { resetSetupState, setLocal, setupState } from '@/services/muon-setup/state'
import { createSetupClient, SetupHttpError, type SetupClient } from '@/services/muon-setup/client'
import type { SetupResult, SetupState } from '@/services/muon-setup/types'
import newState from '@/services/muon-setup/__tests__/fixtures/state.01-new.json'
import networkPhone from '@/services/muon-setup/__tests__/fixtures/state.02-network-phone-driver.json'
import joining from '@/services/muon-setup/__tests__/fixtures/state.04-joining.json'
import regionConfirm from '@/services/muon-setup/__tests__/fixtures/state.04b-region-confirm.json'
import wrongPassword from '@/services/muon-setup/__tests__/fixtures/state.05-network-wrong-password.json'
import euNetworks from '@/services/muon-setup/__tests__/fixtures/networks.eu-unit.json'
import linkCode from '@/services/muon-setup/__tests__/fixtures/state.06-remote-link-code.json'
import readySelfTest from '@/services/muon-setup/__tests__/fixtures/state.07-ready-self-test.json'
import completeWithSkips from '@/services/muon-setup/__tests__/fixtures/state.08-complete-with-skips.json'
import pickerOptions from '@/services/muon-setup/__tests__/fixtures/options.picker-eu.json'

import stage from '@/locales/setup-parts/english'

// The fixtures' driver is this tab.
const PHONE = '5b1f0c7e-9f7a-4f5e-8f0a-2d6f3c1a9b10'
const copy = (fixture: unknown): SetupState => JSON.parse(JSON.stringify(fixture))

function fakeClient () {
  const posts: Array<[string, Record<string, unknown> | undefined, unknown]> = []
  const order: string[] = []
  const client = {
    start: vi.fn(),
    stop: vi.fn(),
    get: vi.fn(async () => null),
    post: vi.fn(async (path: string, body?: Record<string, unknown>, opts?: unknown): Promise<SetupResult> => {
      posts.push([path, body, opts])
      order.push(path)
      return { ok: true, error: null, state: null }
    }),
    claimDriver: vi.fn(async () => { order.push('driver'); return { ok: true, error: null, state: null } }),
    postClock: vi.fn(async () => { order.push('clock'); return null }),
    networks: vi.fn(async () => JSON.parse(JSON.stringify(euNetworks))),
    options: vi.fn(async () => ({ ...JSON.parse(JSON.stringify(pickerOptions)), languages: [{ code: 'en', endonym: 'English' }, { code: 'de', endonym: 'Deutsch' }] })),
    uploadCaCert: vi.fn()
  }
  return { client: client as unknown as SetupClient & typeof client, posts, order }
}

const flush = async (wrapper: { vm: { $nextTick: () => Promise<void> } }) => {
  await new Promise(resolve => setTimeout(resolve, 0))
  await wrapper.vm.$nextTick()
}

function translate (key: string, values: Record<string, unknown> = {}) {
  if (!key.startsWith('app.muon.stage.')) return key
  const text = key.split('.').reduce((node: any, part) => node?.[part], stage)
  return typeof text === 'string' ? text.replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? '')) : key
}

function mount (client: SetupClient) {
  return mountPage(SetupWifiSteps, { propsData: { client, overBluetooth: true }, stubs: { VTextField: true, VIcon: true, VProgressCircular: true, VProgressLinear: true, PlainSendDialog: true, SetupStage: true }, mocks: { $t: translate } })
}

const tid = (wrapper: ReturnType<typeof mount>, id: string) => wrapper.find(`[data-tid="${id}"]`)

beforeEach(() => {
  resetSetupState()
  setupState.local.clientId = PHONE
  setLocal({ droveSetup: false, changingWifi: false, joinRev: null })
})

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('a write from a page that is not at the printer\'s own address', () => {
  it('says where the set-up is, not the printer\'s own sentence', async () => {
    setupState.state = copy(networkPhone)
    const { client } = fakeClient()
    client.post.mockImplementation(async () => { throw new SetupHttpError(403, 'muon_setup: Host is not this printer') })
    const wrapper = mount(client)
    await (wrapper.vm as any).write('name', { name: 'Mallow' })
    expect((wrapper.vm as any).writeError).toBeNull()
    expect(wrapper.text()).toContain("Join the printer's own Wi-Fi")
    wrapper.destroy()
  })
})

describe('a printer that cannot be reached', () => {
  afterEach(() => { vi.useRealTimers() })

  const answering = (claim: () => Response) => createSetupClient({
    overBluetooth: true,
    transport: { fetch: async (_path, init) => init?.method === 'POST' ? claim() : new Response(JSON.stringify({ result: copy(newState) })) }
  })
  const ok = () => new Response(JSON.stringify({ result: { ok: true, error: null, state: null } }))

  it('accepts only one Start while the claim is pending', async () => {
    setupState.state = copy(newState)
    const { client } = fakeClient()
    const wrapper = mount(client)
    const vm = wrapper.vm as any
    await Promise.all([vm.start(), vm.start()])
    expect(client.claimDriver).toHaveBeenCalledTimes(1)
    wrapper.destroy()
  })

  it('does not retry Start on a later step', async () => {
    vi.useFakeTimers()
    setupState.state = copy(newState)
    const claim = vi.fn(() => new Response('', { status: 502 }))
    const wrapper = mount(answering(claim))
    await (wrapper.vm as any).start()
    setupState.state = copy(networkPhone)
    await vi.advanceTimersByTimeAsync(3000)
    expect(claim).toHaveBeenCalledTimes(1)
    wrapper.destroy()
  })

  it('says so after a 502, which is no refusal, and goes on when the next try succeeds', async () => {
    vi.useFakeTimers()
    setupState.state = copy(newState)
    let claims = 0
    const wrapper = mount(answering(() => ++claims === 1 ? new Response('Bad Gateway', { status: 502 }) : ok()))
    await (wrapper.vm as any).start()
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).not.toContain('refused that')
    expect((wrapper.vm as any).writeError).toBe('app.muon.setup.reconnecting.unreachable')
    await vi.advanceTimersByTimeAsync(3000)
    expect(claims).toBeGreaterThan(1)
    expect((wrapper.vm as any).writeError).toBeNull()
    expect(tid(wrapper, 'setup-unreachable').exists()).toBe(false)
    wrapper.destroy()
  })

  it('shows the words while it lasts, and a real refusal keeps the printer\'s own', async () => {
    setupState.state = copy(newState)
    const away = mount(answering(() => new Response('', { status: 504 })))
    await (away.vm as any).start()
    await away.vm.$nextTick()
    expect((away.vm as any).writeError).toBe('app.muon.setup.reconnecting.unreachable')
    away.destroy()
    const no = mount(answering(() => new Response(JSON.stringify({ error: { code: 403, message: 'Not from this page.' } }), { status: 403 })))
    await (no.vm as any).start()
    await no.vm.$nextTick()
    expect((no.vm as any).writeError).toContain('Not from this page.')
    expect(tid(no, 'setup-unreachable').exists()).toBe(false)
    no.destroy()
  })
})

describe('S1 Start', () => {
  it('reserves the same line above Start for reconnecting and the later reminder', async () => {
    setupState.state = copy(newState)
    const page = mountPage(SetupWifiSteps, {
      propsData: { client: fakeClient().client, saysReconnecting: true },
      stubs: { SetupStage: true },
      mocks: { $t: translate }
    })
    try {
      const line = page.get('main .connection').element
      expect(line.nextElementSibling?.querySelector('[data-tid=setup-start]')).toBeTruthy()
      setupState.disconnectedSince = page.vm.now - 5000
      await page.vm.$nextTick()
      expect(tid(page, 'setup-reconnecting').element).toBe(line)
      expect(line.textContent?.trim()).toBe('Reconnecting to Walnut')
      setupState.disconnectedSince -= 10000
      await page.vm.$nextTick()
      expect(line.textContent).toContain('Check the printer')
    } finally {
      setupState.disconnectedSince = null
      page.destroy()
    }
  })

  it("claims the driver first, then posts the owner's clock, and leaves the language for the first thing the person sets", async () => {
    setupState.state = copy(newState)
    const { client, order, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect(wrapper.text()).toContain('over Bluetooth')
    await (wrapper.vm as any).start()
    expect(order).toEqual(['driver', 'clock'])
    setupState.state = { ...copy(newState), cursor: 'network' }
    await (wrapper.vm as any).skipNetwork()
    expect(order).toEqual(['driver', 'clock', 'language', 'skip'])
    expect(posts[0][1]).toEqual({ code: expect.any(String) })
  })
})

describe('S3 Wi-Fi', () => {
  beforeEach(() => { setupState.state = copy(networkPhone) })

  it.each([
    [0, '0 networks nearby'],
    [1, '1 network nearby'],
    [2, '2 networks nearby']
  ] as const)('reports %i networks after scanning', async (count, expected) => {
    const wrapper = mount(fakeClient().client)
    await flush(wrapper)
    await wrapper.setData({ networks: euNetworks.networks.slice(0, count) })
    expect(wrapper.text()).toContain(expected)
    expect(tid(wrapper, 'wifi-none').exists()).toBe(count === 0)
    wrapper.destroy()
  })

  it('keeps the cable address outside the action', async () => {
    const wrapper = mount(fakeClient().client)
    await flush(wrapper)
    await wrapper.setData({ cable: '192.0.2.1' })
    expect(wrapper.text()).toContain('Connected by cable · 192.0.2.1')
    expect(tid(wrapper, 'wifi-cable').text()).toBe('Use this connection')
    wrapper.destroy()
  })

  it('keeps an unsent key masked through a lost state and a failed rescan', async () => {
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    await tid(wrapper, 'wifi-HomeWiFi').trigger('click')
    await wrapper.setData({ password: 'correct horse', showPassword: true })
    setupState.state = null
    await flush(wrapper)
    client.networks.mockResolvedValueOnce({ ok: false, networks: [] })
    setupState.state = copy(networkPhone)
    await flush(wrapper)
    expect(wrapper.vm).toMatchObject({ selected: 'HomeWiFi', password: 'correct horse', showPassword: false })
    expect(tid(wrapper, 'wifi-key').exists()).toBe(false)
    expect(tid(wrapper, 'wifi-connect').attributes('disabled')).toBeDefined()
    wrapper.destroy()
  })

  it.each([true, false])('starts a fresh scan for another printer and ignores the previous scan, with a gap: %s', async gap => {
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    await tid(wrapper, 'wifi-HomeWiFi').trigger('click')
    await wrapper.setData({ password: 'correct horse' })
    let reply!: (result: typeof euNetworks) => void
    client.networks.mockReturnValueOnce(new Promise<typeof euNetworks>(resolve => { reply = resolve }))
    const previous = wrapper.vm.scan(true)
    if (gap) {
      setupState.state = null
      await flush(wrapper)
    }
    const other = copy(networkPhone)
    other.printer.fingerprint = 'another'
    client.networks.mockResolvedValueOnce({ ok: false, networks: [] })
    setupState.state = other
    await flush(wrapper)
    expect(wrapper.vm.password).toBe('')
    expect(wrapper.vm.selected).toBeNull()
    expect(wrapper.vm.networks).toEqual([])
    expect(tid(wrapper, 'wifi-scan-error').exists()).toBe(true)
    reply(euNetworks)
    await previous
    expect(wrapper.vm.networks).toEqual([])
    wrapper.destroy()
  })

  it.each(['background', 'disconnect'])('keeps the draft but hides the key on %s', async reason => {
    const wrapper = mount(fakeClient().client)
    await flush(wrapper)
    await tid(wrapper, 'wifi-HomeWiFi').trigger('click')
    await wrapper.setData({ password: 'correct horse', showPassword: true })
    if (reason === 'background') {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
      document.dispatchEvent(new Event('visibilitychange'))
    } else setupState.disconnectedSince = Date.now()
    await wrapper.vm.$nextTick()
    expect(wrapper.vm).toMatchObject({ password: 'correct horse', showPassword: false })
    setupState.disconnectedSince = null
    await tid(wrapper, 'wifi-BT-Hub-8JX2').trigger('click')
    expect(wrapper.vm.password).toBe('')
    wrapper.destroy()
  })

  it.each([true, false])('drops the draft if security changes, with a missed scan: %s', async gap => {
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    await tid(wrapper, 'wifi-HomeWiFi').trigger('click')
    await wrapper.setData({ password: 'correct horse' })
    if (gap) {
      client.networks.mockResolvedValueOnce({ ...euNetworks, networks: [] })
      await wrapper.vm.scan(true)
    }
    client.networks.mockResolvedValueOnce({ ...euNetworks, networks: [{ ...euNetworks.networks[0], security: 'open' }] })
    await wrapper.vm.scan(true)
    expect(wrapper.vm).toMatchObject({ password: '', selected: null })
    wrapper.destroy()
  })

  it('keeps a typed key beyond ten minutes while reconnecting', async () => {
    const wrapper = mount(fakeClient().client)
    await flush(wrapper)
    await tid(wrapper, 'wifi-HomeWiFi').trigger('click')
    vi.useFakeTimers()
    try {
      await wrapper.setData({ password: 'correct horse' })
      await vi.advanceTimersByTimeAsync(599000)
      setupState.state = null
      await wrapper.vm.$nextTick()
      expect(wrapper.vm.password).toBe('correct horse')
      await vi.advanceTimersByTimeAsync(2000)
      expect(wrapper.vm.password).toBe('correct horse')
    } finally {
      vi.useRealTimers()
      wrapper.destroy()
    }
  })

  it('drops an unsent key when leaving the page in S0', async () => {
    const wrapper = mount(fakeClient().client)
    await flush(wrapper)
    await tid(wrapper, 'wifi-HomeWiFi').trigger('click')
    await wrapper.setData({ password: 'correct horse' })
    setupState.state = null
    await flush(wrapper)
    window.dispatchEvent(new Event('pagehide'))
    expect(wrapper.vm.password).toBe('')
    wrapper.destroy()
  })

  it('accepts Enter without submitting an account form', async () => {
    vi.stubGlobal('CSS', { supports: () => true })
    const { client, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    await tid(wrapper, 'wifi-HomeWiFi').trigger('click')
    const field = tid(wrapper, 'wifi-key')
    expect(field.attributes('type')).toBe('password')
    expect(field.attributes('label')).toBe('Wi-Fi key for HomeWiFi')
    expect(field.attributes('aria-label')).toBe('Wi-Fi key for HomeWiFi, hidden')
    expect(field.attributes('autocomplete')).toBe('off')
    expect(field.attributes('name')).toBeUndefined()
    expect(field.element.closest('form')).toBeNull()
    await wrapper.setData({ password: 'correct horse' })
    tid(wrapper, 'wifi-key').vm.$emit('keydown', new KeyboardEvent('keydown', { key: 'Enter' }))
    await flush(wrapper)
    expect(posts.map(p => p[0])).toEqual(['network'])
    wrapper.destroy()
  })

  it('clears a revealed key when leaving Wi-Fi without joining', async () => {
    const wrapper = mount(fakeClient().client)
    await flush(wrapper)
    await tid(wrapper, 'wifi-HomeWiFi').trigger('click')
    await wrapper.setData({ password: 'correct horse', showPassword: true })
    expect(tid(wrapper, 'wifi-key').attributes('type')).toBe('text')
    setupState.state = { ...copy(networkPhone), cursor: 'name' }
    await flush(wrapper)
    expect(wrapper.vm).toMatchObject({ password: '', showPassword: false })
    wrapper.destroy()
  })

  it('offers the cable address even when the first Wi-Fi scan fails', async () => {
    const { client } = fakeClient()
    client.networks.mockResolvedValueOnce({ ok: false, networks: [], ethernet: { carrier: true, address: '192.0.2.1' } })
    const wrapper = mount(client)
    await flush(wrapper)
    expect(tid(wrapper, 'wifi-scan-error').exists()).toBe(true)
    expect(tid(wrapper, 'wifi-cable').exists()).toBe(true)
    expect(wrapper.text()).toContain('192.0.2.1')
    wrapper.destroy()
  })

  it.each(['missing', 'failed'])('hides the row until its network returns when a scan is %s', async result => {
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    await tid(wrapper, 'wifi-HomeWiFi').trigger('click')
    await wrapper.setData({ password: 'correct horse', showPassword: true })
    client.networks.mockResolvedValueOnce({ ...euNetworks, ok: result === 'missing', networks: [] })
    await tid(wrapper, 'wifi-scan').trigger('click')
    await flush(wrapper)
    expect(tid(wrapper, 'wifi-HomeWiFi').exists()).toBe(false)
    expect(tid(wrapper, 'wifi-connect').attributes('disabled')).toBeDefined()
    expect(wrapper.vm.showPassword).toBe(false)
    await wrapper.vm.scan(true)
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'wifi-key').attributes('type')).toBe('password')
    expect(wrapper.vm.password).toBe('correct horse')
    wrapper.destroy()
  })

  it('keeps the list, the row and the key when a scan gets no answer, or the router changes its protection', async () => {
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    await tid(wrapper, 'wifi-HomeWiFi').trigger('click')
    await wrapper.setData({ password: 'correct horse' })
    client.networks.mockRejectedValueOnce(new Error('Offline'))
    await wrapper.vm.scan(true)
    await flush(wrapper)
    expect(tid(wrapper, 'wifi-scan-error').exists()).toBe(true)
    expect(tid(wrapper, 'wifi-key').exists()).toBe(true)
    client.networks.mockResolvedValueOnce({
      ...euNetworks,
      networks: euNetworks.networks.map((n: any) => n.ssid === 'HomeWiFi' ? { ...n, security: 'wpa2_wpa3' } : n)
    })
    await wrapper.vm.scan(true)
    await flush(wrapper)
    expect(wrapper.vm.selected).toBe('HomeWiFi')
    expect(wrapper.vm.password).toBe('correct horse')
    wrapper.destroy()
  })

  it("scans on entry, and says which networks it can't join here", async () => {
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect(client.networks).toHaveBeenCalledWith(true)
    const vm = wrapper.vm as any
    const byName = Object.fromEntries(vm.networks.map((n: any) => [n.ssid, vm.unusable(n)]))
    expect(byName).toEqual({
      HomeWiFi: null,
      'BT-Hub-8JX2': null,
      'Neighbour 5G': null,
      eduroam: expect.stringContaining('Enterprise'),
      OldRouter: 'Not supported'
    })
  })

  it('posts the join with the password, remembers it is this tab’s join, and forgets the password', async () => {
    const { client, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    const vm = wrapper.vm as any
    const home = vm.networks[0]
    vm.choose(home)
    vm.password = 'correct horse battery staple'
    await vm.join(home)
    expect(posts).toEqual([['network', {
      kind: 'wifi', ssid: 'HomeWiFi', hidden: false, security: 'wpa2', psk: 'correct horse battery staple', region: null, eap: null
    }, undefined]])
    expect(setupState.local.joinRev).toBe(networkPhone.rev)
    expect(vm.password).toBe('')
  })

  it('refuses a password no network would take, without sending it', async () => {
    const { client, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    const vm = wrapper.vm as any
    vm.choose(vm.networks[0])
    vm.password = 'short'
    await vm.join(vm.networks[0])
    expect(posts).toEqual([])
    expect(vm.passwordError).toMatch(/8 to 63/)
  })

  it('skips only after the owner confirms', async () => {
    const { client, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    const vm = wrapper.vm as any
    vm.confirmSkip = true
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('will stay offline')
    await vm.skipNetwork()
    expect(posts).toEqual([['skip', { step: 'network' }, undefined]])
  })
})

describe('S4 and S4r', () => {
  it('follows the join through its checklist', async () => {
    setupState.state = copy(joining)
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    const list = (wrapper.vm as any).checklist
    expect(list.map((i: any) => i.status)).toEqual(['done', 'now', 'next', 'next'])
  })

  it("shows this tab's failed join, and Try again goes back to the list", async () => {
    setupState.state = copy(wrongPassword)
    setLocal({ joinRev: 7 })
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect(tid(wrapper, 'join-error').text()).toBe('That password didn’t work. Check it and try again.')
    await tid(wrapper, 'join-retry').trigger('click')
    expect((wrapper.vm as any).screen).toBe('S3')
  })

  it('never reveals the password after Try again, and hides it again when the row changes', async () => {
    setupState.state = copy(wrongPassword)
    setupState.state!.steps.network.error = { ...setupState.state!.steps.network.error!, detail: { ssid: 'HomeWiFi' } }
    setLocal({ joinRev: 7 })
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    await tid(wrapper, 'join-retry').trigger('click')
    await flush(wrapper)
    expect(tid(wrapper, 'wifi-key').attributes('type')).toBe('password')
    expect(wrapper.get('h1').text()).toBe('HomeWiFi')
    // Revealed by the owner, then another row opens: hidden again.
    ;(wrapper.vm as any).showPassword = true
    await tid(wrapper, 'wifi-BT-Hub-8JX2').trigger('click')
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'wifi-key').attributes('type')).toBe('password')
  })

  it('hides a revealed password when the owner chooses another network', async () => {
    setupState.state = copy(wrongPassword)
    setLocal({ joinRev: 7 })
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    ;(wrapper.vm as any).showPassword = true
    await tid(wrapper, 'join-another').trigger('click')
    expect((wrapper.vm as any).showPassword).toBe(false)
  })

  it('confirms the region the printer detected after joining', async () => {
    setupState.state = copy(regionConfirm)
    const { client, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect(tid(wrapper, 'join-done').text()).toContain('is on HomeWiFi now.')
    expect(wrapper.text()).toContain('United Kingdom')
    await (wrapper.vm as any).confirmRegion()
    expect(posts).toEqual([['region', { country: 'GB' }, undefined]])
  })
})

describe('the step card', () => {
  it('puts each step in the card, with its place among the steps', async () => {
    setupState.state = copy(networkPhone)
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect(wrapper.find('.progress').attributes('aria-valuetext')).toBe('Step 2')
    expect(wrapper.find('h1').text()).toBe('Choose your Wi-Fi')
    const state = copy(networkPhone)
    state.cursor = 'remote'
    state.steps.update.status = 'hidden'
    setupState.state = state
    await flush(wrapper)
    expect(wrapper.find('.progress').attributes('aria-valuetext')).toBe('Step 4')
    state.steps.update.status = 'skipped'
    await flush(wrapper)
    expect(wrapper.find('.progress').attributes('aria-valuetext')).toBe('Step 5')
    state.state = 'complete'
    state.cursor = 'finish'
    setLocal({ droveSetup: true })
    await flush(wrapper)
    expect(wrapper.find('.progress').attributes('aria-valuetext')).toBe('Step 7 of 7')
    wrapper.destroy()
  })

  it('opens the chosen network\'s password in place with Connect under it, and drops the footer one', async () => {
    setupState.state = copy(networkPhone)
    const { client, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect(wrapper.findAll('[data-tid="wifi-connect"]').length).toBe(1)
    expect(tid(wrapper, 'wifi-connect').attributes('disabled')).toBeDefined()
    await tid(wrapper, 'wifi-HomeWiFi').trigger('click')
    expect(tid(wrapper, 'wifi-key').exists()).toBe(true)
    // One Connect, inside the open row: no second tab stop in the footer.
    expect(wrapper.findAll('[data-tid="wifi-connect"]').length).toBe(1)
    expect(tid(wrapper, 'wifi-connect').attributes('type')).toBe('button')
    expect(tid(wrapper, 'wifi-connect').attributes('disabled')).toBeDefined()
    ;(wrapper.vm as any).password = 'correct horse battery staple'
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'wifi-connect').attributes('disabled')).toBeUndefined()
    expect((wrapper.vm as any).selectedNetwork.ssid).toBe('HomeWiFi')
    await tid(wrapper, 'wifi-connect').trigger('click')
    await flush(wrapper)
    expect(posts.map(p => p[0])).toEqual(['network'])
  })
})

describe('S5 name, updates and your account', () => {
  const at = (cursor: 'name' | 'update' | 'remote') => {
    const state = copy(linkCode)
    state.cursor = cursor
    state.steps.remote = { status: 'pending', mode: null, link: null, error: null }
    if (cursor === 'name') state.steps.name.status = 'pending'
    if (cursor !== 'remote') state.steps.update.status = 'pending'
    return state
  }

  it('names the printer, and Back goes to the step before', async () => {
    setupState.state = at('name')
    const { client, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    const vm = wrapper.vm as any
    expect(vm.screen).toBe('S5')
    expect(vm.nameDraft).toBe('Walnut')
    vm.nameDraft = '  Workshop  '
    await tid(wrapper, 'name-save').trigger('click')
    await flush(wrapper)
    await tid(wrapper, 'setup-back').trigger('click')
    await flush(wrapper)
    expect(posts).toEqual([['name', { name: 'Workshop' }, undefined], ['goto', { step: 'network' }, undefined]])
  })

  it('installs the update, or leaves it for later', async () => {
    setupState.state = at('update')
    const { client, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect(wrapper.find('h1').text()).toBe('Update available')
    await tid(wrapper, 'update-go').trigger('click')
    await flush(wrapper)
    await tid(wrapper, 'update-later').trigger('click')
    await flush(wrapper)
    expect(posts.map(p => p[1])).toEqual([{ action: 'install' }, { action: 'later' }])
    expect(wrapper.emitted('installing')).toHaveLength(1)
  })

  it('warns over Bluetooth that installing restarts the printer and drops the link', async () => {
    setupState.state = at('update')
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect(tid(wrapper, 'update-ble-warning').text()).toMatch(/restarts.*Bluetooth link drops/s)
    await wrapper.setProps({ overBluetooth: false })
    expect(tid(wrapper, 'update-ble-warning').exists()).toBe(false)
  })

  it('sends one write when a button is pressed twice before the first answers', async () => {
    setupState.state = at('update')
    const { client, posts } = fakeClient()
    let release: () => void = () => {}
    client.post.mockImplementationOnce(async (path: string, body?: Record<string, unknown>) => {
      posts.push([path, body, undefined])
      await new Promise<void>(resolve => { release = resolve })
      return { ok: true, error: null, state: null }
    })
    const wrapper = mount(client)
    await flush(wrapper)
    const go = tid(wrapper, 'update-go')
    await go.trigger('click')
    await go.trigger('click')
    release()
    await flush(wrapper)
    expect(posts).toHaveLength(1)
  })

  it('offers the account link, only on this network, or Skip for now', async () => {
    setupState.state = at('remote')
    const { client, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    const vm = wrapper.vm as any
    expect(vm.remoteChoice).toBe('cloud')
    await tid(wrapper, 'remote-continue').trigger('click')
    await flush(wrapper)
    await tid(wrapper, 'remote-skip').trigger('click')
    await flush(wrapper)
    expect(posts).toEqual([['remote', { mode: 'cloud' }, undefined], ['remote', { mode: 'later' }, undefined]])
  })

  it('falls back to the working choice if the internet goes after the link was picked', async () => {
    setupState.state = at('remote')
    const { client, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect((wrapper.vm as any).remoteChoice).toBe('cloud')
    setupState.state!.steps.network.internet = false
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'remote-cloud').attributes('aria-checked')).toBe('false')
    await tid(wrapper, 'remote-continue').trigger('click')
    await flush(wrapper)
    expect(posts.some(p => (p[1] as any)?.mode === 'cloud')).toBe(false)
  })

  it('keeps Continue off while the selected option is blocked', async () => {
    setupState.state = at('remote')
    const { client, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    setupState.state!.steps.network.internet = false
    await wrapper.vm.$nextTick()
    // A stale selection the watcher would repair: force it to prove Continue itself holds.
    ;(wrapper.vm as any).remoteChoice = 'cloud'
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'remote-continue').attributes('disabled')).toBeDefined()
    await tid(wrapper, 'remote-continue').trigger('click')
    expect(posts).toEqual([])
  })

  it("doesn't offer the account link without the internet", async () => {
    const state = at('remote')
    state.steps.network.internet = false
    setupState.state = state
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect((wrapper.vm as any).remoteChoice).toBe('local')
    expect(tid(wrapper, 'remote-cloud').attributes('disabled')).toBeDefined()
    expect(tid(wrapper, 'remote-cloud').text()).toContain('Needs Walnut on the internet')
  })
})

describe('S6 and S7', () => {
  it('shows the link code, and Back cancels the link', async () => {
    setupState.state = copy(linkCode)
    const { client, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect(tid(wrapper, 'link-code').text()).toBe('482913')
    await (wrapper.vm as any).cancelLink()
    expect(posts).toEqual([['remote/cancel', {}, { rev: false }]])
  })

  it('opens a link the printer sends only if it is http or https', async () => {
    for (const [url, opens] of [['https://example.test/link', true], ['javascript:void 0', false]] as const) {
      setupState.state = copy(linkCode)
      Object.assign(setupState.state!.steps.remote.link!, { url })
      const wrapper = mount(fakeClient().client)
      await flush(wrapper)
      expect(tid(wrapper, 'link-open').exists()).toBe(opens)
      wrapper.destroy()
    }
  })

  it('lists the first calibration, and offers Skip only for what is optional', async () => {
    setupState.state = copy(readySelfTest)
    setupState.state!.driver = { ...setupState.state!.driver!, kind: 'phone', client_id: PHONE }
    const { client, posts } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect((wrapper.vm as any).screen).toBe('S7')
    expect(tid(wrapper, 'ready-self_test').text()).toContain('Running now')
    expect(tid(wrapper, 'ready-skip-transport_clips').exists()).toBe(false)
    expect(tid(wrapper, 'ready-skip-self_test').exists()).toBe(false)
    expect(tid(wrapper, 'ready-skip-load_filament').exists()).toBe(true)
    await tid(wrapper, 'ready-skip-load_filament').trigger('click')
    await flush(wrapper)
    expect(posts).toEqual([['ready', { action: 'skip', item: 'load_filament' }, undefined]])
  })

  it.each([
    ['skipped', 'Its first calibration is still to do. Its screen offers it.'],
    ['done', 'is ready for its first print.']
  ] as const)('the last page says one thing: with the first calibration %s, "%s"', async (status, says) => {
    setupState.state = copy(completeWithSkips)
    setupState.state!.steps.ready.status = status as never
    const wrapper = mount(fakeClient().client)
    await flush(wrapper)
    const page = (wrapper.vm as any).page
    expect([page.screen, page.sub]).toEqual(['ready', says])
    expect(wrapper.text()).toContain(says)
    expect(['is ready for its first print.', 'still to do'].filter(words => wrapper.text().includes(words))).toHaveLength(1)
  })

  it("follows the printer's screen when it is in charge", async () => {
    setupState.state = copy(readySelfTest)
    const { client } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect((wrapper.vm as any).screen).toBe('S9')
    expect(wrapper.find('h1').text()).toBe('Carry on at Walnut’s screen')
  })
})

describe('copy', () => {
  it('follows 08-errors.md', () => {
    expect(joinErrorCopy({ code: 'ssid_not_found' }, 'Walnut', 'HomeWiFi')).toBe("Walnut can't see HomeWiFi from here.")
    expect(joinErrorCopy({ code: 'mystery' }, 'Walnut', 'HomeWiFi')).toBe("Walnut couldn't join HomeWiFi.")
  })

  it('takes 8 to 63 characters, or 64 hex digits', () => {
    expect(validPsk('12345678')).toBe(true)
    expect(validPsk('1234567')).toBe(false)
    expect(validPsk('a'.repeat(64))).toBe(true)
    expect(validPsk('z'.repeat(64))).toBe(false)
  })
})

describe('S0 waiting for the printer (KAN-9496)', () => {
  it('says it is connecting, never the printer-screen card', () => {
    setupState.state = null
    const { client } = fakeClient()
    const wrapper = mount(client)
    expect(tid(wrapper, 'setup-connecting').exists()).toBe(true)
    expect(wrapper.text()).toContain('Connecting to your printer')
    expect(wrapper.text()).not.toContain('Someone is setting')
  })
})

const mountAuto = (client: SetupClient, autoStart: boolean) =>
  mountPage(SetupWifiSteps, { propsData: { client, overBluetooth: true, autoStart }, stubs: { VTextField: true, VIcon: true, VProgressCircular: true, VProgressLinear: true, PlainSendDialog: true, SetupStage: true }, mocks: { $t: translate } })

describe('autoStart (KAN-9496)', () => {
  it('presses Start once, after the language list, with no click', async () => {
    setupState.state = copy(newState)
    const { client, order } = fakeClient()
    const wrapper = mountAuto(client, true)
    await flush(wrapper)
    await flush(wrapper)
    expect(order).toEqual(['driver', 'clock'])
    await flush(wrapper)
    expect(order).toEqual(['driver', 'clock'])
  })

  it('does nothing without autoStart', async () => {
    setupState.state = copy(newState)
    const { client, order } = fakeClient()
    const wrapper = mount(client)
    await flush(wrapper)
    expect(order).toEqual([])
  })

  it('waits for autoStart to turn on (the identity check), then starts once', async () => {
    setupState.state = copy(newState)
    const { client, order } = fakeClient()
    const wrapper = mountAuto(client, false)
    await flush(wrapper)
    expect(order).toEqual([])
    await wrapper.setProps({ autoStart: true })
    await flush(wrapper)
    await flush(wrapper)
    expect(order).toEqual(['driver', 'clock'])
  })

  it('claims nothing when autoStart is taken back before the wait ends (a mismatch)', async () => {
    setupState.state = copy(newState)
    const { client, order } = fakeClient()
    client.options.mockImplementation(() => new Promise(() => {}) as never)
    vi.useFakeTimers()
    try {
      const wrapper = mountAuto(client, true)
      await wrapper.vm.$nextTick()
      await wrapper.setProps({ autoStart: false })
      await vi.advanceTimersByTimeAsync(3000)
      expect(order).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('claims nothing once the page is gone', async () => {
    setupState.state = copy(newState)
    const { client, order } = fakeClient()
    client.options.mockImplementation(() => new Promise(() => {}) as never)
    vi.useFakeTimers()
    try {
      const wrapper = mountAuto(client, true)
      await wrapper.vm.$nextTick()
      wrapper.destroy()
      await vi.advanceTimersByTimeAsync(3000)
      expect(order).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('S0 and unavailable (KAN-9496)', () => {
  it('offers another try after an unavailable answer', async () => {
    setupState.unavailable = true
    const { client } = fakeClient()
    const wrapper = mount(client)
    await tid(wrapper, 'setup-unavailable-again').trigger('click')
    expect(client.get).toHaveBeenCalledOnce()
    wrapper.destroy()
  })

  it('shows the unavailable card for firmware with no set-up, not Connecting', () => {
    setupState.state = null
    setupState.unavailable = true
    const { client } = fakeClient()
    const wrapper = mount(client)
    expect(tid(wrapper, 'setup-unavailable').exists()).toBe(true)
    expect(tid(wrapper, 'setup-connecting').exists()).toBe(false)
    expect(wrapper.text()).toContain('can’t be set up from a phone yet')
  })

  it('adds what to check after 15 s of silence', async () => {
    setupState.state = null
    const { client } = fakeClient()
    vi.useFakeTimers()
    try {
      const wrapper = mount(client)
      expect(wrapper.text()).not.toContain('Make sure this device')
      await vi.advanceTimersByTimeAsync(14000)
      expect(wrapper.text()).not.toContain('Make sure this device')
      await vi.advanceTimersByTimeAsync(2000)
      expect(wrapper.text()).toContain('Make sure this device is still on the same Wi-Fi network as the printer.')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a Wi-Fi password this page cannot send encrypted (KAN-12698)', () => {
  beforeEach(() => { setupState.state = copy(networkPhone) })

  const open = async (check?: () => Promise<'match' | 'mismatch' | 'unknown'>) => {
    const fake = fakeClient()
    ;(fake.client as any).sendsPlain = () => true
    const wrapper = mount(fake.client)
    if (check) await wrapper.setProps({ checkPrinter: check })
    await flush(wrapper)
    const vm = wrapper.vm as any
    const network = vm.networks.find((n: any) => vm.needsPassword(n) && !vm.unusable(n))
    const join = async () => { vm.password = 'example-passphrase'; await vm.join(network) }
    return { ...fake, vm, join }
  }

  it('asks first, and "Cancel" sends nothing', async () => {
    const { vm, join, posts } = await open()
    await join()
    expect(vm.plainAsk).toMatchObject({ blocked: false })
    vm.cancelPlain()
    await vm.sendPlainly()
    expect(posts).toEqual([])
  })

  it('"Send anyway" sends once with the yes, and the next join asks again', async () => {
    const { vm, join, posts } = await open(async () => 'match')
    await join()
    await Promise.all([vm.sendPlainly(), vm.sendPlainly()])
    expect(posts).toHaveLength(1)
    expect(posts[0][2]).toEqual({ plainConfirmed: true })
    await join()
    expect(vm.plainAsk).not.toBeNull()
    expect(posts).toHaveLength(1)
  })

  it('drops a pending confirmation on pagehide, even during the second identity check', async () => {
    const { vm, join, posts } = await open(async () => 'match')
    await join()
    const sending = vm.sendPlainly()
    window.dispatchEvent(new Event('pagehide'))
    await sending
    expect(vm.password).toBe('')
    expect(posts).toEqual([])
  })

  it('says before the yes that the printer could not be confirmed', async () => {
    const { vm, join, posts } = await open(async () => 'unknown')
    await join()
    expect(vm.plainAsk.unconfirmed).toBe(true)
    await vm.sendPlainly()
    expect(posts).toHaveLength(1)
  })

  it('sends nothing when the address is no longer this printer', async () => {
    let found: 'match' | 'mismatch' = 'match'
    const { vm, join, posts } = await open(async () => found)
    await join()
    found = 'mismatch'
    await vm.sendPlainly()
    expect(posts).toEqual([])
    expect(vm.writeError).toContain('The password was not sent.')
    expect(vm.writeError).toContain('To set that one up, load this page again.')
  })
})

describe('a printer that keeps its owner\u2019s email to itself (KAN-12833)', () => {
  const sub = Object.getOwnPropertyDescriptor((SetupWifiSteps as any).options.computed, 'linkSub')!.value
  const say = (link: object) => (sub.get ?? sub).call({ link, word: (key: string, values: object) => translate('app.muon.stage.' + key, { ...values }) })
  it('says to confirm on the screen, and that it is linked', () => {
    expect(say({ phase: 'offer', account: '' })).toBe("Confirm on the printer's screen.")
    expect(say({ phase: 'linked', account: '' })).toBe('Linked to an account.')
    expect(say({ phase: 'linked', account: 'a@example.com' })).toBe('Linked to a@example.com.')
  })
})

describe('a printer another device holds, on a page that does not go on by itself', () => {
  const held = (phase: 'new' | 'in_progress', pressStart: boolean) => {
    const base = copy(newState)
    setupState.state = { ...base, state: phase, capabilities: { ...base.capabilities, app_setup: 1 }, driver: { kind: 'phone', client_id: 'another', since: 1, renewed: 1, device: 'iphone', lapsed: false } }
    return mountPage(SetupWifiSteps, { propsData: { client: fakeClient().client, pressStart }, stubs: { SetupStage: true }, mocks: { $t: translate } })
  }

  it('asks for Start where nothing was set yet', () => {
    expect(held('new', true).text()).toContain('app.muon.setup.elsewhere.start')
    expect(held('new', true).text()).not.toContain('start_yes')
  })

  it('asks for Start and the yes at the printer once something was set', () => {
    expect(held('in_progress', true).text()).toContain('app.muon.setup.elsewhere.start_yes')
  })

  it('says the same where the printer turned the claim down', () => {
    setupState.state = copy(newState)
    setupState.gate = { kind: 'held', until: null }
    const wrapper = shallowMount(SetupWifiSteps, { propsData: { client: fakeClient().client, pressStart: true }, mocks: { $t: translate } })
    expect(wrapper.findComponent(SetupGateCard).props('body')).toBe('app.muon.setup.elsewhere.start')
  })

  it('keeps its words on every other page', () => {
    expect(held('in_progress', false).text()).toContain('To carry on here, close the page there. It is free again in about a minute.')
  })
})

describe('set-up at the wrong address', () => {
  const raw = 'muon_setup: Host is not this printer'
  afterEach(() => { vi.unstubAllGlobals() })

  it.each(['control.muon3d.com', '10.42.0.1'])('explains a refusal on %s for both claims and later writes', async hostname => {
    vi.stubGlobal('location', new URL('http://' + hostname + '/setup'))
    setupState.state = copy(newState)
    const { client } = fakeClient()
    const error = new SetupHttpError(403, raw)
    client.claimDriver.mockRejectedValue(error)
    client.post.mockRejectedValue(error)
    const wrapper = mount(client)
    for (const method of ['start', 'write']) {
      await (wrapper.vm as any)[method]('name')
      await wrapper.vm.$nextTick()
      expect(wrapper.text()).not.toContain(raw)
      expect(wrapper.text()).toContain(hostname === '10.42.0.1' ? '10.42.0.1' : 'Wi-Fi')
      expect(wrapper.find('a[href="http://10.42.0.1/setup"]').exists()).toBe(hostname === '10.42.0.1')
    }
    wrapper.destroy()
  })

  it('keeps raw refusals out of HTTP errors and structured replies', () => {
    expect(new SetupHttpError(403, raw).message).not.toContain(raw)
    expect(writeErrorCopy({ code: 'other', message: raw }, 'Walnut')).not.toContain(raw)
  })
})

it('keeps a chosen region through refreshes and a refusal, and sends it only on confirmation', async () => {
  setupState.state = copy(regionConfirm)
  const { client } = fakeClient()
  const wrapper = mount(client)
  await flush(wrapper)
  const picker = () => tid(wrapper, 'region-pick')
  await picker().setValue('DE')
  setupState.state = copy(regionConfirm)
  await flush(wrapper)
  expect((picker().element as HTMLSelectElement).value).toBe('DE')
  expect(client.post).not.toHaveBeenCalled()
  client.post.mockResolvedValueOnce({ ok: false, error: { code: 'region_not_offered', message: '' }, state: null })
  await tid(wrapper, 'region-confirm').trigger('click')
  await flush(wrapper)
  expect(client.post.mock.calls).toEqual([['region', { country: 'DE' }, undefined]])
  expect(tid(wrapper, 'write-error').text()).toContain("can't use that region")
  expect((picker().element as HTMLSelectElement).value).toBe('DE')
  wrapper.destroy()
})

it('keeps the first press at the printer and adds advice after thirty seconds', async () => {
  vi.useFakeTimers()
  const { client, posts } = fakeClient()
  setupState.state = { ...copy(newState), state: 'complete', needs_press: true }
  const wrapper = mount(client)
  try {
    await wrapper.setProps({ overBluetooth: false })
    expect(tid(wrapper, 'setup-press-waiting').exists()).toBe(true)
    expect(tid(wrapper, 'setup-press-done').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(29999)
    expect(tid(wrapper, 'setup-press-late').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(tid(wrapper, 'setup-press-late').text()).toContain('Press once more')
    expect(posts).toEqual([])
  } finally {
    wrapper.destroy()
    vi.useRealTimers()
  }
})
