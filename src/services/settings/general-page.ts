import type { PrintEtaCalculation, PrintProgressCalculation } from '@/store/config/types'
import { accentFor } from './general'

export type ProgressChoice = 'file' | 'layers' | 'slicer'
export type EtaChoice = 'slicer' | 'file' | 'average'

const same = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every(v => b.includes(v))

/** The one choice a stored list makes, or null when it is a mix from before (kept until someone picks). */
export function progressChoiceOf (stored: readonly PrintProgressCalculation[] | null | undefined): ProgressChoice | null {
  const list = stored ?? []
  for (const choice of ['file', 'layers', 'slicer'] as const) {
    if (same(list, [choice])) return choice
  }
  return null
}

export function progressStoredFor (choice: ProgressChoice): PrintProgressCalculation[] {
  return [choice]
}

export function etaChoiceOf (stored: readonly PrintEtaCalculation[] | null | undefined): EtaChoice | null {
  const list = stored ?? []
  if (same(list, ['slicer'])) return 'slicer'
  if (same(list, ['file'])) return 'file'
  if (same(list, ['file', 'slicer'])) return 'average'
  return null
}

/** Average is the existing "more than one: their average". */
export function etaStoredFor (choice: EtaChoice): PrintEtaCalculation[] {
  return choice === 'average' ? ['file', 'slicer'] : [choice]
}

/** "Muon M1 · serial M1-0042"; no serial when the printer reports none. */
export function modelLine (isMuon: boolean | null, serial?: string | null): string {
  const model = isMuon ? 'Muon M1' : 'Klipper printer'
  const s = typeof serial === 'string' ? serial.trim() : ''
  return s ? `${model} · serial ${s}` : model
}

export interface RestoreChange {
  label: string;
  value: string;
}

type Json = Record<string, unknown>

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

const LABELS: Record<string, string> = {
  'uiSettings.general.instanceName': 'Name',
  'uiSettings.theme.color': 'Accent colour',
  'uiSettings.theme.mode': 'Light or dark',
  'uiSettings.theme.isDark': 'Light or dark',
  'uiSettings.general.locale': 'Language',
  'uiSettings.general.dateFormat': 'Dates',
  'uiSettings.general.timeFormat': 'Times',
  'uiSettings.general.confirmOnSaveConfigAndRestart': 'Ask before saving the configuration',
  'uiSettings.general.confirmOnPowerDeviceChange': 'Ask before turning off a power switch',
  'uiSettings.general.showUploadAndPrint': 'Printing straight after upload',
  'uiSettings.general.printProgressCalculation': 'Progress is measured by',
  'uiSettings.general.printEtaCalculation': 'Time left comes from',
  'uiSettings.general.topNavPowerToggle': 'Power switch in the printer chip',
  'uiSettings.general.enableKeyboardShortcuts': 'Shortcuts',
  'uiSettings.general.showSaveConfigAndRestart': 'Save and restart in the top bar',
  'uiSettings.editor.saveAndRestart': 'Save and restart',
  'uiSettings.editor.textSize': 'Text size',
  'uiSettings.general.sectionsToIgnorePendingConfigurationChanges': 'Changes not to list',
  'uiSettings.general.enableDiagnostics': 'Charts page',
  'uiSettings.general.autoRecoverOnFault': 'Restart on its own after a fault',
  'uiSettings.dashboard.overviewMacros': 'Quick commands on Overview',
  'uiSettings.general.quickCommands': 'Quick commands on Overview and Control',
  'uiSettings.console.hideLines': 'Console filters',
  'uiSettings.console.filters': 'Console filters'
}

const SECTIONS: Record<string, string> = {
  'uiSettings.general': 'General',
  'uiSettings.theme': 'Look',
  'uiSettings.dashboard': 'Overview',
  'uiSettings.overview': 'Overview',
  'uiSettings.console': 'Console',
  'uiSettings.editor': 'Files and editor',
  'uiSettings.fileSystem': 'Files and editor',
  'uiSettings.gcodePreview': 'G-code preview and 3D',
  'uiSettings.toolhead': 'Moving and extruding',
  'uiSettings.spoolman': 'Materials',
  'uiSettings.tableHeaders': 'Tables',
  'uiSettings.personal': 'Look and Ask before',
  macros: 'Macros',
  layout: 'Page layout',
  console: 'Console history',
  charts: 'Charts',
  cameras: 'Cameras',
  webcams: 'Cameras'
}

function leaves (value: unknown, path: string, out: Map<string, unknown>) {
  if (isObject(value)) {
    for (const key of Object.keys(value)) leaves(value[key], path ? `${path}.${key}` : key, out)
  } else {
    out.set(path, value)
  }
}

/** A personal value reads as its own setting: personal.<who>.theme.color is the accent colour. */
const labelPath = (path: string) => path.replace(/^uiSettings\.personal\.[^.]+\./, 'uiSettings.')

function show (path: string, value: unknown): string {
  if (value === undefined || value === null || value === '') return 'None'
  if (labelPath(path) === 'uiSettings.theme.color' && typeof value === 'string') return accentFor(value)?.name ?? value
  if (labelPath(path) === 'uiSettings.theme.isDark') return value ? 'Dark' : 'Light'
  if (labelPath(path) === 'uiSettings.theme.mode' && typeof value === 'string') return value[0].toUpperCase() + value.slice(1)
  if (typeof value === 'boolean') return value ? 'On' : 'Off'
  if (Array.isArray(value)) return String(value.length)
  return String(value)
}

function arrayChange (before: unknown, after: unknown[]): string {
  if (!Array.isArray(before)) return `${after.length} added`
  const was = before.map(v => JSON.stringify(v))
  const now = after.map(v => JSON.stringify(v))
  const added = now.filter(v => !was.includes(v)).length
  if (after.length > before.length && was.every(v => now.includes(v))) return `${added} added`
  if (after.length === before.length) return 'Changed'
  return `${before.length} → ${after.length}`
}

/**
 * What restoring `copy` over `current` changes: one row a known setting
 * (old → new), and one row for each other part of Control ("3 changed").
 * Only the parts the copy holds are compared; restoring writes those whole.
 */
export function restoreChanges (current: Json | null | undefined, copy: Json): RestoreChange[] {
  const before = new Map<string, unknown>()
  const after = new Map<string, unknown>()
  for (const key of Object.keys(copy)) {
    leaves((current ?? {})[key], key, before)
    leaves(copy[key], key, after)
  }

  const changed = [...new Set([...before.keys(), ...after.keys()])]
    // A copy from an older Control may hold the emergency stop question, which is gone: it changes nothing.
    .filter(path => !path.endsWith('.general.confirmOnEstop'))
    .filter(path => after.has(path) && JSON.stringify(before.get(path)) !== JSON.stringify(after.get(path)))

  const rows: RestoreChange[] = []
  const grouped = new Map<string, number>()
  for (const path of changed) {
    const label = LABELS[labelPath(path)] ?? LABELS[labelPath(path).split('.').slice(0, 3).join('.')]
    if (label) {
      if (rows.some(r => r.label === label)) continue
      const was = before.get(path)
      const now = after.get(path)
      const value = Array.isArray(now) ? arrayChange(was, now) : `${show(path, was)} → ${show(path, now)}`
      rows.push({ label, value })
    } else {
      const parts = path.split('.')
      const section = SECTIONS[parts.slice(0, 2).join('.')] ?? SECTIONS[parts[0]] ?? parts[0]
      grouped.set(section, (grouped.get(section) ?? 0) + 1)
    }
  }
  for (const [label, count] of grouped) {
    if (!rows.some(r => r.label === label)) rows.push({ label, value: `${count} changed` })
  }
  return rows
}

/** "boxwood-control-2026-10-30.json". */
export function copyFileName (slug: string, date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  return `${slug || 'control'}-control-${day}.json`
}
