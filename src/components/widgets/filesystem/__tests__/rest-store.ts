/** A store as the at-rest facts read it: a printer that is ready, idle and cold unless told otherwise. */
export function restStore () {
  const is = {
    ready: true,
    klippy: 'ready',
    connected: true,
    state: 'standby',
    job: 'standby',
    idle: 'Ready',
    heater: { temperature: 24, target: 0 },
    stale: false,
    reporting: true,
    open: true,
    stalled: false
  }
  return {
    is,
    state: {
      config: { apiUrl: 'http://hazel.local' },
      get socket () { return { acceptingNotifications: is.reporting, stalled: is.stalled } },
      get server () { return { info: { klippy_state: is.klippy, klippy_connected: is.connected } } },
      get printer () { return { printer: { print_stats: { state: is.job }, idle_timeout: { state: is.idle }, readingsStale: is.stale } } }
    },
    getters: {
      get 'socket/getConnectionState' () { return is.open },
      get 'printer/getKlippyReady' () { return is.ready },
      get 'printer/getPrinterState' () { return is.state },
      get 'printer/getHeaters' () { return [{ name: 'extruder', ...is.heater }] }
    }
  }
}

export type RestIs = ReturnType<typeof restStore>['is']

/** A connection over which what is sent may not arrive now. */
export const UNHEARD: Array<[string, Partial<RestIs>]> = [
  ['silent', { stalled: true }],
  ['not connected', { open: false }]
]

/** What Klipper can turn into while a file is saved, having been ready at the press. */
export const HALTED: Array<[string, Partial<RestIs>]> = [
  ['shutdown', { ready: false, klippy: 'shutdown' }],
  ['error', { ready: false, klippy: 'error' }],
  ['disconnected', { ready: false, klippy: 'disconnected', connected: false }]
]

/** What stops a restart from going out without the System page's question. */
export const NOT_AT_REST: Array<[string, Partial<RestIs>]> = [
  ['printing', { state: 'printing', job: 'printing', idle: 'Printing' }],
  ['paused', { state: 'paused', job: 'paused' }],
  ['busy', { state: 'busy', idle: 'Printing' }],
  ['heating', { heater: { temperature: 24, target: 200 } }],
  ['hot', { heater: { temperature: 80, target: 0 } }],
  ['not known: Klipper is starting', { ready: false, klippy: 'startup' }],
  ['not known: Klipper is disconnected', { ready: false, klippy: 'disconnected' }],
  ['not known: readings from before the connection dropped', { stale: true }],
  ['not known: no print state', { job: '' }],
  ['not known: the printer doesn\'t report yet', { reporting: false }]
]
