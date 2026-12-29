import { watchEffect } from 'vue'
import { onStopPressed } from '@/services/print-start/interrupt'

// The existing hook queues each callback separately after the synchronous sends.
export function closeOnStop (open: () => boolean, close: () => void) {
  watchEffect(cleanup => {
    if (!open()) return
    cleanup(onStopPressed(() => {
      try { close() } catch (error) { console.error(error) }
    }))
  })
}
