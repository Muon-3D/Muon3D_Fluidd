import type { InstanceConfig } from '@/store/config/types'

/**
 * The printer the page did not start on because its secure name did not answer (KAN-12763). Its page opens it; until
 * something does, it is still the printer an emergency stop is for.
 */
export const deferred = { printer: null as InstanceConfig | null }
