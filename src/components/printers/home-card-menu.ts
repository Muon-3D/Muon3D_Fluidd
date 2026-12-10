export interface HomeCardMenuContext {
  kind: 'own' | 'shared' | 'bt-only' | 'found' | 'new'
  state: 'printing' | 'paused' | 'idle' | 'offline'
  signedIn: boolean
  ownerName?: string
  onNetwork?: boolean
  hasConnection?: boolean
  bleLinkOpen?: boolean
  /** The Bluetooth link was closed (Disconnect, or it dropped) and the browser still remembers the printer: offer Reconnect. */
  bleReconnect?: boolean
  /** A printer shared with this account to watch only (the cloud printer's `role` is `viewer`): no Pause, Resume or Stop. */
  viewer?: boolean
  canLeave?: boolean
  canSave?: boolean
  printerActions?: HomeCardMenuAction[]
}

export type HomeCardMenuActionId =
  | 'open' | 'pause' | 'resume' | 'stop' | 'start' | 'share' | 'rename' | 'move'
  | 'details' | 'connection' | 'ble-disconnect' | 'reconnect' | 'remove' | 'leave' | 'save'
  | 'link' | 'ask' | 'connect-local' | 'connect-cloud' | 'connect-bluetooth' | 'retry-bluetooth' | 'set-up'

export interface HomeCardMenuAction {
  id: HomeCardMenuActionId
  icon: string
  label: string
  hint?: string
  danger?: boolean
  disabled?: boolean
  note?: string
}

/** The account's role on this printer is viewer: the same `role` the dashboard's control gate reads (typed-commands `controlAvailable`). */
export function isViewerShare (cloud: { role?: string } | null | undefined): boolean {
  return cloud?.role === 'viewer'
}

export type HomeCardMenuRow = HomeCardMenuAction | { id: 'separator' }

const printActions: Record<HomeCardMenuContext['state'], HomeCardMenuAction> = {
  printing: { id: 'pause', icon: 'pause', label: 'Pause', hint: 'P' },
  paused: { id: 'resume', icon: 'play', label: 'Resume', hint: 'P' },
  idle: { id: 'start', icon: 'play', label: 'Start a print…', hint: 'S' },
  offline: { id: 'start', icon: 'play', label: 'Start', disabled: true }
}

export function homeCardMenuRows (ctx: HomeCardMenuContext): HomeCardMenuRow[] {
  // A printer nobody has set up (frame 2.22a): Set up, Details, Connection. No Share, Rename, Start or Remove until it is set up.
  if (ctx.kind === 'new') {
    return [
      { id: 'set-up', icon: 'open', label: 'Set up', hint: '↵' },
      { id: 'details', icon: 'info', label: 'Details' },
      ...(ctx.hasConnection ? [{ id: 'connection', icon: 'wifi', label: 'Connection', hint: '›' } as HomeCardMenuAction] : [])
    ]
  }
  const rows: HomeCardMenuRow[] = [{ id: 'open', icon: 'open', label: 'Open', hint: '↵' }]

  if (ctx.kind === 'found') {
    if (ctx.canSave) rows.push({ id: 'save', icon: 'download', label: 'Save to this browser' })
  } else {
    const running = ctx.state === 'printing' || ctx.state === 'paused'
    if (ctx.kind === 'bt-only') {
      rows.push({
        id: 'start',
        icon: 'play',
        label: 'Start a print…',
        disabled: true,
        hint: 'Over Bluetooth, start a stored job from its page'
      })
    } else if (!(ctx.viewer && running)) {
      // A viewer share can watch a print but not pause, resume or stop it.
      rows.push({ ...printActions[ctx.state] })
    }
    // Stopping is for a print that is running or paused; it asks first (the same "Cancel this print?" as everywhere).
    if (ctx.kind !== 'bt-only' && !ctx.viewer && running) {
      rows.push({ id: 'stop', icon: 'x', label: 'Stop print…', danger: true })
    }
    if (ctx.kind === 'own') {
      rows.push(
        { id: 'share', icon: 'shared', label: 'Share…' },
        { id: 'rename', icon: 'edit', label: 'Rename', hint: 'F2' }
      )
    }
    rows.push({ id: 'move', icon: 'move', label: 'Move to bench…' })
  }

  rows.push(...(ctx.printerActions ?? []))
  rows.push({ id: 'details', icon: 'info', label: ctx.onNetwork ? 'Show on network' : 'Details' })
  // Frame 2.15b′: Reconnect Bluetooth sits between Details and Connection. The wiring is KAN-9363; this only offers the row.
  if (ctx.kind !== 'found' && ctx.bleReconnect && !ctx.bleLinkOpen) rows.push({ id: 'reconnect', icon: 'bt', label: 'Reconnect Bluetooth' })
  if (ctx.hasConnection) rows.push({ id: 'connection', icon: 'wifi', label: 'Connection', hint: '›' })
  if (ctx.kind !== 'found' && ctx.bleLinkOpen) {
    rows.push({ id: 'ble-disconnect', icon: 'bt', label: 'Disconnect Bluetooth' })
  }

  if (ctx.kind === 'own' || ctx.kind === 'bt-only') {
    rows.push({ id: 'separator' }, { id: 'remove', icon: 'trash', label: 'Remove from Control', danger: true })
  } else if (ctx.kind === 'shared' && ctx.canLeave) {
    rows.push({ id: 'separator' }, {
      id: 'leave',
      icon: 'leave',
      label: 'Leave',
      danger: true,
      note: `Only ${ctx.ownerName || 'the owner'} can rename or share it.`
    })
  }
  return rows
}
