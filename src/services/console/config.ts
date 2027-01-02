import { Globals } from '@/globals'
import escapeRegExp from '@/util/escape-regexp'
import type { ConsoleFilter } from '@/store/console/types'

/** A chip above the Console's input. `send` runs it on a tap; otherwise it goes in the input to be edited. */
export interface QuickCommand {
  id: string;
  command: string;
  label: string;
  send: boolean;
}

export type ConsoleTextSize = 'sm' | 'md' | 'lg'

/** Settings › Console, kept in uiSettings.console on the printer. */
export interface ConsoleConfig {
  timestamps: boolean;
  linesKept: number;
  textSize: ConsoleTextSize;
  suggest: boolean;
  enterSends: boolean;
  historyCount: number;
  /** Long lines wrap; off, each stays on one line, cut short with "…". */
  wrap: boolean;
  /** When the printer reconnects, the Console starts empty; the log keeps the lines. */
  clearOnReconnect: boolean;
  /** Each person's quick commands on this printer, by quickCommandsKey(account). */
  quickCommands: Record<string, QuickCommand[]>;
}

export const defaultConsoleConfig = (): ConsoleConfig => ({
  timestamps: true,
  linesKept: Globals.CONSOLE_HISTORY_RETENTION,
  textSize: 'md',
  suggest: true,
  enterSends: true,
  historyCount: Globals.CONSOLE_COMMAND_HISTORY,
  wrap: true,
  clearOnReconnect: false,
  quickCommands: {}
})

/** One person's key in uiSettings.console.quickCommands; no account is "anonymous". A dot would split the path. */
export function quickCommandsKey (accountId: string | null | undefined): string {
  return (accountId || 'anonymous').replace(/[^a-z0-9_-]/gi, '_')
}

/**
 * The key to read or write this person's chips under, or null while the
 * Muon3D account is still being restored. Nothing is read or written under
 * "anonymous" before that: a signed-in person's chips would be taken for
 * the signed-out ones (and their edits saved under the wrong key).
 */
export function accountQuickKey (cloud: { ready: boolean, account: { id: string } | null }): string | null {
  return cloud.ready ? quickCommandsKey(cloud.account?.id) : null
}

/** The expression a filter hides lines with, as the console store compiles it. Throws on a bad pattern. */
export function compileFilter (filter: Pick<ConsoleFilter, 'type' | 'value'>): RegExp {
  switch (filter.type) {
    case 'starts-with':
      return new RegExp(`^${escapeRegExp(filter.value)}.*`, 'i')
    case 'expression':
      return new RegExp(filter.value)
    default:
      return new RegExp(`.*${escapeRegExp(filter.value)}.*`, 'i')
  }
}
