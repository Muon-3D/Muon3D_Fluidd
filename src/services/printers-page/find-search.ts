const SCAN_MS = 12_000
const SECOND_MS = 1000
const RELATIVE_UPDATE_MS = 5 * SECOND_MS

export interface FindResult<T> {
  key: string
  name: string
  route: 'network' | 'bluetooth'
  entry: T
}

export interface FindState<T> {
  phase: 'scan' | 'none' | 'found'
  offline: boolean
  elapsed: number
  relative: string
  results: Array<FindResult<T> & { relative: string }>
}

type Source<T> = (receive: (result: FindResult<T>) => void) => () => void

interface SearchOptions<T> {
  online: () => boolean
  saved: (result: FindResult<T>) => boolean
  network: Source<T>
  nearby: Source<T>
  changed: (state: FindState<T>) => void
}

function ago (seconds: number): string {
  if (seconds < 5) return 'just now'
  if (seconds < 60) return `${seconds} s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  return `${Math.floor(minutes / 60)} h ago`
}

export function createFindSearch<T> ({ online, saved, network, nearby, changed }: SearchOptions<T>) {
  let stopCurrent: (() => void) | undefined

  function stop () {
    stopCurrent?.()
    stopCurrent = undefined
  }

  function start () {
    stop()
    const started = Date.now()
    const offline = !online()
    const answers = new Map<string, { result: FindResult<T>, received: number }>()
    const cleanups: Array<() => void> = []
    let active = true
    let timer: ReturnType<typeof setTimeout>

    function publish () {
      const now = Date.now()
      const elapsed = Math.floor((now - started) / SECOND_MS)
      const results = Array.from(answers.values())
        .filter(({ result }) => !saved(result))
        .map(({ result, received }) => ({ ...result, relative: ago(Math.floor((now - received) / SECOND_MS)) }))
      const phase = results.length ? 'found' : now - started < SCAN_MS ? 'scan' : 'none'
      changed({ phase, offline, elapsed, relative: ago(elapsed), results })
    }

    function schedule (delay: number) {
      timer = setTimeout(() => {
        publish()
        schedule(Date.now() - started < SCAN_MS ? SECOND_MS : RELATIVE_UPDATE_MS)
      }, delay)
    }

    function receive (result: FindResult<T>) {
      if (!active || saved(result)) return
      const previous = answers.get(result.key)
      // Directory updates can replace an entry with the same printer; keep the first sighting time.
      answers.set(result.key, { result, received: previous?.received ?? Date.now() })
      publish()
    }

    stopCurrent = () => {
      active = false
      clearTimeout(timer)
      for (const cleanup of cleanups) cleanup()
    }
    publish()
    schedule(SECOND_MS)
    if (!offline) cleanups.push(network(receive))
    cleanups.push(nearby(receive))
  }

  return { start, stop }
}
