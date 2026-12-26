import type { InstanceConfig } from '@/store/config/types'

/**
 * Endpoint ids are hex and mean the same in either case. They are lower-cased once, where they come in (the service's
 * lists, a printer's own identity, this browser's storage), and compared as they are after that.
 */
export function normalId (id: string): string {
  return id.toLowerCase()
}

/** An id as it is compared on the way of an emergency stop. From damaged data it may be anything: that must not cost a stop. */
export const idText = (id: unknown): string => id === null || id === undefined ? '' : String(id).toLowerCase()

/** The same for a saved list of them. */
export const idTexts = (ids: unknown): string[] => Array.isArray(ids) ? ids.map(id => idText(id)).filter(Boolean) : []

const isText = (value: unknown) => typeof value === 'string'

/**
 * A saved entry as Control goes on with it. A damaged id is no key: without it the entry is known by its address, and its
 * emergency stop goes there.
 */
export function normalInstance<T extends InstanceConfig> (instance: T): T {
  const { endpointId, stopId, notSame } = instance
  const damaged = [endpointId, stopId].some(id => id !== undefined && id !== null && !isText(id)) ||
    (notSame !== undefined && !(Array.isArray(notSame) && notSame.every(isText)))
  if (!damaged) return endpointId ? { ...instance, endpointId: normalId(endpointId) } : instance
  const sound: InstanceConfig = { ...instance }
  delete sound.endpointId
  delete sound.stopId
  delete sound.notSame
  if (endpointId && isText(endpointId)) sound.endpointId = normalId(endpointId)
  if (stopId && isText(stopId)) sound.stopId = stopId
  if (Array.isArray(notSame)) sound.notSame = notSame.filter(isText)
  return sound as T
}

/** The saved list as it was stored, without what is no entry at all. */
export const savedList = (stored: unknown): InstanceConfig[] =>
  Array.isArray(stored) ? stored.filter(i => !!i && typeof i === 'object').map(i => normalInstance(i as InstanceConfig)) : []
