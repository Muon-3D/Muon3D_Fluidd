import type { Page } from '@playwright/test'
import { usePrinter, PRESETS, overlay, type PrinterHandle } from '../control/printer'
import { makePart, type Part } from './part'

export const FILE = 'fluted_shade_PLA.gcode'
export const COLOUR = '#0F9A8E'
export type State = 'idle' | 'heating' | 'printing'

const warm = (nozzle: number, target: number, bed: number, bedTarget: number) => ({
  extruder: { temperature: nozzle, target },
  heater_bed: { temperature: bed, target: bedTarget }
})

/** The printer's own state machine: everything fitted, filament loaded only while it prints. */
const machine = (filament: 'present' | 'absent', activity: string) => ({
  m1_machine: {
    activity,
    conditions: { column: 'locked', bed_power: 'ready', bed_power_reason: '', plate: 'present', toolhead: 'connected', hotend: 'ok', filament, fan_fault: false, plate_cleared: true },
    missing: {},
    ready: {},
    faults: [],
    pause_reason: null,
    plate_cleared: true,
    saved_fan: 0
  }
})

/** What the printer reports in each state. */
export function statusOf (state: State, part: Part, share = 0.4) {
  if (state === 'idle') return overlay(PRESETS.idleHomed({ position: [100, 90, 62] }), { ...warm(24, 0, 23, 0), ...machine('absent', 'idle') })
  if (state === 'heating') return overlay(PRESETS.idleHomed({ position: [100, 90, 30] }), { ...warm(148, 220, 41, 60), ...machine('absent', 'idle') })
  const p = part.at(share)
  return overlay(PRESETS.idleHomed({ position: [p.x, p.y, p.z] }), {
    ...warm(219.7, 220, 59.9, 60),
    ...machine('present', 'printing'),
    print_stats: { state: 'printing', filename: FILE, message: '', info: { total_layer: part.layers, current_layer: p.layer } },
    idle_timeout: { state: 'Printing' },
    virtual_sdcard: { is_active: true, progress: share, file_path: `/home/muon/printer_data/gcodes/${FILE}`, file_position: p.filePosition, file_size: part.size },
    display_status: { progress: share },
    motion_report: { live_position: [p.x, p.y, p.z, 0], live_velocity: 0, live_extruder_velocity: 0 }
  })
}

export async function useScene (page: Page, state: State, share = 0.4): Promise<{ printer: PrinterHandle, part: Part }> {
  const part = makePart()
  await page.route('**/server/files/gcodes/**', route => route.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: part.gcode }))
  const printer = await usePrinter(page, statusOf(state, part, share), { ticks: false })
  printer.state.answers['server.files.metadata'] = { filename: FILE, size: part.size, modified: 1766600000, layer_height: 0.3, object_height: 96, filament_colors: [COLOUR], filament_type: 'PLA', estimated_time: 9000 }
  return { printer, part }
}
