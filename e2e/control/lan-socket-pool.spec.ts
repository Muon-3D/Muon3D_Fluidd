import { createServer } from 'node:http'
import { once } from 'node:events'
import { test, expect, ready } from '../fixtures'

test('discarded discovery responses release the printer’s HTTP connections (KAN-10103)', async ({ page }) => {
  // Playwright routes bypass the socket pool. Use a real loopback HTTP/1.1
  // server that sends error headers but never finishes the error page.
  let probes = 0
  const server = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    if (req.url === '/server/info') return res.end('online')
    probes++
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.write('missing')
  })
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected a TCP listener')
    await page.route(/^http:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/, route => route.abort())
    await page.goto('/')
    await ready(page)
    const result = await page.evaluate(async host => {
      const { probe } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
      // Six misses can occupy every connection to this origin
      // even though each probe has already returned.
      await Promise.all(Array.from({ length: 6 }, () => probe(host)))
      return fetch(`http://${host}/server/info`, { signal: AbortSignal.timeout(1500) })
        .then(response => response.text()).catch(error => error.name)
    }, `127.0.0.1:${address.port}`)
    expect(probes).toBe(6)
    expect(result).toBe('online')
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
