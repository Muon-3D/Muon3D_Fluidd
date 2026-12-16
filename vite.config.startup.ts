import type { Plugin } from 'vite'

/**
 * The entry must not run before the loader has painted. A module script in
 * the head can execute before the first frame, so the build turns the entry
 * script into a modulepreload and the stylesheets into preloads, and a small
 * inline bootstrap loads them after a frame: first the CSS, then the entry.
 * Progress marks line up with loader.ts's setLoaderProgress.
 */
/**
 * KAN-9641: a tab that had the old build open asks for hashed files the deploy no longer serves. The recovery
 * is plain ES5 text, shared by the inline bootstrap (the entry itself may be what 404s, so no app code can run)
 * and, through window.muonAssetRecovery, by the router's chunk-error handlers; tests evaluate this same text.
 *
 * One guarded recovery: refresh the service workers (short timeout), then reload on a cache-busting `_r` query
 * that is stripped again once the page is up. A sessionStorage stamp allows one reload per 60 s per tab (it expires by itself, nothing clears it sooner); if
 * storage is unusable, or in dev, nothing reloads, so it can never loop. muonAssetRecovery returns false at once
 * when it will not reload, else a promise (true once the reload has been issued).
 */
export const assetRecoverySource = `
var MUON_ASSET_KEY = 'muon.assetReload'
var MUON_ASSET_WINDOW_MS = 60000
function muonAssetRecovery (env) {
  if (env.dev) return false
  var now = env.now()
  try {
    var storage = env.getStorage()
    var last = Number(storage.getItem(MUON_ASSET_KEY))
    if (last && Math.abs(now - last) < MUON_ASSET_WINDOW_MS) return false
    storage.setItem(MUON_ASSET_KEY, String(now))
    if (storage.getItem(MUON_ASSET_KEY) !== String(now)) return false
  } catch (e) {
    return false
  }
  var update = new Promise(function (resolve) {
    try {
      var sw = env.serviceWorker
      if (!sw || !sw.getRegistrations) return resolve()
      sw.getRegistrations().then(function (regs) {
        return Promise.all(regs.map(function (reg) {
          try { return Promise.resolve(reg.update()).catch(function () {}) } catch (e) { return null }
        }))
      }).then(resolve, resolve)
    } catch (e) { resolve() }
  })
  var timeout = new Promise(function (resolve) { setTimeout(resolve, env.timeoutMs || 3000) })
  return Promise.race([update, timeout]).then(function () {
    try {
      var url = new URL(env.location.href)
      url.searchParams.set('_r', String(now))
      env.history.replaceState(env.history.state, '', url.pathname + url.search + url.hash)
      env.location.reload()
      return true
    } catch (e) {
      return false
    }
  })
}
function muonStripCacheBust (env) {
  try {
    var url = new URL(env.location.href)
    if (!url.searchParams.has('_r')) return false
    url.searchParams.delete('_r')
    env.history.replaceState(env.history.state, '', url.pathname + url.search + url.hash)
    return true
  } catch (e) {
    return false
  }
}
`

// Keep release-specific URLs outside the script text so the nginx CSP hash
// survives asset name changes. Read them synchronously before the first paint.
const bootstrap = (entry: string, styles: string[]) => `<script data-assets="${encodeURIComponent(JSON.stringify({ entry, styles }))}">
(function () {
  ${assetRecoverySource}
  var realEnv = function () {
    return { dev: false, now: function () { return Date.now() }, getStorage: function () { return window.sessionStorage }, serviceWorker: navigator.serviceWorker, location: window.location, history: window.history, timeoutMs: 3000 }
  }
  window.muonAssetRecovery = function () { return muonAssetRecovery(realEnv()) }
  muonStripCacheBust(realEnv())
  var assets = JSON.parse(decodeURIComponent(document.currentScript.dataset.assets))
  var ENTRY = assets.entry
  var CSS = assets.styles
  function progress (p) {
    var l = document.getElementById('muon-loader')
    if (l) l.style.setProperty('--muon-loader-progress', p)
  }
  function showError () {
    var e = document.querySelector('#muon-loader .muon-loader__error')
    if (e) e.hidden = false
  }
  function fail () {
    var r = window.muonAssetRecovery()
    if (r) { r.then(function (ok) { if (!ok) showError() }); return }
    showError()
  }
  function boot () {
    import(ENTRY).catch(fail)
  }
  var went = false
  function go () {
    if (went) return
    went = true
    progress(0.15)
    if (!CSS.length) { progress(0.5); boot(); return }
    var done = 0
    CSS.forEach(function (href) {
      var l = document.createElement('link')
      l.rel = 'stylesheet'
      l.crossOrigin = 'anonymous'
      var next = function () {
        if (++done === CSS.length) { progress(0.5); boot() }
      }
      l.onload = next
      l.onerror = next
      l.href = href
      document.head.appendChild(l)
    })
  }
  /* rAF is no proof a frame was presented; the first real paint is. */
  var observing = false
  try {
    new PerformanceObserver(function (list) {
      var entries = list.getEntries()
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].name === 'first-paint' || entries[i].name === 'first-contentful-paint') { go(); return }
      }
    }).observe({ type: 'paint', buffered: true })
    observing = true
  } catch (e) {}
  if (!observing) requestAnimationFrame(function () { setTimeout(go, 0) })
  setTimeout(go, 300)
})()
</script>`

const vitePluginStartup = (): Plugin => {
  return {
    name: 'muon-startup',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler (html) {
        const entries: string[] = []
        const styles: string[] = []

        html = html.replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/g, (_m, src) => {
          entries.push(src)
          return `<link rel="modulepreload" crossorigin href="${src}">`
        })
        html = html.replace(/<link rel="stylesheet" crossorigin href="([^"]+)">/g, (_m, href) => {
          styles.push(href)
          return `<link rel="preload" as="style" crossorigin href="${href}">`
        })

        return html.replace('</body>', `${bootstrap(entries[0] ?? '', styles)}\n</body>`)
      }
    }
  }
}

export default vitePluginStartup

/**
 * What the service worker precaches (KAN-5101, over KAN-525's shell-only
 * set). KAN-525 kept the install to the app shell; the lazy chunks, the viewer,
 * the M1 model, its decoders and the images were left to a runtime cache that
 * only fills on first use, so a laptop that goes offline after one visit found
 * the pages half drawn: unstyled, with no model (Jack, 19 Nov, Army demo).
 *
 * Now the whole app is the offline set: every script, stylesheet, font,
 * image, wasm, the M1 .glb and the draco decoder it loads. What is left out is
 * what the app does not need to draw a page offline: the Monaco code editor
 * (about 8 MB, config editing only; it stays a runtime cache), the printed
 * licence texts, and the version probes (release_info.json, build-info.json,
 * which must always come from the network) and config.json (its own
 * stale-while-revalidate rule in sw.ts).
 *
 * The cost is paid in the background: the worker is registered after the first
 * paint, in idle time (RegisterServiceWorker.vue), so no first load waits for it.
 */
const MONACO = /^(?:monacoeditorwork\/|assets\/(?:setupMonaco|onigasm|codicon|jsonMode|cssMode|htmlMode|tsMode))/
const NEVER = /^(?:licenses\/|LICENSE|licences\.html|robots\.txt|build-info\.json|release_info\.json|config\.json|manifest\.webmanifest|sw\.js)/
const OFFLINE_ROOTS = /^(?:index\.html$|assets\/|fonts\/|draco\/|img\/|logo_[^/]+\.svg$|favicon\.ico$|editor\.theme\.json$)/

export const isOffline = (url: string) => OFFLINE_ROOTS.test(url) && !MONACO.test(url) && !NEVER.test(url) && !url.endsWith('.map')

export const offlineSet = () => (entries: Array<{ url: string }>) => ({
  manifest: entries.filter(e => isOffline(e.url)),
  warnings: [] as string[]
})
