import Vue from 'vue'

/** KAN-14835. The console owns the shared budget. Keep Auto's one-second
 * tick, repeated failures and reconnects from spending it on the same move. */
export type AddressAnswer = { result: 'asked' } | { result: 'not_now', retry_after: number }

// Only the words of the connection banner change. A stale page remains
// protected and a genuine loss is reported normally after the brief hello.
const reporting = Vue.observable({ until: {} as Record<string, number> })

export function reportingAgain (id: string | null): boolean {
  return !!id && Date.now() < reporting.until[id.toLowerCase()]
}

function expectReport (key: string) {
  const until = Date.now() + 12000
  Vue.set(reporting.until, key, until)
  setTimeout(() => {
    if (reporting.until[key] === until) Vue.delete(reporting.until, key)
  }, 12000)
}

interface Checks {
  attempts: number[];
  pending: boolean;
  done: boolean;
  askAfter: number;
  probeAfter: number;
}

export class AddressChecks {
  private readonly printers = new Map<string, Checks>()

  private readonly send: (id: string) => Promise<AddressAnswer>

  constructor (send: (id: string) => Promise<AddressAnswer>) {
    this.send = send
  }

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
      if (reply.result === 'asked') {
        entry.probeAfter = Date.now() + 60000
        expectReport(key)
      } else if (reply.result === 'not_now' && Number.isFinite(reply.retry_after) && reply.retry_after >= 0) {
        entry.askAfter = Math.max(entry.askAfter, Date.now() + reply.retry_after * 1000)
        entry.done = false
      }
    } catch {
      // 403, older consoles (404) and ambiguous transport failures end this
      // incident without retrying the POST or interfering with local trials.
    } finally { entry.pending = false }
  }
}
