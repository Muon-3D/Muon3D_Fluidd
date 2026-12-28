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
 * and once its styles are in. The first page's own script and styles are
 * fetched along with it, by the address, instead of after the app has run.
 * Progress marks line up with loader.ts's setLoaderProgress.
 */
/**
 * KAN-9641: a tab that had the old build open asks for hashed files the deploy no longer serves. The recovery
 * is plain ES5 text, shared by the inline bootstrap (the entry itself may be what 404s, so no app code can run)
 * and, through window.muonAssetRecovery, by the router's chunk-error handlers; tests evaluate this same text.
 *
 * One guarded recovery: refresh the service workers (short timeout), then reload on a cache-busting `_r` query
 * that is stripped again once the page is up. A sessionStorage stamp allows one reload per 60 s per tab (it expires by itself, nothing clears it sooner); if
 * storage is unusable, or in dev (but for the start itself, startupOnServer), nothing reloads, so it can never loop. muonAssetRecovery returns false at once
 * when it will not reload, else a promise (true once the reload has been issued).
 *
 * KAN-13866: `env.leave` gets the reload last of all, after the worker has had its time, so that a stop pressed meanwhile
 * counts too. The app gives it (asset-recovery.ts); the bootstrap's own `fail` has none, as no stop can run without the app.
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
    var gone = false
    var go = function () {
      try {
        /* It may have waited: the 60 s count from the reload. */
        env.getStorage().setItem(MUON_ASSET_KEY, String(env.now()))
        /* KAN-14243: as text. searchParams would write the whole query afresh, and turn a %20 into a +. */
        var url = new URL(env.location.href)
        var rest = url.search.replace(/([?&])_r=[^&]*(&|$)/, function (all, before, after) { return after ? before : '' })
        env.history.replaceState(env.history.state, '', url.pathname + rest + (rest ? '&' : '?') + '_r=' + now + url.hash)
        env.location.reload()
        gone = true
      } catch (e) {}
    }
    return Promise.resolve(env.leave ? env.leave(go) : go()).then(function () { return gone })
  })
}
function muonStripCacheBust (env) {
  try {
    var url = new URL(env.location.href)
    if (!url.searchParams.has('_r')) return false
    var rest = url.search.replace(/([?&])_r=[^&]*(&|$)/, function (all, before, after) { return after ? before : '' })
    env.history.replaceState(env.history.state, '', url.pathname + rest + url.hash)
    return true
  } catch (e) {
    return false
  }
}
`

/** What a build's page and the page server's have in common: the one recovery, and the words for when it did not help. */
const shared = `${assetRecoverySource}
  var realEnv = function (leave) {
    return { leave: leave, dev: false, now: function () { return Date.now() }, getStorage: function () { return window.sessionStorage }, serviceWorker: navigator.serviceWorker, location: window.location, history: window.history, timeoutMs: 3000 }
  }
  /* The words are index.html's own (.muon-stuck): this only says not to wait for them. */
  function showError () {
    var l = document.getElementById('muon-loader')
    if (l) l.classList.add('muon-loader--failed')
  }
`

const bootstrap = (entry: string, styles: string[], pages: FirstPage[]) => `<script>
(function () {
  ${shared}
  window.muonAssetRecovery = function (leave) { return muonAssetRecovery(realEnv(leave)) }
  muonStripCacheBust(realEnv())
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
  function fail () {
    var r = window.muonAssetRecovery()
    if (r) { r.then(function (ok) { if (!ok) showError() }); return }
    showError()
  }
  var boot = function () {}
  window.muonAppMayStart = new Promise(function (resolve) { boot = resolve })
  window.muonStartFailed = fail
  import(ENTRY).catch(fail)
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
  return {
    name: 'muon-startup',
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
 * KAN-14243: the page server's own start comes again once, as a build's does. There one page is some thousand files, and
 * now and then the browser drops those still on their way; the start then failed for good, on the loading screen.
 * Only the start: a page of the app that fails later says so, as before.
 */
export const startupOnServer = (): Plugin => ({
  name: 'muon-startup-server',
  apply: 'serve',
  transformIndexHtml: html => /src="\/src\/start\.ts/.test(html)
    ? html.replace('</head>', () => `<script>
(function () {
  ${shared}
  muonStripCacheBust(realEnv())
  window.muonStartFailed = function (error) {
    console.error(error)
    var r = muonAssetRecovery(realEnv())
    if (r) r.then(function (ok) { if (!ok) showError() })
    else showError()
  }
})()
</script>
</head>`)
    : html
})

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
const OFFLINE_ROOTS = /^(?:index\.html$|assets\/|fonts\/|img\/|logo_[^/]+\.svg$|favicon\.ico$|editor\.theme\.json$)/

export const isOffline = (url: string) => OFFLINE_ROOTS.test(url) && !MONACO.test(url) && !NEVER.test(url) && !url.endsWith('.map')

export const offlineSet = () => (entries: Array<{ url: string }>) => ({
  manifest: entries.filter(e => isOffline(e.url)),
  warnings: [] as string[]
})
