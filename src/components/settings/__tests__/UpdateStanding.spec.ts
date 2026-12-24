import { createLocalVue, shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import VueRouter from 'vue-router'
import { SocketActions } from '@/api/socketActions'
import SoftwareSettings from '../SoftwareSettings.vue'
import Settings from '@/views/Settings.vue'
import * as watch from '@/services/updates/watch'
import type { AuxUpdateStatus } from '@/services/updates/model'
import { RESTART_ELSEWHERE } from '@/services/updates/start'
import { mayRestartUpdate } from '@/services/permissions/presets'
import { NOTHING_NEW, NOT_INSTALLED, WITH_SLOT_RECORDS, turnedDown } from '@/services/updates/__tests__/fixtures/not-installed'

const { updateWatch } = watch

const store = (info: Record<string, unknown> = {}) => ({
  dispatch: vi.fn(),
  getters: { 'version/hasUpdate': () => false, 'config/getDisplayName': 'M1', 'server/isMuonPrinter': true, 'server/componentSupport': () => false, 'webcams/getWebcams': [], 'config/getTempPresets': [], 'macros/getMacros': [], 'printer/getHeaters': [] },
  state: { version: { busy: false, version_info: info }, config: { uiSettings: { general: {} } } }
})

function page (status: AuxUpdateStatus | null, post = vi.fn(), mayRestart = true) {
  updateWatch.status = status
  const localVue = createLocalVue()
  localVue.use(VueRouter)
  return shallowMount(SoftwareSettings, {
    localVue,
    router: new VueRouter({ mode: 'abstract' }),
    stubs: { 'toggle-switch': true, 'router-link': true },
    mocks: { $confirm: vi.fn().mockResolvedValue(true), $store: store(), $httpClient: { get: vi.fn().mockResolvedValue({ status: 404 }), post } },
    computed: {
      printerName: () => 'M1',
      enableNotifications: () => true,
      others: () => [],
      commandTarget: () => 'a',
      commandControlAvailable: () => true,
      noControlReason: () => '',
      klippyConnected: () => true,
      printerState: () => 'standby',
      otaKey: () => 'MuonOS',
      mayRestartUpdate: () => mayRestart
    },
    methods: { mayDo: () => true }
  })
}

const text = (w: ReturnType<typeof page>, tid: string) => {
  const el = w.find(`[data-tid="${tid}"]`)
  return el.exists() ? el.text().replace(/\s+/g, ' ') : null
}

afterEach(() => {
  updateWatch.status = null
  updateWatch.remembered = null
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Settings, Updates says no more than the printer does', () => {
  it('says "Up to date" after a check that found nothing', () => {
    const w = page(NOTHING_NEW)
    expect(text(w, 'software-state')).toBe('Up to date')
    expect(text(w, 'software-hero-sub')).toContain('Up to date · checked')
    expect(text(w, 'software-check-problem')).toBeNull()
    w.destroy()
  })

  it('an offer the printer turned down: couldn\'t check, why, when, and Check again', () => {
    const w = page(turnedDown('unpromoted'))
    expect(w.text()).not.toMatch(/up to date/i)
    expect(text(w, 'software-state')).toBe("Couldn't check for updates")
    expect(text(w, 'software-check-problem')).toMatch(/^Couldn't check for updates\. This version isn't available for this printer right now\. Try again later\. Tried .* ago\. Check again/)
    expect(text(w, 'software-check-problem-code')).toBe('For support: unpromoted')
    w.destroy()
  })

  it('an install that failed: its reason without the code in it, and Try again', () => {
    const w = page(WITH_SLOT_RECORDS)
    expect(text(w, 'software-state')).toBe("The update didn't install")
    expect(text(w, 'software-install-problem')).toContain("The update didn't install. The printer stopped the update and didn't say why.")
    expect(w.text()).not.toContain('Fleet')
    expect(text(w, 'software-install')).toBe('Try again')
    w.destroy()
  })

  it('a printer that cannot install it by itself says so, without "Try again"', () => {
    const w = page(NOT_INSTALLED)
    expect(text(w, 'software-install-problem')).toContain("This printer can't install the update by itself. Contact support.")
    expect(text(w, 'software-install')).toBe('Install…')
    w.destroy()
  })

  it('a failed install that is no longer on offer can still be tried again, by checking', () => {
    const w = page({ ...WITH_SLOT_RECORDS, update_available: false, target_version: null })
    expect(text(w, 'software-install-problem-again')).toBe('Try again')
    expect(w.text()).not.toMatch(/up to date/i)
    w.destroy()
  })

  it('Check now waits for the new answer instead of repeating the old one', async () => {
    vi.useFakeTimers()
    vi.spyOn(SocketActions, 'machineUpdateRefresh').mockImplementation(() => undefined as any)
    const w = page(NOTHING_NEW)
    const later = { ...NOTHING_NEW.check, last_started: '2026-01-05T12:00:00Z' }
    const answers: AuxUpdateStatus[] = [NOTHING_NEW, { ...NOTHING_NEW, check: { ...later, state: 'running' } }, { ...turnedDown('unpromoted'), check: { ...turnedDown('unpromoted').check, last_started: later.last_started } }]
    vi.spyOn(watch, 'poll').mockImplementation(async () => { updateWatch.status = answers.shift() ?? updateWatch.status })
    const done = (w.vm as any).check()
    await vi.advanceTimersByTimeAsync(4100)
    expect((w.vm as any).checking).toBe(true)
    expect(w.text()).not.toMatch(/up to date/i)
    await vi.advanceTimersByTimeAsync(2000)
    await done
    expect((w.vm as any).chip.text).toBe("Couldn't check for updates")
    w.destroy()
  })

  it('a check that never ends is said, until a newer answer comes after all', async () => {
    vi.useFakeTimers()
    vi.spyOn(SocketActions, 'machineUpdateRefresh').mockImplementation(() => undefined as any)
    const w = page(NOTHING_NEW)
    vi.spyOn(watch, 'poll').mockResolvedValue(undefined)
    const done = (w.vm as any).check()
    await vi.advanceTimersByTimeAsync(101_000)
    await done
    expect((w.vm as any).chip.text).toBe("Couldn't check for updates")
    updateWatch.status = { ...NOTHING_NEW, check: { ...NOTHING_NEW.check, last_started: '2026-01-05T12:00:00Z' } }
    expect((w.vm as any).chip.text).toBe('Up to date')
    w.destroy()
  })

  it('offers the restart of a written update only when the printer does, on its own route', async () => {
    const ready = { ...WITH_SLOT_RECORDS, state: 'idle', error: null, last_error: null, install: { phase: 'idle' } } as AuxUpdateStatus
    expect(page(ready).find('[data-tid="software-restart"]').exists()).toBe(false)
    const post = vi.fn().mockResolvedValue({ status: 200, data: { result: { state: 'installing' } } })
    const w = page({ ...ready, restart_ready: true }, post)
    expect(text(w, 'software-state')).toBe('Ready. Restart to finish')
    expect(text(w, 'software-restart')).toBe('Restart now')
    await (w.vm as any).restartToUpdate()
    expect(post).toHaveBeenCalledWith('/server/aux/update/restart', {}, expect.anything())
    w.destroy()
  })
})

describe('who may restart into a written update', () => {
  const ready = { ...WITH_SLOT_RECORDS, state: 'idle', error: null, last_error: null, install: { phase: 'idle' }, restart_ready: true } as AuxUpdateStatus

  it('shows no button, and asks for nothing, for somebody the printer would refuse', async () => {
    const post = vi.fn()
    const w = page(ready, post, false)
    expect(w.find('[data-tid="software-restart"]').exists()).toBe(false)
    expect(w.find('[data-tid="software-install"]').exists()).toBe(false)
    expect(text(w, 'software-restart-elsewhere')).toBe(RESTART_ELSEWHERE)
    await (w.vm as any).restartToUpdate()
    expect(post).not.toHaveBeenCalled()
    w.destroy()
  })

  it('is the owner and shared people, never a guest, an unsigned client or a guess', () => {
    const no = (changeRefusal: string) => ({ canChange: false as const, changeRefusal })
    expect(mayRestartUpdate({}, true, null)).toBe(true)
    expect(mayRestartUpdate(no('owner_only'), true, true)).toBe(true)
    expect(mayRestartUpdate(no('owner_only'), true, false)).toBe(false)
    expect(mayRestartUpdate(no('owner_only'), true, null)).toBe(false)
    expect(mayRestartUpdate(no('owner_only'), false, true)).toBe(false)
    expect(mayRestartUpdate(no('paired_only'), true, true)).toBe(false)
    expect(mayRestartUpdate(null, true, true)).toBeNull()
  })
})

describe('the hint beside Updates in the Settings list', () => {
  const hint = (status: AuxUpdateStatus | null, info: Record<string, unknown> = {}) => {
    updateWatch.status = status
    return (Settings as any).options.methods.hintOf.call({ $store: store(info), updateCount: 0 }, { id: 'updates' })
  }

  it('is "up to date" only when that is known', () => {
    expect(hint(NOTHING_NEW)).toBe('up to date')
    expect(hint(turnedDown('unpromoted'))).toBe("couldn't check")
    expect(hint(NOT_INSTALLED)).toBe("update didn't install")
    expect(hint({ ...NOTHING_NEW, check: undefined })).toBe('')
    expect(hint(null, { MuonOS: { configured_type: 'ota' } })).toBe('')
    expect(hint(null, { klipper: { configured_type: 'git_repo' } })).toBe('up to date')
  })
})
