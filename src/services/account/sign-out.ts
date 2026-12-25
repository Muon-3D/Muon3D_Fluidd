/**
 * Signing out (KAN-532 §2.6): one way in, so the menu, the Account list and
 * the Devices page agree.
 *
 * "Sign out" ends this browser's session immediately. The console's `/logout`
 * then ends the browser session and every session issued from it, and comes
 * back to `/`, which goes on to `/signed-out` (`signed-out-note.ts`).
 *
 * On a printer's own page there's only this page's session to end, so it
 * ends at once, and the signed-out page follows.
 */
import type VueRouter from 'vue-router'
import { cloudState, signOut } from '@/services/muon-cloud/state'
import { activationState } from '@/services/muon-cloud/activate'
import { stopRunning } from '@/services/control/stop-running'
import { letGoAfterStops } from '@/services/control/after-stops'
import { accountApi } from './api'
import { isMissing } from './client'
import { noteSignedOut, type SignedOutReason, type SignedOutScope } from './signed-out-note'

/**
 * "Sign out" from the menu, the Account list or this browser's row in
 * Devices: this browser only. Other devices are managed on the Devices page.
 */
export async function beginSignOut (router?: VueRouter): Promise<void> {
  await signOutNow('browser', { router })
}

/** How long forgetting the device may take before the sign-out goes ahead regardless. */
const FORGET_TIMEOUT_MS = 4000

/**
 * "Sign out and forget this device" (storyboard v3, frame 2.9): signs out, and first ends this
 * browser's own listed session on Account > Your devices, so the device is no longer remembered.
 * Best effort: the sign-out goes ahead whether or not the console answers.
 */
export async function forgetThisDevice (router?: VueRouter, timeoutMs = FORGET_TIMEOUT_MS): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const endSession = (async () => {
    const { sessions } = await accountApi.sessions()
    const current = sessions.find(s => s.current)
    if (current) await accountApi.endSession(current.id)
  })().catch(() => { /* the sign-out below ends this session either way */ })
  // A console that never answers must not hold the sign-out back.
  const gave = new Promise<void>(resolve => { timer = setTimeout(resolve, timeoutMs) })
  try {
    await Promise.race([endSession, gave])
  } finally {
    clearTimeout(timer)
  }
  await signOutNow('browser', { router })
}

/**
 * Signs this browser out now, remembering why for the signed-out page.
 * Where the console serves Fluidd, its `/logout` takes the page away and
 * brings it back; on a printer's own page the page goes there itself.
 */
export async function signOutNow (scope: SignedOutScope, options: { password?: boolean, reason?: SignedOutReason, router?: VueRouter } = {}): Promise<void> {
  noteSignedOut({ scope, email: cloudState.account?.email, password: options.password || undefined, reason: options.reason })
  const wasCloud = cloudState.activePrinterId !== null || activationState.switching !== null
  const navigating = await signOut()
  if (navigating) {
    // The logout page load waits for a running stop: a cloud printer's page shows signed out meanwhile.
    if (wasCloud && options.router && stopRunning()) await options.router.push('/signed-out').catch(() => {})
    return
  }
  // A cloud printer that was open goes with the session: load afresh.
  if (wasCloud || !options.router) {
    // The load takes the page away, and with it whatever a stop is going out over: the signed-out page shows meanwhile.
    if (stopRunning() && options.router) await options.router.push('/signed-out').catch(() => {})
    letGoAfterStops(() => window.location.assign('/signed-out')).catch(() => {})
  } else await options.router.push('/signed-out').catch(() => {})
}

/**
 * Ends every session of the account but this browser's, which the sign-out
 * that follows ends. An older console without `DELETE /v1/me/sessions`
 * has them ended one at a time: everything that isn't a browser first, as
 * ending a browser's session ends the ones issued from it, this page's
 * included, and the rest would then be refused.
 */
export async function endEverySession (): Promise<void> {
  try {
    await accountApi.endSessions('all')
    return
  } catch (error) {
    if (!isMissing(error)) throw error
  }
  const { sessions } = await accountApi.sessions()
  const others = sessions.filter(s => !s.current && s.id !== sessions.find(c => c.current)?.parent_id)
  others.sort((a, b) => Number(a.kind === 'browser') - Number(b.kind === 'browser'))
  for (const session of others) {
    await accountApi.endSession(session.id).catch(() => {})
  }
}
