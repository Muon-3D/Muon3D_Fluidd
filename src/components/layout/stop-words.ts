/**
 * The notice's words that are the same in the phone app (KAN-13215, KAN-13216): for a stop that landed, and for one that
 * may not have. StopNotice has its own for everything else.
 */
interface Said {
  phase: string
  printerName: string
  why: string | null
  /** No open connection to the printer when it was pressed. */
  offline: boolean
  otherPrinter: string | null
  sentTo?: string
  named?: boolean
}

const OR_ELSE = 'Stop it on the printer\'s screen, or unplug it.'

export function agreedWords ({ phase, printerName: name, why, offline, otherPrinter, sentTo, named }: Said): { title: string, detail: string } | null {
  const Name = name && name[0].toUpperCase() + name.slice(1)
  if (phase === 'stopped') {
    const too = otherPrinter ? ` ${otherPrinter[0].toUpperCase() + otherPrinter.slice(1)}, now at its old address, took the stop too.` : ''
    return { title: `${Name} stopped.`, detail: `It has to restart before it can do anything else.${too}` }
  }
  if (phase !== 'failed') return null
  // No name is said where Control holds no id to know the printer by.
  if (why === 'unsure') return { title: `Sent to ${sentTo}, not confirmed${named ? ` that it's ${name}` : ''}. ${OR_ELSE}`, detail: '' }
  if (why === 'unconfirmed' || why === 'unproven') return { title: `${Name}'s stop is not confirmed. ${OR_ELSE}`, detail: '' }
  if (why !== 'unreachable') return null
  return { title: offline ? `Not connected to ${name}. ${OR_ELSE}` : `The stop did NOT reach ${name}. ${OR_ELSE}`, detail: '' }
}
