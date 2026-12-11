export interface HomeCardMenuContext {
  kind: 'own' | 'shared' | 'bt-only' | 'found'
  state: 'printing' | 'paused' | 'idle' | 'offline'
  signedIn: boolean
  ownerName?: string
  onNetwork?: boolean
  hasConnection?: boolean
  bleLinkOpen?: boolean
  /**
   * A cloud entry whose role for this account is not operator or owner (a viewer share, or no role at all): no Pause or Resume.
   * Leave unset for a LAN-only or Bluetooth-only entry, which this gate does not touch (KAN-9761, KAN-9771).
   */
  controlBlocked?: boolean
  canLeave?: boolean
  canSave?: boolean
  connectionActions?: HomeCardMenuAction[]
}

export type HomeCardMenuActionId =
  | 'open' | 'pause' | 'resume' | 'start' | 'share' | 'rename' | 'move'
  | 'details' | 'connection' | 'back' | 'ble-disconnect' | 'remove' | 'leave' | 'save'
  | 'link' | 'ask' | 'connect-local' | 'connect-cloud' | 'connect-bluetooth' | 'retry-bluetooth'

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
  const rows: HomeCardMenuRow[] = [{ id: 'open', icon: 'open', label: 'open', hint: '↵' }]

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
      // A cloud entry without an operator or owner role can watch a print but not pause or resume it.
      rows.push({ ...printActions[ctx.state] })
    }
    if (ctx.kind === 'own') {
      rows.push(
        { id: 'share', icon: 'shared', label: 'share' },
        { id: 'rename', icon: 'edit', label: 'rename', hint: 'F2' }
      )
    }
    rows.push({ id: 'move', icon: 'move', label: 'move' })
  }

  rows.push({ id: 'details', icon: 'info', label: ctx.onNetwork ? 'show_on_network' : 'details' })
  if (ctx.hasConnection || ctx.connectionActions?.length || canDisconnectBluetooth(ctx)) {
    rows.push({ id: 'connection', icon: 'wifi', label: 'connection' })
  }

  if (ctx.kind === 'own' || ctx.kind === 'bt-only') {
    rows.push({ id: 'separator' }, { id: 'remove', icon: 'trash', label: 'remove', danger: true })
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

function canDisconnectBluetooth (ctx: HomeCardMenuContext): boolean {
  return ctx.kind !== 'found' && !!ctx.bleLinkOpen
}

export function homeCardConnectionRows (ctx: HomeCardMenuContext): HomeCardMenuRow[] {
  const rows: HomeCardMenuRow[] = [
    { id: 'back', icon: 'chevronLeft', label: 'back' },
    { id: 'separator' },
    ...(ctx.connectionActions ?? [])
  ]
  if (canDisconnectBluetooth(ctx)) rows.push({ id: 'ble-disconnect', icon: 'bt', label: 'disconnect_bluetooth' })
  // Details also opens the access panel. Keep that path available here for printers with no route actions.
  if (rows.length === 2) rows.push({ id: 'details', icon: 'info', label: 'details' })
  return rows
}
