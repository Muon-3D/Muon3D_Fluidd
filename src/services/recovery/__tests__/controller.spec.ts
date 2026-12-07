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
    faults: over.faults ?? [] as string[]
  }
  const dispatched: Array<{ type: string; payload: unknown }> = []
  const store = {
    state: {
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
})
