import { commandReader } from '@/services/macros/moves'
import { paused } from '@/services/setup-anim/readiness'
import { Component, Vue } from 'vue-property-decorator'
import type { Macro } from '@/store/macros/types'
import type { ConsoleEntry } from '@/store/console/types'
import {
  MACRO_GROUPS,
  arrangeMacros,
  macroUse,
  topMacros,
  type ArrangedMacro,
  type MacroGroupId,
  type MacroSource
} from '@/services/macros/arrange'
import { normalisePicks, pickedMacros, quickCommandEligible, togglePick, type QuickCommandPicks } from '@/services/control/quick-command-picks'

/** The most the Quick commands tile shows (its largest size), and the automatic pick the Macros page starts from. */
export const QUICK_COMMANDS_MAX = 11

/** A macro as the redesign shows it: arranged, with what Settings › Macros says about it. */
export interface ShownMacro extends ArrangedMacro {
  /** The group a person put it in under Settings › Macros, which wins over the automatic one. */
  userGroup: string | null;
  disabledWhilePrinting: boolean;
  immediate: boolean;
  color: string;
}

export interface ShownMacroGroup {
  id: string;
  label: string;
  macros: ShownMacro[];
}

/**
 * The printer's macros, arranged (services/macros/arrange.ts) from what
 * Klipper publishes: every gcode_macro's settings, the raw config's other
 * hooks, and what this printer's console has run. A macro hidden under
 * Settings › Macros stays hidden, and a group set there wins.
 */
@Component
export default class MacrosMixin extends Vue {
  get busyMacroReason (): string {
    const status = this.$store.state.printer.printer
    const state = this.$store.getters['printer/getPrinterState']
    if (paused(status, state)) return 'Some commands are unavailable while a print is paused.'
    if (state === 'printing' || status.print_stats?.state === 'printing') return 'Some commands are unavailable while printing.'
    return 'Some commands are unavailable while the printer is busy.'
  }

  get arrangedMacros (): ShownMacro[] {
    const configfile = this.$store.state.printer.printer.configfile ?? {}
    const settings = (configfile.settings ?? {}) as Record<string, Record<string, unknown>>
    const raw = (configfile.config ?? {}) as Record<string, Record<string, unknown>>
    const sources: MacroSource[] = Object.entries(settings)
      .filter(([key]) => key.startsWith('gcode_macro '))
      .map(([key, s]) => ({
        name: key.slice('gcode_macro '.length),
        description: s.description as string | undefined,
        gcode: typeof s.gcode === 'string' ? s.gcode : '',
        renameExisting: (s.rename_existing as string | undefined) || undefined
      }))
    const hooks: string[] = []
    for (const [section, options] of Object.entries(raw)) {
      if (section.startsWith('gcode_macro ')) continue
      for (const [option, value] of Object.entries(options ?? {})) {
        if ((option === 'gcode' || option.endsWith('_gcode')) && typeof value === 'string') hooks.push(value)
      }
    }
    const entries = this.$store.state.console.console as ConsoleEntry[]
    const sent = [
      ...entries.filter(e => e.type === 'command').map(e => e.message),
      ...(this.$store.state.console.commandHistory as string[])
    ]
    const used = macroUse(sent, sources.map(s => s.name))
    const stored = new Map((this.$store.getters['macros/getMacros'] as Macro[]).map(m => [m.name.toUpperCase(), m]))
    const status = this.$store.state.printer.printer
    const read = commandReader(status)
    const changing = paused(status, this.$store.getters['printer/getPrinterState'])
    return arrangeMacros(sources, hooks, used)
      .filter(m => !m.name.startsWith('_'))
      .flatMap(m => {
        const s = stored.get(m.name)
        if (s && !s.visible) return []
        const check = read(m.name)
        if (!check || check.action === 'print') return []
        return [{
          ...m,
          userGroup: s?.category?.name ?? null,
          immediate: check.immediate,
          disabledWhilePrinting: !check.immediate && !(changing && check.filament) && (!!s?.disabledWhilePrinting || !!check.action),
          color: s?.color ?? ''
        }]
      })
  }

  /** Keep the list stable. The checks run again at the button, including when busy. */
  get offeredMacros (): ShownMacro[] {
    return this.arrangedMacros
  }

  /** The groups in order, each sorted best first; groups set under Settings › Macros come first. */
  get macroGroups (): ShownMacroGroup[] {
    const groups: ShownMacroGroup[] = []
    const userGroups = [...new Set(this.offeredMacros.map(m => m.userGroup).filter((g): g is string => !!g))].sort()
    for (const label of userGroups) {
      groups.push({ id: `user:${label}`, label, macros: this.offeredMacros.filter(m => m.userGroup === label) })
    }
    for (const g of MACRO_GROUPS) {
      const macros = this.offeredMacros.filter(m => !m.userGroup && m.group === g.id)
      if (macros.length) groups.push({ id: g.id, label: g.label, macros })
    }
    return groups.map(g => ({ ...g, macros: [...g.macros].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)) }))
  }

  /** The few to put first, a couple from each group. */
  topMacroList (count: number): ShownMacro[] {
    return topMacros(this.offeredMacros, count) as ShownMacro[]
  }

  /** What the person chose on the Macros page's Quick commands section (KAN-2122), or null for the automatic pick. */
  get quickCommandPicks (): QuickCommandPicks {
    return normalisePicks(this.$store.state.config?.uiSettings?.general?.quickCommands)
  }

  /** The names the automatic pick shows at the tile's largest. */
  get autoQuickCommandNames (): string[] {
    return (topMacros(this.arrangedMacros, QUICK_COMMANDS_MAX) as ShownMacro[]).map(m => m.name)
  }

  /** The Quick commands to show, at most `count`: the person's picks in their order, else the automatic pick. */
  quickCommandList (count: number): ShownMacro[] {
    return pickedMacros(this.offeredMacros.filter(quickCommandEligible), this.quickCommandPicks, n => this.topMacroList(n), count)
  }

  /** Tick or untick a command for Overview and Control; kept in the printer's settings. */
  setQuickCommand (name: string, on: boolean) {
    const value = togglePick(this.quickCommandPicks, name, on, this.autoQuickCommandNames)
    this.$store.dispatch('config/saveByPath', { path: 'uiSettings.general.quickCommands', value, server: true })
  }

  macroGroupLabel (id: MacroGroupId): string {
    return MACRO_GROUPS.find(g => g.id === id)?.label ?? id
  }
}
