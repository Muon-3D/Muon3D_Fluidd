/** KAN-14835. The console owns the shared budget. Keep Auto's one-second
 * tick, repeated failures and reconnects from spending it on the same move. */
export type AddressAnswer = { result: 'asked' } | { result: 'not_now', retry_after: number }

interface Checks {
  attempts: number[];
  pending: boolean;
  done: boolean;
  askAfter: number;
  probeAfter: number;
}

export class AddressChecks {
  private readonly printers = new Map<string, Checks>()

  constructor (private readonly send: (id: string) => Promise<AddressAnswer>) {}

  waiting (id: string): boolean {
    const entry = this.printers.get(id.toLowerCase())
    return !!entry && (entry.pending || Date.now() < entry.probeAfter)
  }

  answered (id: string) {
    const entry = this.printers.get(id.toLowerCase())
    if (entry) entry.done = false
  }

  async failed (id: string, role?: 'operator' | 'viewer') {
    const key = id.toLowerCase()
    const now = Date.now()
    const entry: Checks = this.printers.get(key) ?? { attempts: [], pending: false, done: false, askAfter: 0, probeAfter: 0 }
    if (entry.done || entry.pending || now < entry.askAfter) return
    entry.attempts = entry.attempts.filter(at => now - at < 3600000)
    // The account API represents an owner as an operator.
    if (entry.attempts.length >= (role === 'operator' ? 3 : 2)) return
    this.printers.set(key, entry)
    entry.pending = entry.done = true
    entry.attempts.push(now)
    entry.askAfter = now + 120000
    try {
      const reply = await this.send(key)
      if (reply.result === 'asked') entry.probeAfter = Date.now() + 60000
      else if (reply.result === 'not_now' && Number.isFinite(reply.retry_after) && reply.retry_after >= 0) {
        entry.askAfter = Math.max(entry.askAfter, Date.now() + reply.retry_after * 1000)
        entry.done = false
      }
    } catch {
      // 403, older consoles (404) and ambiguous transport failures end this
      // incident without retrying the POST or interfering with local trials.
    } finally { entry.pending = false }
  }
}
