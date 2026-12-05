const ENDPOINT = '/v1/client-events'
const JSON_TYPE = 'application/json'
const RELEASE = /^[A-Za-z0-9._+-]{1,40}$/

interface LayoutShift extends PerformanceEntry {
  hadRecentInput: boolean
  value: number
}

interface Interaction extends PerformanceEntry {
  interactionId?: number
}

function reportsEnabled (): boolean {
  try {
    return window.localStorage.getItem('muon3d.reports') !== 'off'
  } catch {
    return true
  }
}

export function startVitals (routeTemplate: () => string | undefined): void {
  const version = import.meta.env.VITE_RELEASE
  if (typeof version !== 'string' || !RELEASE.test(version)) return

  let lcp: number | null = null
  let inp: number | null = null
  let cls: number | null = null
  let errors = 0
  let shiftWindowStart = -Infinity
  let lastShift = -Infinity
  let shiftWindowScore = 0
  const finishObservers: Array<() => void> = []

  function observe (
    type: string,
    read: (entries: PerformanceEntry[]) => void,
    options?: { durationThreshold: number }
  ): boolean {
    if (typeof PerformanceObserver === 'undefined' ||
        !PerformanceObserver.supportedEntryTypes?.includes(type)) return false

    const observer = new PerformanceObserver(list => read(list.getEntries()))
    observer.observe({ type, buffered: true, ...options })
    finishObservers.push(() => {
      read(observer.takeRecords())
      observer.disconnect()
    })
    return true
  }

  observe('largest-contentful-paint', entries => {
    const last = entries[entries.length - 1]
    if (last) lcp = Math.min(120000, Math.round(last.startTime))
  })
  observe('event', entries => {
    for (const entry of entries as Interaction[]) {
      if (entry.interactionId) {
        inp = Math.min(60000, Math.max(inp ?? 0, Math.round(entry.duration)))
      }
    }
  }, { durationThreshold: 16 })
  if (observe('layout-shift', entries => {
    for (const entry of entries as LayoutShift[]) {
      if (entry.hadRecentInput) continue
      // CLS is the largest shift score in a session window.
      if (entry.startTime - lastShift >= 1000 || entry.startTime - shiftWindowStart >= 5000) {
        shiftWindowStart = entry.startTime
        shiftWindowScore = 0
      }
      lastShift = entry.startTime
      shiftWindowScore += entry.value
      cls = Math.min(10, Math.max(cls ?? 0, shiftWindowScore))
    }
  })) cls = 0

  function countError () {
    errors = Math.min(100, errors + 1)
  }

  function onVisibilityChange () {
    if (document.visibilityState !== 'hidden') return

    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('error', countError)
    window.removeEventListener('unhandledrejection', countError)
    for (const finish of finishObservers) finish()
    if (!reportsEnabled()) return

    const path = routeTemplate()
    const body = JSON.stringify({
      surface: 'accounts',
      version,
      route_template: path?.startsWith('/') ? path : '/*',
      lcp_ms: lcp,
      inp_ms: inp,
      cls,
      errors
    })

    if (navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: JSON_TYPE }))) return

    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': JSON_TYPE },
      body,
      keepalive: true,
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    }).catch(() => {})
  }

  window.addEventListener('error', countError)
  window.addEventListener('unhandledrejection', countError)
  document.addEventListener('visibilitychange', onVisibilityChange)
}
