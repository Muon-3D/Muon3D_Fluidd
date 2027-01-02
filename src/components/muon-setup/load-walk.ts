import Vue from 'vue'
import { loadDecoration } from '@/util/decoration'

// Only presentation travels separately. The client, its watchers and every write live on the page.
type Stage = typeof import('./SetupStage.vue')
type Walk = typeof import('./walk')
export const walk = Vue.observable({ loaded: null as Walk | null, failed: false })
let pending: Promise<void> | undefined

export function loadWalk () {
  if (walk.loaded || pending) return pending
  walk.failed = false
  pending = loadDecoration(['walk', 'WifiEye', 'PlainSendDialog'], () => import('./walk')).then(parts => {
    if (!parts?.SetupWalk) throw new Error('Missing setup steps')
    walk.loaded = Object.freeze({ ...parts })
  }).catch(() => { walk.failed = true }).finally(() => { pending = undefined })
  return pending
}

// Vue caches the async component factory. Keep its resolver across retries so a
// failed picture can be retried without remounting the page or losing a draft.
export const stage = Vue.observable({ retry: null as (() => void) | null })

export function loadStage () {
  return new Promise<Stage>(resolve => {
    const fetchStage = () => {
      stage.retry = null
      loadDecoration(['SetupStage', 'SetupCharacters'], () => import('./SetupStage.vue'))
        .then(part => {
          if (!part?.default) throw new Error('Missing setup stage')
          resolve(part)
        }).catch(() => { stage.retry = fetchStage })
    }
    fetchStage()
  })
}
