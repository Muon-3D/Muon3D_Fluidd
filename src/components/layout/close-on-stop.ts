import { watchEffect } from 'vue'
import { onStopPressed } from '@/services/print-start/interrupt'

// Only open layers subscribe. The sender already queues these callbacks in
// separate microtasks, after its synchronous sends, even on immediate failure.
export function closeOnStop (open: () => boolean, close: () => void) {
  watchEffect(cleanup => {
    if (open()) cleanup(onStopPressed(() => {
      try { close() } catch (error) { console.error(error) }
    }))
  })
}
