export type ThemeMode = 'light' | 'dark' | 'auto'
export type ResolvedTheme = 'light' | 'dark'

const STORAGE_KEY = 'muon3d.theme'

const PRIMARY_BASE: Record<ResolvedTheme, string> = {
  dark: '#80D6D1',
  light: '#2E8580'
}

let activeMediaQuery: MediaQueryList | null = null
let activeMediaListener: ((event: MediaQueryListEvent) => void) | null = null

export function readTheme (): ThemeMode {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'auto') {
      return stored
    }
  } catch {
    // Storage may be unavailable in private browsing or restricted contexts.
  }
  return 'dark'
}

function applyResolvedTheme (resolved: ResolvedTheme): ResolvedTheme {
  const html = document.documentElement
  html.dataset.theme = resolved
  html.dataset.m3dStyle = 'glass'
  html.style.setProperty('--v-primary-base', PRIMARY_BASE[resolved])

  const body = document.body
  if (body) {
    body.classList.add('v-application')
    body.classList.remove('theme--light', 'theme--dark')
    body.classList.add(`theme--${resolved}`)
  }

  return resolved
}

function clearMediaListener (): void {
  if (activeMediaQuery && activeMediaListener) {
    activeMediaQuery.removeEventListener?.('change', activeMediaListener)
  }
  activeMediaQuery = null
  activeMediaListener = null
}

export function applyTheme (mode: ThemeMode): ResolvedTheme {
  clearMediaListener()

  if (mode === 'auto') {
    const mql = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null
    const resolved: ResolvedTheme = mql ? (mql.matches ? 'dark' : 'light') : 'dark'
    applyResolvedTheme(resolved)

    if (mql) {
      activeMediaQuery = mql
      activeMediaListener = (event: MediaQueryListEvent) => {
        applyResolvedTheme(event.matches ? 'dark' : 'light')
      }
      mql.addEventListener?.('change', activeMediaListener)
    }

    return resolved
  }

  return applyResolvedTheme(mode)
}
