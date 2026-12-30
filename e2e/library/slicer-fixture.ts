/** Same-origin printer-bridge test client. Records every model handed over and saves only on a click. */
export const SLICER = `<!doctype html><html><head><meta charset="utf-8"><meta name="muon3d-embed-hosts" content="'self'"><title>Muon3D Slicer</title></head>
<body style="background:#123;color:#fff"><p id="state">waiting</p><p id="received"></p><button id="save">Save</button><p id="saved"></p><script>
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
  let welcomed = false
  addEventListener('message', (e) => {
    const d = e.data
    if (welcomed || e.source !== parent || !d || d.type !== 'welcome' || d.nonce !== nonce || !e.ports[0]) return
    welcomed = true
    document.getElementById('state').textContent = 'welcomed'
    const port = e.ports[0]
    const received = []
    document.getElementById('save').onclick = () => port.postMessage({
      v: 1, id: 2, op: 'library.save', params: {
        printer: null, item: 'design', name: 'Clip', origin: 'save', outputs: [],
        project: new TextEncoder().encode('PK project').buffer, summary: {}
      }
    })
    port.onmessage = (m) => {
      if (m.data.event === 'library.open') {
        port.postMessage({ v: 1, id: 1, op: 'library.get', params: { printer: null, ...m.data.data } })
      }
      if (m.data.re === 1 && m.data.result) {
        const r = m.data.result
        received.push(r.name + ' v' + r.version + ' ' + new TextDecoder().decode(r.project))
        document.getElementById('received').textContent = received.join('|')
      }
      if (m.data.re === 2 && m.data.result) document.getElementById('saved').textContent = m.data.result.item
      if (!m.data || m.data.event !== 'models.open') return
      received.push(...m.data.data.files.map(f => f.name + ' ' + new TextDecoder().decode(new Uint8Array(f.bytes)).split('\\n')[0]))
      document.getElementById('received').textContent = received.join('|')
      requestAnimationFrame(() => requestAnimationFrame(() => parent.performance.mark('library-model-frame')))
    }
  })
  const hello = () => { if (!welcomed) parent.postMessage({ protocol: 'printer-bridge', type: 'hello', versions: [1], app: 'stub-slicer', appVersion: '1', nonce, features: ['models.open', 'library'] }, location.origin) }
  hello()
  const timer = setInterval(() => { welcomed ? clearInterval(timer) : hello() }, 200)
</script></body></html>`

/** Serve a Slice link destination, including in a new tab. */
export async function serveDestination (target: import('@playwright/test').BrowserContext | import('@playwright/test').Page, id: string) {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' }
  const body = 'PK project'
  await target.route('**/slicer/embed.html*', route => route.fulfill({ contentType: 'text/html', body: SLICER }))
  await target.route(`**/models/v1/public/publications/${id}`, route => route.fulfill({
    headers, json: { title: 'Clip', version: 1, files: [{ role: 'project', format: '3mf', id: 'mesh', size_bytes: body.length }] }
  }))
  await target.route(`**/models/v1/shares/${id}/files/mesh`, route => route.fulfill({ headers, contentType: 'application/octet-stream', body }))
}
