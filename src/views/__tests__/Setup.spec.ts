import { enableAutoDestroy, mount as mountPage } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SetupFrame from '@/components/muon-setup/SetupFrame.vue'
import Setup from '../Setup.vue'
import SetupWifiSteps from '@/components/muon-setup/SetupWifiSteps.vue'
import networks from '@/services/muon-setup/__tests__/fixtures/networks.eu-unit.json'
import SetupStop from '@/components/muon-setup/SetupStop.vue'
import SetupMoving from '@/components/muon-setup/SetupMoving.vue'
import { resetSetupState, setLocal, setupState } from '@/services/muon-setup/state'
import type { SetupState } from '@/services/muon-setup/types'
import newState from '@/services/muon-setup/__tests__/fixtures/state.01-new.json'
import networkPhone from '@/services/muon-setup/__tests__/fixtures/state.02-network-phone-driver.json'
import completeWithSkips from '@/services/muon-setup/__tests__/fixtures/state.08-complete-with-skips.json'

const client = vi.hoisted(() => ({
  start: vi.fn(),
  networks: vi.fn(async () => networks),
  get: vi.fn(),
  stop: vi.fn(),
  post: vi.fn(async () => null),
  options: vi.fn(async () => ({
    languages: [
      { code: 'en', endonym: 'English' },
      { code: 'de', endonym: 'Deutsch' },
      { code: 'fr', endonym: 'Français' }
    ]
  }))
}))
vi.mock('@/services/muon-setup/client', () => ({ setupClient: () => client }))

const move = vi.hoisted(() => vi.fn(async () => false))
const openOwn = vi.hoisted(() => vi.fn())
const its = vi.hoisted(() => ({ page: `${window.location.origin}/` as string | null }))
vi.mock('@/services/muon-setup/arrival', async importOriginal => ({
  ...await importOriginal<object>(),
  moveToNormalPage: move,
  openOwnPage: openOwn,
  ownPage: () => its.page
}))

const loadLocale = vi.hoisted(() => vi.fn(async (locale: string) => locale))
vi.mock('@/plugins/i18n', () => ({ default: { t: (key: string) => key, mergeLocaleMessage: vi.fn() }, loadLocaleMessagesAsync: loadLocale }))

const PHONE = '5b1f0c7e-9f7a-4f5e-8f0a-2d6f3c1a9b10'
const copy = (fixture: unknown): SetupState => JSON.parse(JSON.stringify(fixture))

const mount = async () => {
  const wrapper = mountPage(Setup, {
    stubs: {
      SetupStage: true,
      SetupWifiSteps: {
        name: 'SetupWifiSteps',
        components: { SetupFrame },
        props: ['checkPrinter'],
        template: '<setup-frame view="hot"><template #main><slot name="start" /></template></setup-frame>'
      },
      SetupStop: true
    },
    mocks: { $t: (key: string) => key }
  })
  await new Promise(resolve => setTimeout(resolve, 0))
  await wrapper.vm.$nextTick()
  return wrapper
}

const openLink = (wrapper: Awaited<ReturnType<typeof mount>>) => wrapper.find('a.muon-setup__open')

// A page left up would answer the next test's printer too.
enableAutoDestroy(afterEach)

// The page asks who is at its address when it opens: nobody says so, unless a test does.
beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') })) })
afterEach(() => { vi.unstubAllGlobals() })

describe('the /setup page shell', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetSetupState()
    setLocal({ droveSetup: false, changingWifi: false, joinRev: null })
    setupState.local.clientId = PHONE
    // This address says what the page holds, unless a test has it say something else.
    client.get.mockImplementation(async () => setupState.state)
  })

  afterEach(() => {
    its.page = `${window.location.origin}/`
    vi.restoreAllMocks()
  })

  it('keeps the Wi-Fi step instance across the connecting card', async () => {
    setupState.state = copy(networkPhone)
    const wrapper = mountPage(Setup, {
      stubs: { SetupStop: true, SetupStage: true, VIcon: true, AppBtn: true, VTextField: true, VBtn: true, VProgressCircular: true },
      mocks: { $t: (key: string) => key }
    })
    await new Promise(resolve => setTimeout(resolve, 0))
    await vi.dynamicImportSettled()
    await wrapper.get('[data-tid="wifi-HomeWiFi"]').trigger('click')
    const field = () => wrapper.get('[data-tid="wifi-key"]')
    field().vm.$emit('input', 'correct horse')
    await wrapper.vm.$nextTick()
    setupState.state = null
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-tid="setup-connecting"]').exists()).toBe(true)
    setupState.state = copy(networkPhone)
    await wrapper.vm.$nextTick()
    expect((wrapper.findComponent(SetupWifiSteps).vm as SetupWifiSteps).password).toBe('correct horse')
    expect(field().attributes('type')).toBe('password')
  })

  it('starts its own client, and asks for the setup languages', async () => {
    const wrapper = await mount()
    expect(client.start).toHaveBeenCalledTimes(1)
    expect(client.options).toHaveBeenCalledWith()
    wrapper.destroy()
    expect(client.stop).toHaveBeenCalledTimes(1)
  })

  it('offers another try when setup is unavailable', async () => {
    setupState.unavailable = true
    const wrapper = await mount()
    await wrapper.find('[data-tid="setup-unavailable-again"]').trigger('click')
    expect(client.get).toHaveBeenCalledOnce()
    wrapper.destroy()
  })

  it("says a printer without muon_setup can't be set up from a phone, and links to its page", async () => {
    setupState.unavailable = true
    const wrapper = await mount()

    expect(wrapper.text()).toContain('app.muon.stage.unavailable.title')
    expect(wrapper.text()).not.toContain('app.muon.stage.connecting.title')
    expect(openLink(wrapper).attributes('href')).toBe(`${window.location.origin}/`)
    // A plain link: captive-portal windows ignore new windows.
    expect(openLink(wrapper).attributes('target')).toBeUndefined()
  })

  it('offers the full page on S1', async () => {
    setupState.state = copy(newState)
    const wrapper = await mount()

    expect(openLink(wrapper).exists()).toBe(true)
    expect(openLink(wrapper).text()).toBe('app.muon.setup.open')
  })

  it.each([['skipped', 'checks_left', 'ready'], ['done', 'ready', 'checks_left']] as const)('says what a set-up printer is ready for, and links to it, on S10: first calibration %s', async (status, says, never) => {
    setupState.state = copy(completeWithSkips)
    setupState.state!.steps.ready.status = status as never
    const wrapper = await mount()

    expect(wrapper.text()).toContain('app.muon.stage.done.' + says)
    expect(wrapper.text()).not.toContain('app.muon.stage.done.' + never)
    expect(openLink(wrapper).exists()).toBe(true)
  })

  const button = (wrapper: Awaited<ReturnType<typeof mount>>) => wrapper.findComponent(SetupStop).props('button')

  it('a finished printer found on arrival moves to its own page, and nothing is claimed meanwhile', async () => {
    move.mockImplementationOnce(() => new Promise<boolean>(() => {}))
    setupState.state = copy(completeWithSkips)
    const wrapper = await mount()

    expect(move).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).not.toContain('app.muon.stage.done.')
    expect(openLink(wrapper).exists()).toBe(false)
    wrapper.destroy()
  })

  it('where its page cannot open here, says set up and draws the stop', async () => {
    setupState.state = copy(completeWithSkips)
    const wrapper = await mount()

    expect(wrapper.text()).toContain('app.muon.stage.done.checks_left')
    expect(button(wrapper)).toBe(true)
    wrapper.destroy()
  })

  it('moves too when another device finishes during the visit', async () => {
    setupState.state = copy(networkPhone)
    setupState.local.clientId = 'somebody-else'
    const wrapper = await mount()
    expect(move).not.toHaveBeenCalled()

    setupState.state = copy(completeWithSkips)
    await vi.waitFor(() => { expect(move).toHaveBeenCalledTimes(1) })
    wrapper.destroy()
  })

  it('the state came from the printer Control has open, and this one is not set up: the page stays', async () => {
    client.get.mockImplementation(async () => { setupState.state = copy(newState); return setupState.state })
    setupState.state = copy(completeWithSkips)
    const wrapper = await mount()

    expect(client.get).toHaveBeenCalledTimes(1)
    expect(move).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('app.muon.stage.done.ready')
    expect(button(wrapper)).toBe(false)
  })

  it('it says nothing when it is asked once more: the page stays', async () => {
    client.get.mockImplementation(async () => null)
    setupState.state = copy(completeWithSkips)
    await mount()
    expect(client.get).toHaveBeenCalledTimes(1)
    expect(move).not.toHaveBeenCalled()
  })

  it('it does not answer when it is asked once more: draws the stop after a few seconds, and an answer after that moves nothing', async () => {
    let answer!: (state: unknown) => void
    client.get.mockImplementation(() => new Promise(resolve => { answer = resolve }))
    vi.useFakeTimers()
    try {
      setupState.state = copy(completeWithSkips)
      const wrapper = mountPage(Setup, { stubs: { SetupStage: true, SetupWifiSteps: true, SetupStop: true, SetupMoving: true }, mocks: { $t: (key: string) => key } })
      await vi.advanceTimersByTimeAsync(4900)
      expect(button(wrapper)).toBe(false)
      await vi.advanceTimersByTimeAsync(200)
      expect(button(wrapper)).toBe(true)
      expect(wrapper.text()).toContain('app.muon.stage.done.checks_left')
      answer(copy(completeWithSkips))
      client.get.mockImplementation(async () => copy(completeWithSkips))
      await vi.advanceTimersByTimeAsync(6000)
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(6000)
      expect(move).not.toHaveBeenCalled()
      expect(button(wrapper)).toBe(true)
      expect(openLink(wrapper).exists()).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('the stop was drawn as its software had no phone set-up, and then it says that it is set up: the page stays', async () => {
    setupState.unavailable = true
    const wrapper = await mount()
    expect(button(wrapper)).toBe(true)
    setupState.unavailable = false
    setupState.state = copy(completeWithSkips)
    await new Promise(resolve => setTimeout(resolve, 0))
    await wrapper.vm.$nextTick()
    expect(move).not.toHaveBeenCalled()
    expect(button(wrapper)).toBe(true)
  })

  it('a page left while the printer is asked does not move', async () => {
    let answer!: (state: unknown) => void
    client.get.mockImplementation(() => new Promise(resolve => { answer = resolve }))
    setupState.state = copy(completeWithSkips)
    const wrapper = await mount()
    wrapper.destroy()
    answer(copy(completeWithSkips))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(move).not.toHaveBeenCalled()
  })

  describe('who is at the address, which the steps ask before a Wi-Fi password', () => {
    const says = (identity: object | null) => vi.stubGlobal('fetch', vi.fn(async () => {
      if (!identity) throw new TypeError('Failed to fetch')
      return new Response(JSON.stringify({ result: identity }))
    }))
    const page = async (identity: object | null) => {
      says(identity)
      setupState.state = copy(networkPhone)
      const wrapper = await mount()
      return () => wrapper.findComponent({ name: 'SetupWifiSteps' }).props('checkPrinter')() as Promise<string>
    }
    const [A, B] = ['ab'.repeat(32), 'cd'.repeat(32)]

    it.each([
      ['the same one', { suffix: '8a7f', endpoint_id: A }, { suffix: '8a7f', endpoint_id: A }, 'match'],
      ['the same one, whose full id was not known yet', { suffix: '8a7f' }, { suffix: '8a7f', endpoint_id: A }, 'match'],
      ['another one', { suffix: '8a7f', endpoint_id: A }, { suffix: '367a', endpoint_id: B }, 'mismatch'],
      ['another one with the same four characters', { suffix: '8a7f', endpoint_id: A }, { suffix: '8a7f', endpoint_id: B }, 'mismatch'],
      ['one that says no full id any more', { suffix: '8a7f', endpoint_id: A }, { suffix: '8a7f' }, 'unknown'],
      ['nobody', { suffix: '8a7f', endpoint_id: A }, null, 'unknown']
    ])('%s since the page opened', async (_, first, now, expected) => {
      const check = await page(first)
      says(now)
      expect(await check()).toBe(expected)
    })

    it('where nothing was said when the page opened, the first answer is no proof, and another one after it is noticed', async () => {
      const check = await page(null)
      expect(await check()).toBe('unknown')
      says({ suffix: '8a7f' })
      expect(await check()).toBe('unknown')
      expect(await check()).toBe('match')
      says({ suffix: '367a' })
      expect(await check()).toBe('mismatch')
    })
  })

  it('stays, with no stop, on the set-up this visit finished', async () => {
    setupState.state = copy(networkPhone)
    setLocal({ droveSetup: true })
    const wrapper = await mount()
    setupState.state = copy(completeWithSkips)
    await wrapper.vm.$nextTick()

    expect(move).not.toHaveBeenCalled()
    expect(button(wrapper)).toBe(false)
    wrapper.destroy()
  })

  const calibrating = () => ({ ...copy(networkPhone), cursor: 'ready', op: { kind: 'ready_item', item: 'self_test', id: 'op', started: 1 } }) as SetupState

  it('while the printer calibrates, says so, with its page to open and no stop button', async () => {
    setupState.state = calibrating()
    const wrapper = await mount()

    const moving = wrapper.findComponent(SetupMoving)
    expect([moving.props('canOpen'), moving.props('keyToo')]).toEqual([true, true])
    expect(button(wrapper)).toBe(false)
    moving.vm.$emit('open')
    expect(openOwn).toHaveBeenCalledWith({ name: 'Walnut', suffix: '8987' })
  })

  it('names no page to open where this address has none for this printer, and the key all the same', async () => {
    its.page = null
    setupState.state = calibrating()
    const wrapper = await mount()
    const moving = wrapper.findComponent(SetupMoving)
    expect([moving.props('canOpen'), moving.props('keyOpen')]).toEqual([false, true])
  })

  it('a finished printer: the move and "Open" lead to that printer\'s page', async () => {
    its.page = 'http://muon3d.local/walnut-8987'
    setupState.state = copy(completeWithSkips)
    const wrapper = await mount()
    expect(move).toHaveBeenCalledWith({ name: 'Walnut', suffix: '8987' }, expect.any(Function))
    expect(openLink(wrapper).attributes('href')).toBe('http://muon3d.local/walnut-8987')
  })

  it('says it for the whole step; unanswered, it names no page and no key', async () => {
    setupState.state = { ...calibrating(), op: null }
    const wrapper = await mount()
    const moving = wrapper.findComponent(SetupMoving)
    expect([moving.props('canOpen'), moving.props('keyOpen')]).toEqual([true, true])

    setupState.unreachable = true
    await wrapper.vm.$nextTick()
    expect([moving.props('canOpen'), moving.props('keyOpen')]).toEqual([false, false])
  })

  it('has the stop button where the printer\'s software has no phone set-up', async () => {
    setupState.unavailable = true
    const wrapper = await mount()
    expect(button(wrapper)).toBe(true)
  })

  const comeBack = async (wrapper: Awaited<ReturnType<typeof mount>>) => {
    document.dispatchEvent(new Event('visibilitychange'))
    await new Promise(resolve => setTimeout(resolve, 0))
    await wrapper.vm.$nextTick()
  }

  it('coming back to the page it finished on reads again, and moves to the printer\'s own page', async () => {
    setupState.state = copy(networkPhone)
    setLocal({ droveSetup: true })
    const wrapper = await mount()
    setupState.state = copy(completeWithSkips)
    await wrapper.vm.$nextTick()
    client.get.mockClear()
    client.get.mockResolvedValueOnce(copy(completeWithSkips) as never)

    await comeBack(wrapper)
    expect(client.get).toHaveBeenCalled()
    expect(move).toHaveBeenCalledTimes(1)
  })

  it('coming back where the printer does not answer judges nothing anew', async () => {
    setupState.state = copy(networkPhone)
    setLocal({ droveSetup: true })
    const wrapper = await mount()
    setupState.state = copy(completeWithSkips)
    await wrapper.vm.$nextTick()

    client.get.mockResolvedValueOnce(null as never).mockResolvedValueOnce(null as never)
    await comeBack(wrapper)
    expect(move).not.toHaveBeenCalled()
    expect(button(wrapper)).toBe(false)
  })

  it('coming back before its network is: asks until the printer answers, then moves', async () => {
    setupState.state = copy(networkPhone)
    setLocal({ droveSetup: true })
    const wrapper = await mount()
    setupState.state = copy(completeWithSkips)
    await wrapper.vm.$nextTick()
    vi.useFakeTimers()
    try {
      client.get.mockResolvedValue(null as never)
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(9000)
      expect(move).not.toHaveBeenCalled()
      client.get.mockResolvedValue(copy(completeWithSkips) as never)
      await vi.advanceTimersByTimeAsync(5000)
      expect(move).toHaveBeenCalledTimes(1)
      expect(button(wrapper)).toBe(true)
      client.get.mockClear()
      await vi.advanceTimersByTimeAsync(9000)
      expect(client.get).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
      client.get.mockReset()
    }
  })

  it('coming back in the middle of a set-up keeps the visit', async () => {
    setupState.state = copy(networkPhone)
    setLocal({ droveSetup: true })
    const wrapper = await mount()
    await comeBack(wrapper)
    setupState.state = copy(completeWithSkips)
    await wrapper.vm.$nextTick()
    expect(move).not.toHaveBeenCalled()
  })

  it('offers no link in the middle of setup', async () => {
    setupState.state = copy(networkPhone)
    const wrapper = await mount()

    expect(openLink(wrapper).exists()).toBe(false)
  })

  describe('language (05 §9)', () => {
    it("loads the browser's first offered language while the step is pending", async () => {
      vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['nl-NL', 'de-AT'])
      setupState.state = copy(newState)
      const wrapper = await mount()

      expect(loadLocale).toHaveBeenLastCalledWith('de')
      expect(wrapper.findAll('option').length).toBe(3)
    })

    it('posts the language when the switcher changes it while the step is pending', async () => {
      setupState.state = copy(newState)
      const wrapper = await mount()

      await (wrapper.vm as any).chooseLanguage('fr')

      expect(client.post).toHaveBeenCalledWith('language', { code: 'fr' })
      expect(loadLocale).toHaveBeenLastCalledWith('fr')
    })

    it("follows the owner's choice once the step is done, and posts nothing", async () => {
      setupState.state = copy(networkPhone)
      const wrapper = await mount()

      await (wrapper.vm as any).chooseLanguage('fr')

      expect(client.post).not.toHaveBeenCalled()
      expect(loadLocale).toHaveBeenLastCalledWith('en')
    })
  })
})

describe('the /setup page while the printer is preparing (KAN-1504)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    resetSetupState()
    setLocal({ droveSetup: false, changingWifi: false, joinRev: null })
    setupState.local.clientId = PHONE
  })

  afterEach(() => {
    vi.useRealTimers()
    resetSetupState()
  })

  const mountNow = async () => {
    const wrapper = mountPage(Setup, { stubs: { SetupStage: true, SetupWifiSteps: true, SetupStop: true, SetupMoving: true }, mocks: { $t: (key: string) => key } })
    await vi.advanceTimersByTimeAsync(0)
    return wrapper
  }

  it('says Preparing, with no stay-on-Wi-Fi hint, and offers a way out 10 s after the first pending', async () => {
    const wrapper = await mountNow()
    // The page has already waited a while on a silent printer; only then does it say pending.
    await vi.advanceTimersByTimeAsync(20000)
    setupState.undecidedSince = Date.now()
    setupState.pendingSince = Date.now()
    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.text()).toContain('app.muon.stage.connecting.preparing')
    expect(wrapper.text()).not.toContain('stay_on_wifi')
    expect(wrapper.find('[data-tid="setup-preparing-exit"]').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(10000)
    expect(wrapper.find('[data-tid="setup-preparing-exit"]').exists()).toBe(true)
    wrapper.destroy()
  })

  it('keeps the stay-on-Wi-Fi hint, and offers no preparing exit, when the printer is silent or unknown', async () => {
    const wrapper = await mountNow()
    await vi.advanceTimersByTimeAsync(11000)
    expect(wrapper.text()).toContain('app.muon.stage.connecting.title')
    expect(wrapper.text()).toContain('app.muon.stage.connecting.stay_on_wifi')
    expect(wrapper.find('[data-tid="setup-preparing-exit"]').exists()).toBe(false)
    wrapper.destroy()
  })
})
