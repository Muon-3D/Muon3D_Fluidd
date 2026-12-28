// Classic head script. Resolve the look before any stylesheet or application runs.
;(function (w, d) {
  if (w.muonTheme) return
  const root = d.documentElement
  const key = 'muon3d.theme'
  const cookie = '__Secure-muon3d-theme'
  const shared = location.protocol === 'https:' && /^(?:(?:app|control|accounts|library|design|slicer|admin|fleet|observe|www)\.)?muon3d\.com$/.test(location.hostname)
  const valid = v => ['light', 'dark', 'auto'].includes(v)
  const listeners = new Set()
  const icon = d.createElement('link')
  const tint = d.querySelector('meta[name=theme-color]') || d.createElement('meta')
  tint.name = 'theme-color'
  icon.rel = 'icon'
  icon.type = 'image/svg+xml'
  icon.sizes = 'any'
  const base = new URL(d.currentScript?.src || '/img/muon/v1/', location.href)
  let mode, resolved, media

  function readCookie () {
    if (!shared) return
    try {
      for (const part of d.cookie.split(/;\s*/)) {
        if (part.startsWith(cookie + '=')) {
          const value = part.slice(cookie.length + 1)
          if (valid(value)) return value
        }
      }
    } catch {}
  }

  function local (first) {
    try {
      for (const k of [key, 'muon3d-cad:theme', 'muon-admin-theme', 'muon-observe-theme', 'fleet-console-theme']) {
        const value = w.localStorage.getItem(k)
        if (valid(value)) return value
      }
      // The old Slicer stored its preference with a project. Only read it on
      // that site, once, when there is no choice anywhere in the suite.
      if (first && location.hostname === 'slicer.muon3d.com') {
        const prior = JSON.parse(w.localStorage.getItem('muon3d-web-slicer'))?.state?.themePreference
        if (prior === 'system') return 'auto'
        if (valid(prior)) return prior
      }
    } catch {}
  }

  function save (value) {
    if (shared) {
      try { d.cookie = cookie + '=' + value + '; Domain=muon3d.com; Path=/; Max-Age=31536000; Secure; SameSite=Lax' } catch {}
    }
    try { w.localStorage.setItem(key, value) } catch {}
  }

  function system () { if (mode === 'auto') paint(mode) }

  function paint (choice) {
    if (!valid(choice)) return
    if (choice !== mode) {
      media?.removeEventListener?.('change', system)
      media = null
      if (choice === 'auto') {
        try {
          media = w.matchMedia('(prefers-color-scheme: dark)')
          media.addEventListener?.('change', system)
        } catch {}
      }
    }
    const value = choice === 'auto' ? (media?.matches === false ? 'light' : 'dark') : choice
    if (mode === choice && resolved === value) return
    mode = choice
    resolved = value
    root.dataset.theme = root.dataset.muonTheme = value
    root.style.colorScheme = value
    icon.href = new URL(value + '.svg', base).href
    tint.content = value === 'dark' ? '#141414' : '#f2f2f7'
    if (!icon.isConnected) d.head.append(icon, tint)
    for (const listener of listeners) listener(mode, resolved)
  }

  const stored = readCookie()
  const prior = stored || local(true)
  if (!stored && prior) save(prior)
  let chosen = !!prior
  let seen = prior
  function refresh () {
    const current = readCookie() || local()
    if (current && current !== seen) {
      seen = current
      chosen = true
      paint(current)
    }
  }

  w.muonTheme = {
    tint,
    get mode () { return mode },
    get resolved () { return resolved },
    get chosen () { return chosen },
    set (next) {
      if (!valid(next)) return
      chosen = true
      save(next)
      // A read-only store may keep an old value. Only a change supersedes this tab.
      seen = readCookie() || local()
      paint(next)
    },
    subscribe (fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    }
  }
  paint(prior || 'dark')
  w.addEventListener('pageshow', refresh)
  w.addEventListener('focus', refresh)
  w.addEventListener('storage', e => { if (e.key === key) refresh() })
  d.addEventListener('visibilitychange', () => { if (!d.hidden) refresh() })
  if (shared) {
    try { w.cookieStore?.addEventListener('change', e => { if (e.changed.some(c => c.name === cookie)) refresh() }) } catch {}
  }
})(window, document)
