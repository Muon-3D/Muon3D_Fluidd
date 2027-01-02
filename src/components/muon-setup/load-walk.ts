import Vue from 'vue'
import { loadDecoration } from '@/util/decoration'

type Walk = typeof import('./walk')
export const walk = Vue.observable({ loaded: null as Walk | null, failed: false })
export const walkReady = () => !!walk.loaded

// Vite waits for a new stylesheet, but a previously requested link (including
// a failed one) counts as seen. Check that the rules actually took effect.
function styled (name: string) {
  return !import.meta.env.PROD || getComputedStyle(document.documentElement).getPropertyValue('--setup-' + name).trim() === '1'
}

let picture: Promise<typeof import('./SetupStage.vue') | null> | undefined
export function loadStage () {
  picture ??= loadDecoration(['SetupStage', 'SetupCharacters'], () => import('./SetupStage.vue'))
    .then(part => part?.default && styled('stage') && styled('characters') ? part : null)
    .catch(() => null)
  return picture
}

// One attempt per document. Even sideways (no picture now), a later step
// or a rotation can need the stage. The image and movie bytes are optional.
let pending: Promise<void> | undefined
export function loadWalk () {
  pending ??= Promise.all([
    loadDecoration(['walk', 'WifiEye', 'PlainSendDialog'], () => import('./walk')),
    loadStage()
  ]).then(([parts, stage]) => {
    if (!stage || !parts?.SetupWalk || !parts.SetupPressCard || !styled('walk')) throw new Error('Missing setup steps')
    walk.loaded = Object.freeze({ ...parts })
  }).catch(() => { walk.failed = true })
  return pending
}
