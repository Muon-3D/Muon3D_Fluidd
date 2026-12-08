/**
 * MuonOS's Aux API holds at most four nmcli calls at once and refuses the
 * next with 409 rather than queueing it (nmcli_gate.py). A refused scan is
 * "busy", not "failed": ask again after a short wait.
 */
export const SCAN_BUSY_DELAYS_MS = [1000, 2000, 4000]

export function isBusy (error: unknown): boolean {
  return (error as { response?: { status?: number } } | null)?.response?.status === 409
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/**
 * Runs `call`, and again after each delay while the printer answers 409.
 * Stops early when `wanted` turns false (the card went away). Throws the
 * last error once the delays run out, or any other error at once.
 */
export async function retryWhileBusy<T> (
  call: () => Promise<T>,
  { delays = SCAN_BUSY_DELAYS_MS, wanted = () => true }: { delays?: number[], wanted?: () => boolean } = {}
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call()
    } catch (error) {
      if (!isBusy(error) || attempt >= delays.length || !wanted()) throw error
      await sleep(delays[attempt])
      if (!wanted()) throw error
    }
  }
}
