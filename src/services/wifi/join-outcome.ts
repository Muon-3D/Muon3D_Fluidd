/**
 * Joining another network moves the printer off the link this page reaches it
 * on (and, on the hotspot, can move the hotspot's channel), so the answer to
 * POST /wifi/connect often never arrives. No answer is not a failure: ask the
 * printer which network it is on once it can be reached again.
 */

const DROPPED_CODES = new Set(['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'ERR_CANCELED'])

/** The request got no answer from the printer: the link dropped, or a proxy in between gave up. */
export function linkDropped (error: unknown): boolean {
  const e = error as { name?: string, code?: string, message?: string, request?: unknown, response?: { status?: number } } | null
  if (!e || e.name === 'RemoteAuxRefused') return false
  const status = e.response?.status
  if (status !== undefined) return status === 502 || status === 504
  return DROPPED_CODES.has(e.code ?? '') || e.message === 'Network Error' || e.request !== undefined
}

/** What POST /wifi/connect answered: MuonOS says `restored` when the join failed and it went back. */
export function restoredFrom (data: unknown): { previous: string, warning: string } | null {
  const d = data as { status?: string, ssid?: string, warning?: string } | null
  if (d?.status !== 'restored') return null
  return { previous: String(d.ssid ?? ''), warning: String(d.warning ?? '') }
}

export type JoinOutcome = 'joined' | 'failed' | 'unknown'

/** After a dropped join: about 20 s for the link to come back. */
export const JOIN_CHECK_DELAYS_MS = [2000, 3000, 5000, 5000, 5000]

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/**
 * Asks `current` (GET /wifi/current) until the printer answers. `joined` when
 * it is on `ssid`, `failed` when it answers on another network, `unknown`
 * when it never answers (this device is no longer on the printer's network).
 */
export async function confirmJoin (
  ssid: string,
  current: () => Promise<{ ssid?: string | null, in_use?: boolean } | null | undefined>,
  { delays = JOIN_CHECK_DELAYS_MS, wanted = () => true }: { delays?: number[], wanted?: () => boolean } = {}
): Promise<JoinOutcome> {
  let answered = false
  for (const delay of delays) {
    await sleep(delay)
    if (!wanted()) break
    try {
      const network = await current()
      answered = true
      if ((network?.ssid ?? '').trim() === ssid.trim()) return 'joined'
    } catch {
      // Still switching, or out of reach: ask again.
    }
  }
  return answered ? 'failed' : 'unknown'
}
