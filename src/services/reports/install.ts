/**
 * Starts the reports services. Called once from `main.ts`, only when `cloudFeatureEnabled('VITE_CONTROL_REPORTS')`
 * (E07 SPEC 5.1.1); with the flag off this file is never loaded.
 */
import Vue from 'vue'
import type { Store } from 'vuex'
import type { RootState } from '@/store/types'
import { installConsoleRing } from './console-ring'
import { primeClientEnv } from './env'
import { installPrefault } from './prefault'
import { reportAuto } from './auto'
import { EventBus } from '@/eventBus'
import type { SendReportPayload } from './types'

declare global {
  interface Window {
    /** Dev server and e2e only (`import.meta.env.DEV`): raises a crash, or opens the report sheet, from a test. */
    __m3dReports?: { crash: (message: string) => void, send: (payload: SendReportPayload) => void };
  }
}

export function installReports (store: Store<RootState>): void {
  installConsoleRing()
  installPrefault(store)
  primeClientEnv().catch(() => { /* the user agent string alone */ })

  // Vue's own handler logs the error and carries on; once one is set Vue does neither, so this does both.
  const previous = Vue.config.errorHandler
  Vue.config.errorHandler = (err: unknown, vm: Vue, info: string) => {
    if (previous) previous(err as Error, vm, info)
    else console.error(err)
    reportAuto('App', err)
  }
}

// Test hook, guarded the way SPEC 5.2's preview hook is: Playwright runs Control through `npx vite`, and a production
// build contains neither the hook nor its code.
if (import.meta.env.DEV) {
  window.__m3dReports = {
    crash: (message: string) => Vue.config.errorHandler?.(new Error(message), null as unknown as Vue, 'e2e'),
    send: (payload: SendReportPayload) => EventBus.bus.$emit('send-report', payload)
  }
}
