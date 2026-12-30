import type { PrinterLinkState } from '@/mixins/printer-entries'

export interface HomeCardMenuContext {
  kind: 'own' | 'shared' | 'bt-only' | 'found'
  state: 'printing' | 'paused' | 'idle' | 'offline'
  signedIn: boolean
  ownerName?: string
  hasConnection?: boolean
  bleLinkOpen?: boolean
  /**
   * A cloud entry whose role for this account is not operator or owner (a viewer share, or no role at all): no Pause, Resume or Stop.
   * Leave unset for a LAN-only or Bluetooth-only entry, which this gate does not touch (KAN-9761, KAN-9771).
   */
  controlBlocked?: boolean
  resumeBlocked?: boolean
  linkState?: PrinterLinkState
  canUnlink?: boolean
  canLeave?: boolean
  canSave?: boolean
  canShare?: boolean
  canAsk?: boolean
  canReconnectBluetooth?: boolean
  connectionIcon?: string
}

export type HomeCardMenuActionId =
  | 'open' | 'pause' | 'resume' | 'stop' | 'start' | 'share' | 'rename' | 'move'
  | 'details' | 'connection' | 'ble-disconnect' | 'remove' | 'unlink' | 'leave' | 'save'
  | 'link' | 'ask' | 'retry-bluetooth' | 'estop'

export interface HomeCardMenuAction {
  id: HomeCardMenuActionId
  icon: string
  label: string
  hint?: string
  danger?: boolean
  disabled?: boolean
  note?: string
}

export type HomeCardMenuRow = HomeCardMenuAction | { id: 'separator' }

/**
 * An allow-list for a cloud entry: print controls only when this account's `role` on the printer is `operator`
 * (what the dashboard's control gate reads, typed-commands `controlAvailable`; the console gives an owner `operator`) or `owner`.
 * A missing role, null, '', `viewer`, wrong case or any unknown value hides them.
 */
export function canControlCloud (cloud: { role?: string | null } | null | undefined): boolean {
  return cloud?.role === 'operator' || cloud?.role === 'owner'
}

/** The menu context flag for an entry: true only for a cloud entry that may not control the printer. A non-cloud entry is never blocked. */
export function cloudControlBlocked (cloud: { role?: string | null } | null | undefined): boolean {
  return !!cloud && !canControlCloud(cloud)
}

const printActions: Record<HomeCardMenuContext['state'], HomeCardMenuAction> = {
  printing: { id: 'pause', icon: 'pause', label: 'pause', hint: 'P' },
  paused: { id: 'resume', icon: 'play', label: 'resume', hint: 'P' },
  idle: { id: 'start', icon: 'play', label: 'start', hint: 'S' },
  offline: { id: 'start', icon: 'play', label: 'start', disabled: true }
}

export function homeCardMenuRows (ctx: HomeCardMenuContext): HomeCardMenuRow[] {
  // First and apart, for every printer whoever asks, in every state: the printer decides (KAN-12956). First, so that
  // nothing that changes below it moves it while the menu is open (KAN-13215).
  const rows: HomeCardMenuRow[] = [
    { id: 'estop', icon: 'estop', label: 'emergency_stop', danger: true },
    { id: 'separator' },
    { id: 'open', icon: 'open', label: 'open', hint: '↵' }
  ]

  if (ctx.kind === 'found') {
    if (ctx.canSave) rows.push({ id: 'save', icon: 'download', label: 'save' })
  } else {
    const running = ctx.state === 'printing' || ctx.state === 'paused'
    if (ctx.kind === 'bt-only') {
      rows.push({
        id: 'start',
        icon: 'play',
        label: 'start',
        disabled: true,
        note: 'bluetooth_start'
      })
    } else if (!(ctx.controlBlocked && running)) {
      // A cloud entry without an operator or owner role can watch a print but not pause, resume or stop it.
      const action = { ...printActions[ctx.state] }
      if (action.id === 'resume' && ctx.resumeBlocked) {
        action.disabled = true
        action.hint = 'once the printer answers'
      }
      rows.push(action)
      if (running) rows.push({ id: 'stop', icon: 'x', label: 'stop', danger: true })
    }
    if (ctx.kind === 'own') {
      if (ctx.canShare !== false) rows.push({ id: 'share', icon: 'shared', label: 'share' })
      rows.push({ id: 'rename', icon: 'edit', label: 'rename', hint: 'F2' })
    }
    rows.push({ id: 'move', icon: 'move', label: 'move' })
  }

  if (ctx.linkState) {
    rows.push({ id: 'link', icon: 'link', label: ctx.linkState, disabled: ctx.linkState !== 'link' })
  }
  rows.push({ id: 'details', icon: 'info', label: 'details' })
  if (ctx.kind !== 'found' && ctx.bleLinkOpen) {
    rows.push({ id: 'ble-disconnect', icon: 'bt', label: 'disconnect_bluetooth' })
  }
  if (ctx.canReconnectBluetooth) {
    rows.push({ id: 'retry-bluetooth', icon: 'bt', label: 'retry_bluetooth' })
  }
  if (ctx.hasConnection) {
    rows.push({ id: 'connection', icon: ctx.connectionIcon ?? 'wifi', label: 'connection' })
  }

  if (ctx.kind === 'own' || ctx.kind === 'bt-only') {
    rows.push({ id: 'separator' })
    if (ctx.kind === 'own' && ctx.signedIn && ctx.canUnlink) {
      rows.push({ id: 'unlink', icon: 'leave', label: 'unlink', danger: true })
    }
    rows.push({ id: 'remove', icon: 'trash', label: 'remove', danger: true })
  } else if (ctx.kind === 'shared' && ctx.canLeave) {
    rows.push({ id: 'separator' }, {
      id: 'leave',
      icon: 'leave',
      label: 'leave',
      danger: true,
      note: 'owner_only'
    })
  }
  return rows
}
