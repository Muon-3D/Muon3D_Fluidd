// KAN-10103 diagnostic: reproduces LAN-sweep socket-pool stalls against a loopback server and counts stalls in Chromium's net log.
// Usage: node tools/diagnose-lan-socket-pool.cjs [mode] [path-to-discovery.ts]. See PR #814 for the write-up.
const http = require('node:http'),
  { chromium } = require('playwright'),
  esbuild = require('esbuild')
const fs = require('node:fs')
const path = require('node:path')
const mode = process.argv[2] || 'stream'
if (!['stream', 'complete', 'silent'].includes(mode)) throw Error('Use stream, complete or silent')
const dir = fs.mkdtempSync(path.resolve('.kan-10103-'))
const log = path.join(dir, 'net.json')
// Substitute only the app dependencies. Keep the sweep, timers and transport lifecycle.
;(async () => {
  const code = (
    await esbuild.build({
      stdin: {
        contents: fs.readFileSync(process.argv[3] || 'src/services/muon-cloud/discovery.ts', 'utf8'),
        loader: 'ts',
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      format: 'iife',
      globalName: 'lan',
      plugins: [
        {
          name: 'mock',
          setup(b) {
            b.onResolve({ filter: /^(@\/store|\.\/(api|account-events|status)|vue)$/ }, (a) => ({
              path: a.path,
              namespace: 'fake',
            }))
            b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({
              contents:
                'export default {getters:{},subscribe(){},observable:x=>x}; export const cloudApi={},onAccountCleared=()=>{},STATUS_QUERY="/status",statusFrom=()=>({})',
            }))
          },
        },
      ],
    })
  ).outputFiles[0].text
  const sockets = new Set()
  let peakSockets = 0
  let active = 0,
    peak = 0,
    total = 0,
    start = 0,
    appAt = null
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    if (req.url === '/app') {
      appAt = Date.now() - start
      return res.end('ok')
    }
    if (req.url === '/') return res.end('<html></html>')
    peak = Math.max(peak, ++active)
    total++
    res.on('close', () => active--)
    if (mode === 'silent') return
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    mode === 'complete' ? res.end('missing') : res.write('missing')
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    peakSockets = Math.max(peakSockets, sockets.size)
    socket.once('close', () => sockets.delete(socket))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  let browser
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM,
      args: ['--log-net-log=' + log, '--no-proxy-server', '--host-resolver-rules=MAP *.test 127.0.0.1'],
    })
    const p = await browser.newPage()
    await p.goto('http://127.0.0.1:' + port)
    await p.addScriptTag({ content: code })
    start = Date.now()
    console.log(
      await p.evaluate(async (port) => {
        const real = window.fetch
        // Synthetic successful gateways. Every identity has a distinct loopback origin.
        let count = 0,
          pending = 0,
          max = 0,
          app
        const t = performance.now()
        window.fetch = async (url, init) => {
          const u = new URL(url)
          if (u.pathname === '/') return new Response('')
          if (++count === 501) {
            const started = performance.now()
            app = real('http://app.test:' + port + '/app', { signal: AbortSignal.timeout(1200) })
              .then((r) => r.text())
              .catch((e) => e.name)
              .then((status) => ({ status, latency: performance.now() - started }))
          }
          max = Math.max(max, ++pending)
          try {
            return await real('http://host' + count + '.test:' + port + '/identity', init)
          } finally {
            pending--
          }
        }
        const done = lan.discoverPrinters(true, { nearby: false })
        while (!app && performance.now() - t < 65000) await new Promise((r) => setTimeout(r, 10))
        if (!app) throw Error('Did not reach 501 probes')
        const at = performance.now()
        const { status, latency } = await app
        lan.abortSweep()
        await done
        return { count, max, status, latency, at: at - t, elapsed: performance.now() - t }
      }, port)
    )
    console.log({ mode, active, peak, peakSockets, total, appAt })
  } finally {
    await browser?.close()
    server.close()
    server.closeAllConnections()
  }
  try {
    const n = JSON.parse(fs.readFileSync(log, 'utf8'))
    for (const [k, v] of Object.entries(n.constants.logEventTypes))
      if (/SOCKET_POOL_STALLED/.test(k)) console.log(k, n.events.filter((e) => e.type === v).length)
  } finally {
    fs.unlinkSync(log)
    fs.rmdirSync(dir)
  }
})()
