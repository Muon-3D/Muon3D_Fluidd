import Vue from 'vue'
import type { InstanceConfig } from '@/store/config/types'

/**
 * The printer Control is on locally, in place (its secure name or its address). The saved list holds it only when
 * this browser had none saved before, so the directory reads it from here: otherwise a printer that is connected
 * showed the account's idle "Connecting" (KAN-6743).
 */
export const localSession = Vue.observable({
  instance: null as (InstanceConfig & {
    learnedSlug?: string,
    /** The EndpointId the printer first gave for itself in this session, when it was opened by an address that named none. */
    learnedId?: string
  }) | null,
  /** A direct load of a printer's own page has no directory entry or open handler. */
  /** `reportedId`: what the refusing printer said it is, where the refusal itself names none. */
  refused: null as { apiUrl: string, printerId: string | null, reportedId?: string | null } | null
})
