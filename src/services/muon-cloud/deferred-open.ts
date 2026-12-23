import type { InstanceConfig } from '@/store/config/types'

/**
 * The printer the page did not start on because its secure name did not answer (KAN-12763). Its page opens it; until
 * something does, it is still the printer an emergency stop is for.
 */
export const deferred = {
  printer: null as InstanceConfig | null,
  /** The printer last asked to open (KAN-12781): an open that breaks off halfway leaves nothing else to say which. */
  opening: null as { id: string, name: string } | null
}
