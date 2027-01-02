/**
 * Settings' sections, as its list shows them. A section holds some of
 * Fluidd's settings cards, found by their anchors (`#theme` is in General),
 * or links to a page of its own (Wi-Fi, System).
 */
import { PRODUCT_FULL } from '@/services/suite/product-name'
export type SettingsSectionId =
  'general' | 'connection' | 'network' | 'access' | 'security' | 'updates' | 'materials' | 'macros' |
  'timelapse' | 'spoolman' | 'console' | 'files' | 'toolhead' | 'gcodePreview' | 'developer' | 'system'

/** The Moonraker components a settings section can depend on. */
export const SECTION_COMPONENTS = ['authorization', 'update_manager', 'timelapse', 'spoolman', 'muon_access', 'muon_protection']

/** What decides whether a section shows. */
export interface SettingsContext {
  /** Moonraker components the printer has: authorization, update_manager, timelapse, spoolman, muon_access, muon_protection. */
  components: string[];
}

export interface SettingsSection {
  id: SettingsSectionId;
  label: string;
  /** The cards' anchors, in order; the first is the section's own address. */
  anchors: string[];
  /** The line's icon, a FrameIcon name. */
  icon: string;
  /** What the section is for, under its title. */
  blurb: string;
  /** Other words a search for it should match. */
  keywords?: string[];
  /** A page of its own instead of cards. */
  page?: string;
  shows?: (c: SettingsContext) => boolean;
}

const has = (component: string) => (c: SettingsContext) => c.components.includes(component)

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: 'general', label: 'General', anchors: ['general', 'layout', 'theme'], icon: 'settings', blurb: `How ${PRODUCT_FULL} looks and behaves on this printer`, keywords: ['layout', 'language', 'units', 'name', 'backup', 'reset', 'brightness', 'panel'] },
  { id: 'connection', label: 'Connection', anchors: [], icon: 'bluetooth', blurb: 'Choose a route or pair over Bluetooth', page: '/connection', shows: c => ['muon_access', 'muon_protection'].some(name => c.components.includes(name)) },
  { id: 'network', label: 'Wi-Fi and network', anchors: [], icon: 'wifi', blurb: "The printer's Wi-Fi and how it is reached", keywords: ['wifi', 'wi-fi', 'hotspot', 'ip', 'internet'], page: '/wifi' },
  {
    id: 'access',
    label: 'People and access',
    anchors: ['access', 'protection', 'auth'],
    icon: 'user',
    blurb: 'Who can use this printer, and how they sign in',
    keywords: ['people', 'login', 'password', 'users', 'owner', 'api key', 'protection'],
    shows: c => ['muon_access', 'muon_protection', 'authorization'].some(name => c.components.includes(name))
  },
  {
    id: 'security',
    label: 'Security',
    anchors: ['security'],
    icon: 'lock',
    blurb: 'Who can change the hotspot, updates and Lockdown',
    keywords: ['permissions', 'lockdown', 'hotspot', 'owner', 'devices'],
    shows: c => ['muon_access', 'muon_protection'].some(name => c.components.includes(name))
  },
  { id: 'updates', label: 'Updates', anchors: ['versions'], icon: 'download', blurb: "The printer's software and when it updates", keywords: ['update', 'version', 'upgrade', 'software'], shows: has('update_manager') },
  { id: 'materials', label: 'Materials', anchors: ['presets', 'presets-yours'], icon: 'spool', blurb: 'Filament presets and temperatures', keywords: ['filament', 'preset', 'temperature', 'pla', 'petg'] },
  { id: 'macros', label: 'Macros', anchors: ['macros'], icon: 'macro', blurb: 'Every command the printer has, and which show as Quick commands', keywords: ['gcode', 'macros', 'quick actions', 'buttons'] },
  { id: 'timelapse', label: 'Timelapse', anchors: ['timelapse'], icon: 'clock', blurb: 'How print timelapses are made', keywords: ['video', 'render', 'frames'], shows: has('timelapse') },
  { id: 'spoolman', label: 'Spoolman', anchors: ['spoolman'], icon: 'spool', blurb: 'Your spool inventory', keywords: ['filament', 'spools'], shows: has('spoolman') },
  { id: 'console', label: 'Console', anchors: ['console'], icon: 'console', blurb: 'What the console shows, the one-tap commands above the input, and who may type', keywords: ['terminal', 'filter', 'log', 'quick commands', 'history', 'timestamps'] },
  { id: 'files', label: 'Files and editor', anchors: ['browser', 'editor'], icon: 'files', blurb: 'How files are listed and edited', keywords: ['browser', 'editor', 'gcode', 'config'] },
  { id: 'toolhead', label: 'Moving and extruding', anchors: ['toolhead'], icon: 'control', blurb: "How Control's move pad, extrude buttons and quick commands behave", keywords: ['moving', 'extruding', 'speed', 'axis', 'homing', 'paper test'] },
  { id: 'gcodePreview', label: 'G-code preview and 3D', anchors: ['gcodePreview'], icon: 'jobs', blurb: 'The 3D printer on Overview, cameras, and how the G-code preview draws a print', keywords: ['layers', '3d', 'render', 'preview', 'model', 'detail', 'glass', 'animations', 'motion', 'camera', 'webcam', 'opens on'] },
  { id: 'developer', label: 'Developer mode', anchors: ['developer'], icon: 'code', blurb: 'For people building on the printer', keywords: ['dev', 'developer', 'configuration'] },
  { id: 'system', label: 'System', anchors: ['networking'], icon: 'chip', blurb: "Restart, logs and the printer's health", keywords: ['restart', 'reboot', 'logs', 'shutdown', 'host', 'networking', 'address', 'endpoint', 'interfaces', 'muon.local'], page: '/system' }
]

/** The sections that show, each only where the printer has what it sets. */
export function visibleSettingsSections (c: SettingsContext): SettingsSection[] {
  return SETTINGS_SECTIONS.filter(s => !s.shows || s.shows(c))
}

/** The section an address opens on a printer with these components: only one that shows there, else null. */
export function openSettingsSection (hash: string, c: SettingsContext): SettingsSection | null {
  return settingsSectionFor(hash, visibleSettingsSections(c))
}

/**
 * Settings' sections that moved to the account (KAN-532): the Library's
 * settings are the account's, the same on every printer. An old address
 * (`/boxwood-367a/settings#library`) opens them there.
 */
export const MOVED_TO_ACCOUNT: Record<string, string> = { library: '/account/library' }

/**
 * Settings' Cameras section is gone (KAN-9232): cameras are added and edited on
 * the camera page. An old `settings#camera` address goes there.
 */
export const REMOVED_SECTION_REDIRECTS: Record<string, { path: string, query: Record<string, string> }> = {
  camera: { path: '/camera', query: { manage: '1' } }
}

/**
 * The section an address opens: `#theme` is General, `#versions` Updates.
 * No anchor, or one that isn't shown, is null, so a phone shows the list
 * and a wider screen the first section.
 */
export function settingsSectionFor (hash: string, sections: SettingsSection[]): SettingsSection | null {
  const anchor = hash.replace(/^#/, '')
  if (!anchor) return null
  return sections.find(s => s.anchors.includes(anchor)) ?? null
}

/** The sections a search for `query` leaves: by name, blurb or keyword. An empty search leaves them all. */
export function searchSettingsSections (sections: SettingsSection[], query: string): SettingsSection[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return sections
  return sections.filter(s => {
    const hay = [s.label, s.blurb, ...(s.keywords ?? [])].join(' ').toLowerCase()
    return words.every(w => hay.includes(w))
  })
}

/** Which access card People and access shows. */
export interface AccessCards {
  /** The new People and access page (a Muon printer with `muon_access`). */
  peopleAccess: boolean;
  /** Moonraker's API key and users card: a non-Muon host only. A Muon printer refuses those endpoints (KAN-4340), so it never shows it. */
  auth: boolean;
  /** Muon or not isn't known yet (server.info hasn't loaded): a muted loading line, never the wrong card. */
  loading: boolean;
}

export function accessCards (isMuonPrinter: boolean | null, components: string[]): AccessCards {
  if (isMuonPrinter === null) return { peopleAccess: false, auth: false, loading: true }
  const access = components.includes('muon_access')
  return {
    peopleAccess: isMuonPrinter && access,
    auth: components.includes('authorization') && !isMuonPrinter,
    loading: false
  }
}
