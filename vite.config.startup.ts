import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { liteViews } from './src/components/muon-setup/lite'
import type { Plugin } from 'vite'
import type { OutputBundle, OutputChunk } from 'rollup'

/**
 * The app must not run before the loader has painted. A module script in
 * the head can execute before the first frame, so the build turns the scripts
 * into modulepreloads and the stylesheets into preloads, and a small inline
 * bootstrap starts them.
 *
 * KAN-13770: the entry (src/start.ts) is small and runs at once: it asks the
 * network what the app will need to know. The app itself (src/main.ts, many
 * times its size) is fetched beside it from the first byte of the page, and
 * the entry imports it when `muonAppMayStart` settles: after the first frame,
 * and once its styles have settled. The first page's own script and styles are
 * fetched along with it, by the address, instead of after the app has run.
 * Progress marks line up with loader.ts's setLoaderProgress.
 */
/**
 * KAN-9641: a tab that had the old build open asks for hashed files the deploy no longer serves. The recovery
 * is plain ES5 text, shared by the inline bootstrap (the entry itself may be what 404s, so no app code can run)
 * and, through window.muonAssetRecovery, by the router's chunk-error handlers; tests evaluate this same text.
 *
 * One guarded recovery: refresh the service workers (short timeout), then reload on a cache-busting `_r` query
 * that is stripped again once the page is up. The tab must both reach handoff and wait out the 60 s stamp before
 * another reload. If storage is unusable, or in dev, nothing reloads. muonAssetRecovery returns false at once
 * when it will not reload, else a promise (true once the reload has been issued).
 *
 * KAN-13866: `env.leave` gets the reload last of all, after the worker has had its time, so that a stop pressed meanwhile
 * counts too. main.ts installs the same guard for bootstrap recovery as soon as app code can act.
 */
export const assetRecoverySource = `
var MUON_ASSET_KEY = 'muon.assetReload'
var MUON_STARTUP_KEY = 'muon.startupReload'
var MUON_ASSET_WINDOW_MS = 60000
/* A download or Stay can leave this page here after beforeunload. A page in the back-forward cache waits for pageshow. */
var MUON_LEAVE_MS = 5000
var muonLeavingUntil = 0
var muonPageHidden = false
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('beforeunload', function () { muonLeavingUntil = Date.now() + MUON_LEAVE_MS })
  window.addEventListener('pagehide', function () { muonPageHidden = true })
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) { muonPageHidden = false; muonLeavingUntil = 0 }
  })
}
function muonAssetRecovery (env) {
  function wanted () {
    return !muonPageHidden && Date.now() >= muonLeavingUntil && (!env.wanted || env.wanted())
  }
  if (env.dev || !wanted()) return false
  var now = env.now()
  try {
    var storage = env.getStorage()
    if (storage.getItem(MUON_STARTUP_KEY)) return false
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
    var gone = false
    var go = function () {
      try {
        if (!wanted()) return
        /* It may have waited: the 60 s count from the reload. */
        var tab = env.getStorage()
        tab.setItem(MUON_ASSET_KEY, String(env.now()))
        /* A clean URL or a slow manual retry must not buy another automatic reload. */
        tab.setItem(MUON_STARTUP_KEY, '1')
        if (tab.getItem(MUON_STARTUP_KEY) !== '1') return
        var url = new URL(env.location.href)
        url.searchParams.set('_r', String(now))
        env.history.replaceState(env.history.state, '', url.pathname + url.search + url.hash)
        env.location.reload()
        gone = true
        if (env.reloaded) env.reloaded()
      } catch (e) {}
    }
    return Promise.resolve(env.leave ? env.leave(go, wanted) : go()).then(function () {
      try {
        if (!gone && storage.getItem(MUON_ASSET_KEY) === String(now)) storage.removeItem(MUON_ASSET_KEY)
      } catch (e) {}
      return gone
    })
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

const bootstrap = (entry: string, styles: string[], pages: FirstPage[]) => `<script>
(function () {
  ${assetRecoverySource}
  var realEnv = function (leave) {
    var worker
    try { worker = navigator.serviceWorker } catch (e) {}
    return { leave: leave, dev: false, now: function () { return Date.now() }, getStorage: function () { return window.sessionStorage }, serviceWorker: worker, location: window.location, history: window.history, timeoutMs: 3000 }
  }
  /* Late main can install the router's preloadError listener before throwing.
     With a loader, only fail() may recover until the handoff to Vue. Keep the
     hook present so the router cannot fall back to its old reload path. */
  var mounted = false
  var startupReloadIssued = false
  window.muonAssetRecovery = function (leave) {
    if (startupReloadIssued || (loader && !mounted)) return false
    return muonAssetRecovery(realEnv(leave))
  }
  /* A second stalled load can outlast the 60 s stamp. Remember how this document arrived. */
  var recovered = muonStripCacheBust(realEnv())
  var ENTRY = ${JSON.stringify(entry)}
  var CSS = ${JSON.stringify(styles)}
  var PAGES = ${JSON.stringify(pages)}
  for (var i = 0; i < PAGES.length; i++) {
    if (!new RegExp(PAGES[i].path).test(location.pathname) || !new RegExp(PAGES[i].host).test(location.hostname)) continue
    PAGES[i].files.forEach(function (href) {
      var l = document.createElement('link')
      var css = /\\.css$/.test(href)
      l.rel = css ? 'preload' : 'modulepreload'
      if (css) l.as = 'style'
      l.crossOrigin = 'anonymous'
      l.href = href
      document.head.appendChild(l)
    })
    break
  }
  function progress (p) {
    var l = document.getElementById('muon-loader')
    if (l) l.style.setProperty('--muon-loader-progress', p)
  }
  /* The words are index.html's own (.muon-stuck): this only says not to wait for them. */
  function showError () {
    var l = document.getElementById('muon-loader')
    if (l) l.classList.add('muon-loader--failed')
  }
  var root = document.getElementById('app')
  var loader = document.getElementById('muon-loader')
  /* Offering a retry does not cancel an import. Only handoff, exhausted
     init or an issued reload closes this document to the arriving app. */
  var waiting = true
  /* The entry scrubs a sign-in return before main can use it. Remember only
     that fact, so an automatic reload cannot discard the pending exchange. */
  function signInReturn () {
    var query = new URL(window.location.href).searchParams
    return query.has('state') && query.has('code')
  }
  var returning = loader && signInReturn()
  var attempted = false
  var resumed = false
  var watchdog
  /* Native imports and preloads expose completion, not byte events. The largest
     raw module takes ~55 s at 256 kbit/s. Count silence between real milestones. */
  function advance () {
    if (!pending()) return
    if (attempted) { resumed = true; return }
    clearTimeout(watchdog)
    watchdog = setTimeout(function () { fail(true) }, 60000)
  }
  function ownsPage () {
    return window.muonStartup === startup && root && root === document.getElementById('app') &&
      loader && loader === document.getElementById('muon-loader')
  }
  /* Only recovery waits out beforeunload. A one-shot import or sheet cannot wait. */
  function pending () { return !!(waiting && !muonPageHidden && ownsPage()) }
  /* The advice and retry link are siblings of the loader. Observe the whole
     document through the worker/leave wait. Never handle the press itself. */
  /* The loader can paint while the last part of the HTML is still in flight. */
  var pressed = !!(navigator.userActivation && navigator.userActivation.hasBeenActive)
  var inputs = ['pointerdown', 'touchstart', 'mousedown', 'keydown', 'click']
  function onPress () { pressed = true; stopListening() }
  function stopListening () {
    inputs.forEach(function (type) { document.removeEventListener(type, onPress, true) })
  }
  /* A cached startup can still succeed offline. Only a reload needs a connection. */
  var notice = document.querySelector('.muon-stuck__offline')
  function networkChanged () {
    if (notice && ownsPage()) notice.hidden = navigator.onLine !== false
  }
  function finish () {
    if (!pending()) return false
    waiting = false
    clearTimeout(watchdog)
    return true
  }
  var startup = window.muonStartup = {
    pending: pending,
    progress: advance,
    mount: function () {
      if (!finish()) return false
      mounted = true
      if (attempted) {
        loader.classList.remove('muon-loader--failed')
        var guidance = document.querySelector('.muon-stuck')
        if (guidance) guidance.remove()
      }
      try { window.sessionStorage.removeItem(MUON_STARTUP_KEY) } catch (e) {}
      stopListening()
      if (notice) {
        window.removeEventListener('offline', networkChanged)
        window.removeEventListener('online', networkChanged)
        notice.hidden = true
      }
      return true
    },
    giveUp: function () { if (finish()) manual() }
  }
  function manual () {
    stopListening()
    networkChanged()
    if (ownsPage()) showError()
  }
  function fail (idle) {
    if (!pending() || attempted) return
    attempted = true
    clearTimeout(watchdog)
    if (recovered || returning || pressed) { manual(); return }
    var href = window.location.href
    var env = realEnv(function (go, wanted) {
      /* Look up the guard after the worker wait, even if main arrived late. */
      return startup.leave ? startup.leave(go, wanted) : go()
    })
    /* A real milestone during the worker or departure wait ends the silence.
       A rejected import still needs recovery. */
    env.wanted = function () {
      return pending() && !(idle === true && resumed) && !pressed && navigator.onLine !== false && href === window.location.href
    }
    env.reloaded = function () {
      startupReloadIssued = true
      waiting = false
      /* reload() can return without leaving. Allow late work after the same
         grace period, with manual retry for a missed import. Keep attempted set. */
      var retry = setTimeout(function () {
        if (muonPageHidden || !ownsPage()) return
        waiting = true
        manual()
      }, MUON_LEAVE_MS)
      window.addEventListener('pagehide', function () { clearTimeout(retry) }, { once: true })
    }
    var r = muonAssetRecovery(env)
    if (r) { r.then(function (ok) { if (!ok && pending()) manual() }); return }
    manual()
  }
  if (pending()) inputs.forEach(function (type) { document.addEventListener(type, onPress, { capture: true, passive: true }) })
  if (notice && pending()) {
    window.addEventListener('offline', networkChanged)
    window.addEventListener('online', networkChanged)
    networkChanged()
  }
  advance()
  /* The head now includes exactly the hints for this page. Ignore subsequent
     background activity, including API retries and the loader animations. */
  var hints = document.head.querySelectorAll('link[rel="modulepreload"], link[rel="preload"]')
  for (var j = 0; j < hints.length; j++) hints[j].addEventListener('load', advance, { once: true })
  if (window.__muonHostConfig) window.__muonHostConfig.then(function (config) { if (config) advance() })
  var boot = function () {}
  window.muonAppMayStart = new Promise(function (resolve) { boot = resolve })
  window.muonStartFailed = fail
  import(ENTRY).then(advance, fail)
  var went = false
  function go () {
    if (went || !pending()) return
    went = true
    progress(0.15)
    if (!CSS.length) { progress(0.5); boot(); return }
    var done = 0
    CSS.forEach(function (href) {
      var l = document.createElement('link')
      l.rel = 'stylesheet'
      l.crossOrigin = 'anonymous'
      var next = function () {
        l.onload = l.onerror = null
        advance()
        if (pending() && ++done === CSS.length) { progress(0.5); boot() }
      }
      /* Wait for the sheet, but a definite error must not keep the app away. */
      l.onload = l.onerror = next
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

/** What an address needs beyond the app: `path` and `host` are regular expressions for it, `files` what its page loads. */
interface FirstPage { path: string, host: string, files: string[] }

/** The app, and the pages worth fetching before the app has run: the list of printers, and a printer's own page. */
const APP = 'src/main.ts'
const FIRST_PAGES: Array<{ path: string, host: string, modules: string[] }> = [
  // The hosted Control only: at a printer's own address the root becomes that printer's page (idle.ts, fetchFirstPage).
  { path: '^/$', host: '(^|\\.)muon3d\\.com$', modules: ['src/views/Printers.vue', 'src/components/printers/HomeCard.vue', 'src/components/layout/SuiteSelector.vue'] },
  { path: '^/([a-z0-9][a-z0-9-]*-[a-z0-9]{4}/?)?$', host: '', modules: ['src/components/foreign/OverviewRoute.vue', 'src/views/Overview.vue'] }
]

/**
 * What must be there as soon as the app runs, and never in a file that is fetched later or could be missing (KAN-13865): the
 * stop's button, menus, key and answer, Pause and Stop print with their question, and what the printer itself asks.
 */
export const IN_THE_FIRST_FILE = [
  'src/App.vue', // the stop's key
  'src/services/control/emergency-stop.ts',
  'src/services/control/stop-ways.ts',
  'src/directives/stop-press.ts',
  'src/directives/stop-on-landing.ts',
  'src/components/layout/HeaderStop.vue',
  'src/components/layout/StopMenu.vue',
  'src/components/layout/StopOctagon.vue',
  'src/components/layout/StopNotice.vue',
  'src/components/layout/AppPageTitle.vue',
  'src/components/overview/OverviewActions.vue',
  'src/components/control/ControlActions.vue',
  'src/components/ui/M3Confirm.vue',
  'src/components/muon-cloud/NoticesBell.vue',
  'src/components/muon-cloud/CloudAccountMenu.vue', // signed out on a phone, its menu starts with the stop
  'src/components/share/NearbyStop.vue', // on the screen that says it is connecting
  'src/components/common/ActionCommandPromptDialog.vue'
]

/** Those of `modules` that are not in the app's own files: the chunk that holds it, and what that imports statically. */
export function missingFromFirst (bundle: OutputBundle, modules = IN_THE_FIRST_FILE): string[] {
  const first = new Set(filesOf(bundle, APP))
  const there = Object.values(bundle)
    .filter((c): c is OutputChunk => c.type === 'chunk' && first.has(`/${c.fileName}`))
    .flatMap(c => Object.keys(c.modules).map(id => id.split('?')[0].replace(/\\/g, '/')))
  return modules.filter(module => !there.some(id => id.endsWith(`/${module}`)))
}

/** The chunk that holds a module, and everything it imports statically: scripts first, then their styles. */
function filesOf (bundle: OutputBundle, module: string): string[] {
  // Not by `facadeModuleId`: a chunk that others import from as well has none.
  const start = Object.values(bundle).find((c): c is OutputChunk => c.type === 'chunk' &&
    Object.keys(c.modules).some(id => id.split('?')[0].replace(/\\/g, '/').endsWith(`/${module}`)))
  if (!start) throw new Error(`muon-startup: no chunk holds ${module}`)
  const scripts = new Set<string>()
  const styles = new Set<string>()
  const queue = [start]
  while (queue.length) {
    const chunk = queue.shift()!
    if (scripts.has(chunk.fileName)) continue
    scripts.add(chunk.fileName)
    chunk.viteMetadata?.importedCss.forEach(css => styles.add(css))
    for (const file of chunk.imports) {
      const next = bundle[file]
      if (next?.type === 'chunk') queue.push(next)
    }
  }
  return [...scripts, ...styles].map(file => `/${file}`)
}

const vitePluginStartup = (): Plugin => {
  const printer = process.env.PRINTER_ZIP_VERIFY === '1'
  return {
    name: 'muon-startup',
    config () {
      // The page opened via the printer's code has two independent CSS backgrounds.
      const alias = printer
        ? ['find', 'hot'].map(view => ({
            find: `../assets/m1/${view}.avif`,
            replacement: resolve(__dirname, `src/assets/setup/lite-${view === 'hot' ? 'knob' : 'find'}.avif?no-inline`)
          }))
        : []
      return { define: { 'import.meta.env.PRINTER_ZIP': printer }, resolve: { alias } }
    },
    // Vite can emit URLs in an eager glob even when it discards the importing chunk.
    load (id) {
      if (id.endsWith('/muon-setup/setup-media.ts')) {
        if (!printer) {
          return `export const urls = import.meta.glob(['/src/assets/setup/*.{avif,mp4}', '!/src/assets/setup/lite-*'], {
            eager: true, query: '?url', import: 'default'
          })`
        }
        return `export const urls = import.meta.glob('/src/assets/setup/lite-*.avif', {
          eager: true, query: '?url&no-inline', import: 'default'
        })`
      }
      if (printer && id.endsWith('/assets/setup/meta.json')) {
        const { still } = JSON.parse(readFileSync(id, 'utf8'))
        const entries = [...new Set(Object.values(liteViews))].map(view => {
          const { quad, knob, box, ring, hidden } = still[view]
          return [view, { quad, knob, box, ...(view === 'join' && { ring, hidden }) }]
        })
        return JSON.stringify({ still: Object.fromEntries(entries) })
      }
    },
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler (html, { bundle }) {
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

        // The app's own files, which the entry only imports later: fetched from the start all the same.
        const there = new Set([...html.matchAll(/<link [^>]*href="([^"]+)"/g)].map(m => m[1]))
        const app = bundle ? filesOf(bundle, APP) : []
        const late = bundle ? missingFromFirst(bundle) : []
        if (late.length) throw new Error(`muon-startup: these must be in the first file, and are not (KAN-13865): ${late.join(', ')}`)
        const early = app.filter(file => !there.has(file)).map(file => {
          if (!file.endsWith('.css')) return `<link rel="modulepreload" crossorigin href="${file}">`
          styles.push(file)
          return `<link rel="preload" as="style" crossorigin href="${file}">`
        })
        html = html.replace('</head>', `${early.map(tag => `    ${tag}\n`).join('')}  </head>`)

        const known = new Set([...there, ...app])
        const pages = bundle
          ? FIRST_PAGES.map(({ path, host, modules }) => ({ path, host, files: [...new Set(modules.flatMap(m => filesOf(bundle, m)))].filter(file => !known.has(file)) }))
          : []

        return html.replace('</body>', `${bootstrap(entries[0] ?? '', styles, pages)}\n</body>`)
      }
    }
  }
}

export default vitePluginStartup

/**
 * What the service worker precaches (KAN-5101, over KAN-525's shell-only
 * set). KAN-525 kept the install to the app shell; the lazy chunks, the viewer,
 * the M1 model and the images were left to a runtime cache that
 * only fills on first use, so a laptop that goes offline after one visit found
 * the pages half drawn: unstyled, with no model (Jack, 19 Nov, Army demo).
 *
 * Now the whole app is the offline set: every script, stylesheet, font,
 * image, wasm and the M1's model. What is left out is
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
// The pictures on the cards of All printers are fetched when the cards show them, and stay in the runtime cache then.
const WHEN_SHOWN = /^assets\/print-cards-/
const OFFLINE_ROOTS = /^(?:index\.html$|assets\/|fonts\/|img\/|logo_[^/]+\.svg$|favicon\.ico$|editor\.theme\.json$)/

export const isOffline = (url: string) => OFFLINE_ROOTS.test(url) && !MONACO.test(url) && !NEVER.test(url) && !WHEN_SHOWN.test(url) && !url.endsWith('.map')

export const offlineSet = () => (entries: Array<{ url: string }>) => ({
  manifest: entries.filter(e => isOffline(e.url)),
  warnings: [] as string[]
})
