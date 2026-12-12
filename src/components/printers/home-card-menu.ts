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
  printerActions?: HomeCardMenuAction[]
}

export type HomeCardMenuActionId =
  | 'open' | 'pause' | 'resume' | 'start' | 'share' | 'rename' | 'move'
  | 'details' | 'connection' | 'ble-disconnect' | 'remove' | 'leave' | 'save'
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
  printing: { id: 'pause', icon: 'pause', label: 'Pause', hint: 'P' },
  paused: { id: 'resume', icon: 'play', label: 'Resume', hint: 'P' },
  idle: { id: 'start', icon: 'play', label: 'Start a print…', hint: 'S' },
  offline: { id: 'start', icon: 'play', label: 'Start', disabled: true }
}

export function homeCardMenuRows (ctx: HomeCardMenuContext): HomeCardMenuRow[] {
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
    } else if (!(ctx.controlBlocked && running)) {
      // A cloud entry without an operator or owner role can watch a print but not pause or resume it.
      rows.push({ ...printActions[ctx.state] })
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
