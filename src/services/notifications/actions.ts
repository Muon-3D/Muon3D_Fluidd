/**
 * Minimal registry mapping notification `action.runKey` strings to handlers,
 * so the notifications store stays serializable and decoupled from callers (KAN-9069).
 */
import type { Confirm } from '@/plugins/confirm'

export type NotificationActionHandler = (confirm: Confirm) => void | Promise<void>

const handlers = new Map<string, NotificationActionHandler>()

export function registerNotificationAction (runKey: string, handler: NotificationActionHandler): void {
  handlers.set(runKey, handler)
}

export async function runNotificationAction (runKey: string, confirm: Confirm): Promise<void> {
  const handler = handlers.get(runKey)
  if (handler) await handler(confirm)
}
