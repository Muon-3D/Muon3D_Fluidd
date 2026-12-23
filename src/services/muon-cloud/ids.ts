import type { InstanceConfig } from '@/store/config/types'

/**
 * Endpoint ids are hex and mean the same in either case. They are lower-cased once, where they come in (the service's
 * lists, a printer's own identity, this browser's storage), and compared as they are after that.
 */
export function normalId (id: string): string {
  return id.toLowerCase()
}

export function normalInstance<T extends InstanceConfig> (instance: T): T {
  return instance.endpointId ? { ...instance, endpointId: normalId(instance.endpointId) } : instance
}
