/**
 * Whether the address of the printer socket is still that printer's (KAN-13215): asked when it has opened, and before it
 * goes back to a plain address by itself. Handed to the socket client by main.ts. Nothing here confirms a stop: only the
 * socket's own word does (emergency-stop.ts).
 */
import Vue from 'vue'
import { noteSeen } from './connection-proof'
import { signInFor } from './sign-in'
import { noteDifferentPrinter } from '@/services/muon-cloud/activate'
import { stillTheSamePrinter } from '@/services/muon-cloud/direct-address'
import { verifyLocalIdentity, type IdentityVerdict } from '@/services/muon-cloud/identity-check'
import { isTransportApiUrl } from '@/services/muon-cloud/origin'

/** The printer the page has open: saved, or opened by a typed address, whose id is the one it said (`learnedId`). */
export interface OpenPrinter { apiUrl: string, name?: string, endpointId?: string | null, learnedId?: string }

type Who = 'same' | 'different' | 'silent'

const ASK_MS = 4000
/** A refused question is asked again when the page's sign-in changes, looked for this often and for this long. */
export const SIGN_IN_LOOK_MS = 500
export const SIGN_IN_WAIT_MS = 30_000

async function ask (open: OpenPrinter, id: string): Promise<IdentityVerdict> {
  const found = await verifyLocalIdentity(open.apiUrl, [id], ASK_MS, signInFor(open.apiUrl))
  if (found.verdict === 'mismatch') {
    noteDifferentPrinter(open.name || 'the printer', id.toLowerCase(), new URL(open.apiUrl).hostname, found.foundId, found.foundName)
  }
  return found
}

/**
 * After each open. `same` notes that printer at the address. `different`, which ends the connection, only when
 * another printer names itself: no answer and a refusal say nothing about who is there.
 */
export async function askAfterOpen (socketUrl: string, connection: object, open: OpenPrinter | null | undefined): Promise<Who> {
  const id = open?.endpointId || open?.learnedId
  // With no id there is nothing to compare, and a managed route's address is no printer's.
  if (!open || !id || !/^wss?:/i.test(socketUrl) || isTransportApiUrl(open.apiUrl)) return 'silent'
  let asked: string | null = null
  for (let waited = 0; waited <= SIGN_IN_WAIT_MS; waited += SIGN_IN_LOOK_MS) {
    const signIn = JSON.stringify(signInFor(open.apiUrl) ?? null)
    if (signIn !== asked) {
      asked = signIn
      const found = await ask(open, id)
      if (found.verdict === 'match') {
        noteSeen(id, open.apiUrl)
        return 'same'
      }
      if (found.verdict === 'mismatch') return 'different'
      if (found.verdict === 'unknown' && found.cannot) break
    }
    await new Promise(resolve => setTimeout(resolve, SIGN_IN_LOOK_MS))
    if (Vue.$socket?.connection !== connection) break
  }
  return 'silent'
}

/** Before the socket goes back to a plain address by itself. */
export async function askBeforeReconnect (socketUrl: string, open: OpenPrinter | null | undefined): Promise<Who> {
  if (open && !open.endpointId && open.learnedId) {
    // Opened by a typed address: held back only for another printer's own name.
    return (await ask(open, open.learnedId)).verdict === 'mismatch' ? 'different' : 'same'
  }
  return stillTheSamePrinter(socketUrl, open?.endpointId, open?.name || 'the printer')
}
