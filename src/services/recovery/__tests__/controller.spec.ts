import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import {
  RecoveryController,
  RECOVERY_NOTIFICATION_ID,
  RECOVERY_NOTIFICATION_TID,
  type RecoveryState
} from '../controller'
import {
  ATTEMPT_TIMEOUT_MS,
  BACK_AUTO_HIDE_MS,
  COUNTER_RESET_READY_MS,
  CYCLE_WINDOW_MS,
  GRACE_PERIOD_MS,
  MAX_ATTEMPTS,
  RETRY_BACKOFF_MS,
  type RecoveryAction
} from '../model'
import { resetEmergencyStop } from '../estop'

function makeState (): RecoveryState {
  return Vue.observable<RecoveryState>({
    phase: 'idle',
    incident: null,
    attempt: 0,
    maxAttempts: MAX_ATTEMPTS,
    manual: false,
    canControl: false,
    autoRestartEnabled: true,
    delegatedToPeer: false,
    incidentCount: 0,
    printerKey: ''
  })
}

function makeStore (over: {
  klippyState?: string;
  klippyConnected?: boolean;
  stateMessage?: string;
  socketConnected?: boolean;
  apiConnected?: boolean;
  authenticated?: boolean;
  autoRecoverOnFault?: boolean;
  apiUrl?: string;
  faults?: string[];
  versionBusy?: boolean;
} = {}) {
  const data = {
    klippyState: over.klippyState ?? 'ready',
    klippyConnected: over.klippyConnected ?? true,
    stateMessage: over.stateMessage ?? 'Printer is ready',
    socketConnected: over.socketConnected ?? true,
    apiConnected: over.apiConnected ?? true,
    authenticated: over.authenticated ?? true,
    autoRecoverOnFault: over.autoRecoverOnFault ?? true,
    apiUrl: over.apiUrl ?? 'http://boxwood.local',
    faults: over.faults ?? [] as string[],
    versionBusy: over.versionBusy ?? false
  }
  const dispatched: Array<{ type: string; payload: unknown }> = []
  const store = {
    state: {
      version: {
        get busy () { return data.versionBusy }
      },
      config: {
        get apiUrl () { return data.apiUrl },
        uiSettings: {
          general: {
            get autoRecoverOnFault () { return data.autoRecoverOnFault }
          }
        }
      },
      printer: {
        printer: {
          get m1_machine () { return data.faults.length ? { faults: data.faults } : undefined }
        }
      }
    },
    getters: {
      get 'server/getInfo' () {
        return {
          klippy_state: data.klippyState,
          klippy_connected: data.klippyConnected,
          components: ['database']
        }
      },
      get 'printer/getKlippyStateMessage' () { return data.stateMessage },
      get 'socket/getConnectionState' () { return data.socketConnected },
      get 'socket/getApiConnected' () { return data.apiConnected },
      get 'socket/getConnectingState' () { return false },
      get 'auth/getAuthenticated' () { return data.authenticated },
      'config/getCurrentInstance': null
    },
    dispatch: vi.fn((type: string, payload: unknown) => {
      dispatched.push({ type, payload })
      return Promise.resolve()
    })
  }
  return { store: store as any, data, dispatched }
}

describe('RecoveryController', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    resetEmergencyStop()
  })

  afterEach(() => {
    vi.useRealTimers()
    localStorage.clear()
    resetEmergencyStop()
  })

  it('waits 5 s grace, sends 3 attempts per backoff, gives up with notification action, and sends 4th on manual confirm', async () => {
    const { store, data, dispatched } = makeStore({
      klippyState: 'shutdown',
      stateMessage: "MCU 'mcu' shutdown: Timer too close"
    })
    const actions: RecoveryAction[] = []
    const state = makeState()
    const ctrl = new RecoveryController(state, {
      random: () => 0,
      sendServerInfo: async () => ({ klippy_state: data.klippyState, klippy_connected: data.klippyConnected }),
      sendAction: async action => { actions.push(action); return 'ok' }
    })

    ctrl.attach(store)
    expect(state.phase).toBe('waiting')
    expect(actions).toEqual([])

    // Still in grace period before 5 s.
    await vi.advanceTimersByTimeAsync(GRACE_PERIOD_MS - 100)
    expect(actions).toEqual([])

    // Attempt 1 fires at 5 s.
    await vi.advanceTimersByTimeAsync(100)
    expect(actions).toEqual(['firmware_restart'])
    expect(state.phase).toBe('restarting')
    expect(state.attempt).toBe(1)

    // Attempt 1 times out at 60 s, then waits 15 s backoff for attempt 2.
    await vi.advanceTimersByTimeAsync(ATTEMPT_TIMEOUT_MS + RETRY_BACKOFF_MS[1] - 100)
    expect(actions).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(100)
    expect(actions).toEqual(['firmware_restart', 'firmware_restart'])
    expect(state.attempt).toBe(2)

    // Attempt 2 times out at 60 s, then waits 45 s backoff for attempt 3.
    await vi.advanceTimersByTimeAsync(ATTEMPT_TIMEOUT_MS + RETRY_BACKOFF_MS[2] - 100)
    expect(actions).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(100)
    expect(actions).toEqual(['firmware_restart', 'firmware_restart', 'firmware_restart'])
    expect(state.attempt).toBe(3)

    // Attempt 3 times out at 60 s -> failed + notification action.
    await vi.advanceTimersByTimeAsync(ATTEMPT_TIMEOUT_MS)
    expect(state.phase).toBe('failed')
    const lastPush = [...dispatched].reverse().find(d => d.type === 'notifications/pushNotification')
    expect(lastPush?.payload).toMatchObject({
      id: RECOVERY_NOTIFICATION_ID,
      action: { label: 'Restart Klipper and the boards', tid: RECOVERY_NOTIFICATION_TID }
    })

    // Manual button click + confirm sends 4th call.
    const confirm = vi.fn(async () => true)
    await ctrl.requestManualRestart(confirm)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(actions).toHaveLength(4)
    expect(state.phase).toBe('restarting')
    expect(state.manual).toBe(true)

    // Printer comes back -> 'back', notification cleared, auto-hides after 4 s.
    data.klippyState = 'ready'
    data.stateMessage = 'Printer is ready'
    ctrl.evaluate()
    expect(state.phase).toBe('back')
    expect(dispatched.some(d => d.type === 'notifications/clearNotification' && d.payload === RECOVERY_NOTIFICATION_ID)).toBe(true)

    await vi.advanceTimersByTimeAsync(BACK_AUTO_HIDE_MS)
    expect(state.phase).toBe('idle')

    ctrl.detach()
  })

  it('aborts without sending if server.info reads ready right before attempt 1', async () => {
    const { store, data } = makeStore({
      klippyState: 'shutdown',
      stateMessage: "MCU 'mcu' shutdown: Timer too close"
    })
    const actions: RecoveryAction[] = []
    const state = makeState()
    const ctrl = new RecoveryController(state, {
      random: () => 0,
      sendServerInfo: async () => ({ klippy_state: 'ready', klippy_connected: true }),
      sendAction: async action => { actions.push(action); return 'ok' }
    })

    ctrl.attach(store)
    await vi.advanceTimersByTimeAsync(GRACE_PERIOD_MS)
    expect(actions).toEqual([])
    expect(state.phase).toBe('back')
    expect(data.klippyState).toBe('shutdown')
    ctrl.detach()
  })

  it('holds immediately and sends nothing when setting is off', async () => {
    const { store } = makeStore({
      klippyState: 'shutdown',
      stateMessage: "MCU 'mcu' shutdown: Timer too close",
      autoRecoverOnFault: false
    })
    const actions: RecoveryAction[] = []
    const state = makeState()
    const ctrl = new RecoveryController(state, {
      random: () => 0,
      sendAction: async action => { actions.push(action); return 'ok' }
    })

    ctrl.attach(store)
    expect(state.phase).toBe('held')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(actions).toEqual([])
    ctrl.detach()
  })

  it('respects per-printer multi-tab lock so a second tab only shows progress', async () => {
    const { store, data } = makeStore({
      klippyState: 'shutdown',
      stateMessage: "MCU 'mcu' shutdown: Timer too close"
    })
    const actionsA: RecoveryAction[] = []
    const actionsB: RecoveryAction[] = []
    const stateA = makeState()
    const stateB = makeState()
    const ctrlA = new RecoveryController(stateA, {
      random: () => 0,
      sendServerInfo: async () => ({ klippy_state: data.klippyState, klippy_connected: data.klippyConnected }),
      sendAction: async action => { actionsA.push(action); return 'ok' }
    })
    const ctrlB = new RecoveryController(stateB, {
      random: () => 0.5,
      sendServerInfo: async () => ({ klippy_state: data.klippyState, klippy_connected: data.klippyConnected }),
      sendAction: async action => { actionsB.push(action); return 'ok' }
    })

    ctrlA.attach(store)
    ctrlB.attach(store)
    await vi.advanceTimersByTimeAsync(GRACE_PERIOD_MS + 2_000)
    expect(actionsA).toEqual(['firmware_restart'])
    expect(actionsB).toEqual([])
    expect(stateB.delegatedToPeer).toBe(true)
    expect(stateB.phase).toBe('restarting')
    expect(stateB.attempt).toBe(1)

    ctrlA.detach()
    ctrlB.detach()
  })

  it('resets the per-printer incident counter after 2 minutes of ready', async () => {
    const { store, data } = makeStore({
      klippyState: 'shutdown',
      stateMessage: 'Shutdown due to M112 command'
    })
    const state = makeState()
    const ctrl = new RecoveryController(state, { random: () => 0 })

    ctrl.attach(store)
    expect(state.incidentCount).toBe(1)

    data.klippyState = 'ready'
    data.stateMessage = 'Printer is ready'
    ctrl.evaluate()
    await vi.advanceTimersByTimeAsync(COUNTER_RESET_READY_MS - 1_000)
    expect(state.incidentCount).toBe(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(state.incidentCount).toBe(0)

    ctrl.detach()
  })
  function makeCtrl (store: any, data: any, actions: RecoveryAction[], serverInfoCalls?: { n: number }) {
    const state = makeState()
    const ctrl = new RecoveryController(state, {
      random: () => 0,
      sendServerInfo: async () => {
        if (serverInfoCalls) serverInfoCalls.n++
        return { klippy_state: data.klippyState, klippy_connected: data.klippyConnected }
      },
      sendAction: async action => { actions.push(action); return 'ok' }
    })
    ctrl.attach(store)
    return { state, ctrl }
  }

  it('holds a "Shutdown due to webhooks request" e-stop seen in another tab and sends nothing', async () => {
    const { store } = makeStore({ klippyState: 'shutdown', stateMessage: 'Shutdown due to webhooks request' })
    const actions: RecoveryAction[] = []
    const { state, ctrl } = makeCtrl(store, { klippyState: 'shutdown', klippyConnected: true }, actions)
    expect(state.phase).toBe('held')
    expect(state.incident?.holdReason).toBe('estop')
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(actions).toEqual([])
    ctrl.detach()
  })

  it('keeps an e-stop hold across a reconnect and past the 60 s window, then recovers a later unrelated fault', async () => {
    const { store, data } = makeStore({ klippyState: 'shutdown', stateMessage: 'Shutdown due to webhooks request' })
    const actions: RecoveryAction[] = []
    const { state, ctrl } = makeCtrl(store, data, actions)
    expect(state.phase).toBe('held')

    // Socket drops and comes back; the shutdown message is now unknown (state message cleared) and the e-stop window is long gone.
    data.socketConnected = false
    ctrl.evaluate()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    data.socketConnected = true
    data.stateMessage = "MCU 'mcu' shutdown: Timer too close"
    ctrl.evaluate()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(actions).toEqual([])
    expect(state.phase).toBe('held')
    expect(state.incident?.holdReason).toBe('estop')

    // The user restarts by hand, Klipper is ready, and a later unrelated fault recovers on its own again.
    data.klippyState = 'ready'
    data.stateMessage = 'Printer is ready'
    ctrl.evaluate()
    expect(state.phase).toBe('back')
    await vi.advanceTimersByTimeAsync(BACK_AUTO_HIDE_MS)
    data.klippyState = 'shutdown'
    data.stateMessage = "MCU 'mcu' shutdown: Timer too close"
    ctrl.evaluate()
    expect(state.phase).toBe('waiting')
    await vi.advanceTimersByTimeAsync(GRACE_PERIOD_MS)
    expect(actions).toEqual(['firmware_restart'])
    ctrl.detach()
  })

  it('sends nothing during a thermal hold even after a new incident', async () => {
    const { store, data } = makeStore({ klippyState: 'shutdown', stateMessage: 'Heater extruder not heating at expected rate' })
    const actions: RecoveryAction[] = []
    const { state, ctrl } = makeCtrl(store, data, actions)
    expect(state.phase).toBe('held')
    data.stateMessage = 'Lost communication with MCU'
    data.klippyState = 'error'
    ctrl.evaluate()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(actions).toEqual([])
    expect(state.incident?.holdReason).toBe('thermal')
    ctrl.detach()
  })

  it('allows at most 2 automatic cycles in 30 minutes; the third incident goes straight to failed with no RPC', async () => {
    const { store, data } = makeStore({ klippyState: 'shutdown', stateMessage: "MCU 'mcu' shutdown: Timer too close" })
    const actions: RecoveryAction[] = []
    const { state, ctrl } = makeCtrl(store, data, actions)

    for (let i = 1; i <= 2; i++) {
      await vi.advanceTimersByTimeAsync(GRACE_PERIOD_MS)
      expect(actions).toHaveLength(i)
      data.klippyState = 'ready'
      data.stateMessage = 'Printer is ready'
      ctrl.evaluate()
      expect(state.phase).toBe('back')
      await vi.advanceTimersByTimeAsync(BACK_AUTO_HIDE_MS)
      data.klippyState = 'shutdown'
      data.stateMessage = "MCU 'mcu' shutdown: Timer too close"
      ctrl.evaluate()
      if (i === 1) expect(state.phase).toBe('waiting')
    }
    // Third incident within the window.
    expect(state.phase).toBe('failed')
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(actions).toHaveLength(2)
    expect(CYCLE_WINDOW_MS).toBe(30 * 60_000)

    // Once the window has passed, recovery works again.
    data.klippyState = 'ready'
    ctrl.evaluate()
    await vi.advanceTimersByTimeAsync(CYCLE_WINDOW_MS)
    data.klippyState = 'shutdown'
    ctrl.evaluate()
    expect(state.phase).toBe('waiting')
    ctrl.detach()
  })

  it('raises no incident and sends nothing for a fault during a Moonraker update_manager update', async () => {
    const { store, data, dispatched } = makeStore({
      klippyState: 'shutdown',
      stateMessage: "MCU 'mcu' shutdown: Timer too close",
      versionBusy: true
    })
    const actions: RecoveryAction[] = []
    const calls = { n: 0 }
    const { state, ctrl } = makeCtrl(store, data, actions, calls)
    expect(state.phase).toBe('idle')
    expect(state.incident).toBeNull()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(actions).toEqual([])
    expect(calls.n).toBe(0)
    expect(dispatched.filter(d => d.type === 'notifications/pushNotification')).toEqual([])
    ctrl.detach()
  })

  it('a viewer without control sees status and sends no RPC even when the fault persists', async () => {
    const { store, data } = makeStore({
      klippyState: 'shutdown',
      stateMessage: "MCU 'mcu' shutdown: Timer too close",
      authenticated: false
    })
    const actions: RecoveryAction[] = []
    const calls = { n: 0 }
    const { state, ctrl } = makeCtrl(store, data, actions, calls)
    expect(state.canControl).toBe(false)
    expect(state.phase).toBe('held')
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    ctrl.evaluate()
    expect(actions).toEqual([])
    expect(calls.n).toBe(0)
    expect(state.phase).toBe('held')
    expect(await ctrl.requestManualRestart(vi.fn(async () => true))).toBe(false)
    expect(actions).toEqual([])
    ctrl.detach()
  })

  it('a second tab mirroring a silent owner moves to failed and does not start its own attempt', async () => {
    const { store, data } = makeStore({ klippyState: 'shutdown', stateMessage: "MCU 'mcu' shutdown: Timer too close" })
    const now = Date.now()
    const actions: RecoveryAction[] = []
    const stateB = makeState()
    const ctrlB = new RecoveryController(stateB, {
      random: () => 0,
      sendServerInfo: async () => ({ klippy_state: data.klippyState, klippy_connected: data.klippyConnected }),
      sendAction: async action => { actions.push(action); return 'ok' }
    })
    ctrlB.attach(store, { evaluateImmediately: false })
    ctrlB.evaluate() // learns the printer key
    ctrlB.suspend()
    const key = stateB.printerKey
    localStorage.setItem(`muon3d.recovery.lock.${key}`, JSON.stringify({
      tabId: 'owner-tab',
      printerKey: key,
      phase: 'restarting',
      attempt: 1,
      maxAttempts: 3,
      incidentKind: 'klippy_error_mcu',
      updatedAt: now,
      expiresAt: now + 5 * 60_000
    }))
    ctrlB.evaluate()
    expect(stateB.delegatedToPeer).toBe(true)
    expect(stateB.phase).toBe('restarting')

    await vi.advanceTimersByTimeAsync(ATTEMPT_TIMEOUT_MS + 6_000)
    expect(stateB.phase).toBe('failed')
    expect(stateB.delegatedToPeer).toBe(false)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(actions).toEqual([])
    expect(stateB.phase).toBe('failed')
    ctrlB.detach()
  })

  it('a second tab ends in failed when the owner tab gives up', async () => {
    const { store, data } = makeStore({ klippyState: 'shutdown', stateMessage: "MCU 'mcu' shutdown: Timer too close" })
    const actionsB: RecoveryAction[] = []
    const stateA = makeState()
    const stateB = makeState()
    const info = async () => ({ klippy_state: data.klippyState, klippy_connected: data.klippyConnected })
    const ctrlA = new RecoveryController(stateA, { random: () => 0, sendServerInfo: info, sendAction: async () => undefined })
    const ctrlB = new RecoveryController(stateB, { random: () => 0.5, sendServerInfo: info, sendAction: async action => { actionsB.push(action); return 'ok' } })
    ctrlA.attach(store)
    ctrlB.attach(store)
    await vi.advanceTimersByTimeAsync(GRACE_PERIOD_MS + 2_000)
    expect(stateB.delegatedToPeer).toBe(true)

    await vi.advanceTimersByTimeAsync(RETRY_BACKOFF_MS[1] + RETRY_BACKOFF_MS[2] + 10_000)
    expect(stateA.phase).toBe('failed')
    expect(stateB.phase).toBe('failed')
    expect(stateB.delegatedToPeer).toBe(false)
    expect(actionsB).toEqual([])
    ctrlA.detach()
    ctrlB.detach()
  })
  async function runTwoCycles (ctrl: RecoveryController, data: any, state: RecoveryState, actions: RecoveryAction[]) {
    for (let i = 1; i <= 2; i++) {
      await vi.advanceTimersByTimeAsync(GRACE_PERIOD_MS)
      expect(actions).toHaveLength(i)
      data.klippyState = 'ready'
      data.stateMessage = 'Printer is ready'
      ctrl.evaluate()
      expect(state.phase).toBe('back')
      await vi.advanceTimersByTimeAsync(BACK_AUTO_HIDE_MS)
      data.klippyState = 'shutdown'
      data.stateMessage = "MCU 'mcu' shutdown: Timer too close"
      ctrl.evaluate()
    }
  }

  it('counts cycles per printer across tabs: a third incident fails in either tab with no RPC', async () => {
    const { store, data } = makeStore({ klippyState: 'shutdown', stateMessage: "MCU 'mcu' shutdown: Timer too close" })
    const actions: RecoveryAction[] = []
    const a = makeCtrl(store, data, actions)
    const b = makeCtrl(store, data, actions)
    await runTwoCycles(a.ctrl, data, a.state, actions)
    b.ctrl.evaluate()
    expect(a.state.phase).toBe('failed')
    expect(b.state.phase).toBe('failed')
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(actions).toHaveLength(2)
    a.ctrl.detach()
    b.ctrl.detach()
  })

  it('a reloaded controller still sees the cycle count; malformed storage counts as empty', async () => {
    const { store, data } = makeStore({ klippyState: 'shutdown', stateMessage: "MCU 'mcu' shutdown: Timer too close" })
    const actions: RecoveryAction[] = []
    const a = makeCtrl(store, data, actions)
    await runTwoCycles(a.ctrl, data, a.state, actions)
    a.ctrl.detach()
    const reloaded = makeCtrl(store, data, actions)
    expect(reloaded.state.phase).toBe('failed')
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(actions).toHaveLength(2)
    reloaded.ctrl.detach()

    const key = Object.keys(localStorage).find(k => k.startsWith('muon3d.recovery.cycles.'))!
    localStorage.setItem(key, '{not json')
    const again = makeCtrl(store, data, actions)
    expect(again.state.phase).toBe('waiting')
    again.ctrl.detach()
  })

  it('an e-stop hold survives a reload until Klipper reports ready', async () => {
    const { store, data } = makeStore({ klippyState: 'shutdown', stateMessage: 'Shutdown due to webhooks request' })
    const actions: RecoveryAction[] = []
    const a = makeCtrl(store, data, actions)
    expect(a.state.phase).toBe('held')
    a.ctrl.detach()
    data.stateMessage = "MCU 'mcu' shutdown: Timer too close"
    const b = makeCtrl(store, data, actions)
    expect(b.state.phase).toBe('held')
    expect(b.state.incident?.holdReason).toBe('estop')
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(actions).toEqual([])
    data.klippyState = 'ready'
    b.ctrl.evaluate()
    expect(localStorage.length).toBe(0)
    b.ctrl.detach()
  })

  it('a live owner whose heartbeat is 61 s old keeps the lock against a new tab, which mirrors and sends nothing', async () => {
    const { store, data } = makeStore({ klippyState: 'shutdown', stateMessage: "MCU 'mcu' shutdown: Timer too close" })
    const actions: RecoveryAction[] = []
    const probe = makeCtrl(store, data, [])
    const key = probe.state.printerKey
    probe.ctrl.detach()
    localStorage.clear()
    const now = Date.now()
    localStorage.setItem(`muon3d.recovery.lock.${key}`, JSON.stringify({
      tabId: 'owner-tab',
      printerKey: key,
      phase: 'restarting',
      attempt: 1,
      maxAttempts: 3,
      incidentKind: 'klippy_error_mcu',
      updatedAt: now - 61_000,
      expiresAt: now + 29_000
    }))
    const fresh = makeCtrl(store, data, actions)
    expect(fresh.state.delegatedToPeer).toBe(true)
    expect(fresh.state.phase).toBe('restarting')
    await vi.advanceTimersByTimeAsync(GRACE_PERIOD_MS + 2_000)
    expect(actions).toEqual([])
    fresh.ctrl.detach()
  })
})
