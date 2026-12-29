import { plateState } from './plate/reading'
import { HOT_C as HEATER_HOT_WARN_C } from './heat-limit'

/** Display only. Firmware, extrusion, update and shutdown limits are separate. */
export interface HeaterSample {
  temperature?: number | null;
  target?: number | null;
  stale?: boolean;
}

export interface HeaterTile {
  temperature: number | null;
  target: number | null;
  status: 'unknown' | 'off' | 'heating' | 'cooling' | 'at temperature' | 'hot' | 'noPlate';
  progress: number;
  /** A retained value is never the current temperature. */
  old?: number;
}

export { HEATER_HOT_WARN_C }
export const HEATER_DEADBAND_C = 2
/** During a print allow for the fan or a layer change (KAN-2499). */
export const HEATER_PRINTING_DEADBAND_C = 8

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/** Compare unrounded readings. A zero target says nothing about residual heat. */
export function heaterTile (temperature: HeaterSample['temperature'], target: HeaterSample['target'], ambient = 22, printing = false, wasHot = false, stale = false): HeaterTile {
  if (stale || !finite(temperature) || !finite(target) || target < 0) {
    return { temperature: null, target: !stale && finite(target) && target >= 0 ? target : null, status: 'unknown', progress: 0, old: stale && finite(temperature) ? temperature : undefined }
  }
  if (target === 0) {
    const hot = temperature >= HEATER_HOT_WARN_C || (wasHot && temperature > HEATER_HOT_WARN_C - HEATER_DEADBAND_C)
    return { temperature, target, status: hot ? 'cooling' : 'off', progress: 0 }
  }
  const progress = Math.min(1, Math.max(0, (temperature - ambient) / Math.max(1, target - ambient)))
  if (Math.abs(temperature - target) <= (printing ? HEATER_PRINTING_DEADBAND_C : HEATER_DEADBAND_C)) return { temperature, target, status: 'at temperature', progress: 1 }
  return { temperature, target, status: temperature < target ? 'heating' : 'cooling', progress }
}

/** One latch per heater on a printer. Missing samples cannot clear a warning. */
export class HeaterHistory {
  private hot = new Set<string>()

  read (key: string, sample: HeaterSample | null | undefined, printing = false, stale = false): HeaterTile {
    const r = heaterTile(sample?.temperature, sample?.target, undefined, printing, this.hot.has(key), stale || sample?.stale)
    if (r.status !== 'unknown') {
      if (r.target === 0 && r.status === 'cooling') {
        this.hot.add(key)
        // A passive chamber can still be warming from the bed.
        if (/chamber/i.test(key)) return { ...r, status: 'hot' }
      } else this.hot.delete(key)
    }
    return r
  }
}

// Replacing the printer on a switch/reset also discards its history.
const histories = new WeakMap<object, HeaterHistory>()

export function heaterHistory (printer: object): HeaterHistory {
  let history = histories.get(printer)
  if (!history) {
    history = new HeaterHistory()
    histories.set(printer, history)
  }
  return history
}

interface HeaterStore {
  state: { printer: { printer: Record<string, any> }, socket?: { stalled?: boolean, open?: boolean } };
  getters: Record<string, unknown>;
}

export const isHeaterKey = (key: string) => /^(extruder\d*|heater_bed|heater_generic .+)$/.test(key)

export const noPlate = (): HeaterTile => ({ temperature: null, target: null, status: 'noPlate', progress: 0 })

export function liveHeater (store: HeaterStore, key: string, sample?: HeaterSample | null): HeaterTile {
  const printer = store.state.printer?.printer
  if (!printer) return heaterTile(null, null)
  const socket = store.state.socket
  const stale = printer.readingsStale || !!printer.pendingHeaterFields?.[key] || socket?.stalled || socket?.open === false ||
    store.getters['socket/getApiConnected'] === false ||
    store.getters['socket/getConnectionState'] === false || store.getters['printer/getKlippyConnected'] === false ||
    store.getters['printer/getKlippyReady'] === false
  const reading = sample === undefined ? printer[key] : sample
  if (key === 'heater_bed' && !stale && !reading?.stale) {
    const m1 = !!printer.m1_machine || store.getters['server/isMuonPrinter'] === true
    if (plateState(printer, m1, reading?.temperature) === 'off') return noPlate()
  }
  const missing = key === 'extruder' && printer['mcu toolhead']?.non_critical_disconnected
  return heaterHistory(printer).read(key, missing ? null : reading, printer.print_stats?.state === 'printing', stale)
}

const labels = {
  noPlate: 'No plate', hot: 'Hot', chamber: 'Chamber', unknown: 'Unknown', off: 'Off', heating: 'Heating', cooling: 'Cooling', holding: 'At temperature', old: 'Old', nozzle: 'Nozzle', bed: 'Bed'
}

export type Translator = { $i18n?: { t: (key: string) => unknown } }

export function heaterWord (vm: Translator, word: keyof typeof labels): string {
  return String(vm.$i18n?.t(`app.heater_state.${word}`) ?? labels[word])
}

/** The same text for visible values, legend buttons and accessible descriptions. */
export function heaterText (vm: Translator, r: HeaterTile, decimals = 1) {
  const label = heaterWord(vm, r.status === 'at temperature' ? 'holding' : r.status)
  if (r.status === 'noPlate') return { label, value: '—', state: label, old: '', text: label, withTarget: label }
  const value = r.temperature === null ? '—' : `${r.temperature.toFixed(decimals)}°`
  const old = r.old === undefined ? '' : `${heaterWord(vm, 'old')} ${r.old.toFixed(decimals)}°`
  const state = old ? `${label} · ${old}` : label
  const target = r.target && r.status !== 'unknown' ? ` / ${Math.round(r.target)}°` : ''
  return { value, label, old, state, text: `${value} ${state}`, withTarget: `${value}${target} ${state}` }
}
