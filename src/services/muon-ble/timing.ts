/** KAN-9752. One debug tab per printer. Only durations leave the timer. */
type Phase = 'chooser' | 'gatt' | 'discovery' | 'handshake' | 'firstStatus'
type Sample = Partial<Record<Phase, number>>
const picks = new WeakMap<object, ConnectTiming>()
const links = new WeakMap<object, ConnectTiming>()
const waiting = new Map<string, ConnectTiming>()
const samples: Sample[] = []

function enabled () {
  try {
    return sessionStorage.getItem('muon.ble.timing') === '1'
  } catch {
    return false
  }
}

export function summarize (rows: Sample[]) {
  const phases: Phase[] = ['chooser', 'gatt', 'discovery', 'handshake', 'firstStatus']
  return phases.map(phase => {
    const values = rows.flatMap(row => row[phase] ?? []).sort((a, b) => a - b)
    const n = values.length
    return {
      phase,
      n,
      median: n ? (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2 : null,
      p90: n ? values[Math.ceil(n * 0.9) - 1] : null
    }
  })
}

export class ConnectTiming {
  private start = performance.now()
  private readonly ms: Sample = {}

  static chooser () {
    return enabled() ? new ConnectTiming() : undefined
  }

  picked (device: object) {
    picks.set(device, this)
  }

  static opening (device: object) {
    const pick = picks.get(device)
    picks.delete(device)
    if (!enabled()) return
    // A discovery-only pick must not become part of a much later reconnect.
    return pick && performance.now() - pick.start < 30_000 ? pick : new ConnectTiming()
  }

  begin () {
    this.start = performance.now()
  }

  end (phase: Phase) {
    const now = performance.now()
    this.ms[phase] = (this.ms[phase] ?? 0) + now - this.start
    this.start = now
  }

  linked (link: object) {
    links.set(link, this)
  }

  // A setup probe can give way to a second link for the actual connection.
  static continueAfterProbe (link: object, device: object) {
    const timer = links.get(link)
    if (!timer) return
    links.delete(link)
    timer.end('handshake')
    timer.picked(device)
  }

  static authenticated (link: { closed: Promise<void> }, id: string) {
    const timer = links.get(link)
    if (!timer) return
    links.delete(link)
    timer.end('handshake')
    waiting.set(id, timer)
    link.closed.then(() => {
      if (waiting.get(id) === timer) waiting.delete(id)
    })
  }

  static firstStatus (id: string, carrying: boolean) {
    const timer = waiting.get(id)
    if (!timer || timer.ms.firstStatus !== undefined) return
    timer.end('firstStatus')
    if (carrying) this.confirmRadio(id)
  }

  // The first subscription can beat the existing radio-path check. Keep its
  // arrival time, but never count an unconfirmed path as a Bluetooth sample.
  static confirmRadio (id: string) {
    const timer = waiting.get(id)
    if (timer?.ms.firstStatus === undefined) return
    waiting.delete(id)
    if (!enabled()) return
    samples.push(timer.ms)
    if (samples.length > 10) samples.shift()
    console.info('BLE connect (ms)', timer.ms)
    console.table(summarize(samples))
  }
}
