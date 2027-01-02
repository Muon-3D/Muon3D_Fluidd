/**
 * A home network that exists on this computer only: one printer at a private address, and every other address silent, as
 * an address is that nobody holds. For tests about the browser's own connections, which page.route never uses
 * (KAN-14142). Chromium only: its resolver sends every private address to loopback, and any other name to nowhere.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import NodeSocket, { WebSocketServer } from 'ws'
import { MOCK_PORT, VITE_PORT } from '../ports'

export const PRINTER_AT = '192.168.1.30'
/** Control as another printer serves it: the same page at an origin of its own. */
export const ANOTHER_PRINTER_AT = '192.168.1.31'
export const PRINTER_ID = 'ab'.repeat(32)
const IDENTITY = { name: 'Boxwood', display: 'Boxwood', derived_name: 'boxwood', suffix: '367a', endpoint_id: PRINTER_ID }
/** Fixed, because a browser takes its rules when it starts. */
const PRINTER_PORT = MOCK_PORT + 1
const SILENT_PORT = MOCK_PORT + 2

// macOS has 127.0.0.2 nowhere and waits 75 s for it. Linux has it: there a listener whose queue is full stays silent.
const SILENT = process.platform === 'darwin' ? `127.0.0.2:${SILENT_PORT}` : `127.0.0.1:${SILENT_PORT}`
export const RESOLVER = '--host-resolver-rules=' + [
  `MAP ${PRINTER_AT} 127.0.0.1:${PRINTER_PORT}`,
  `MAP ${ANOTHER_PRINTER_AT} 127.0.0.1:${VITE_PORT}`,
  `MAP 192.168.* ${SILENT}`, `MAP 10.* ${SILENT}`, `MAP 172.* ${SILENT}`,
  'MAP localhost 127.0.0.1', 'MAP 127.0.0.1 127.0.0.1', 'MAP * ~NOTFOUND'
].join(', ')

// Windows refuses a caller when the queue is full, and gives up on an address of its own at once when nothing answers.
// The nearest it has is a listener that takes the connection and never says a word: the request stays open all the same.
const TAKES_AND_SAYS_NOTHING = process.platform === 'win32'
const MUTE = `
import socket, sys
s = socket.socket(); s.bind(('127.0.0.1', int(sys.argv[1]))); s.listen(socket.SOMAXCONN)
print('silent', flush=True)
held = []
while True: held.append(s.accept()[0])
`

const FULL_QUEUE = `
import socket, sys, time
s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(('127.0.0.1', int(sys.argv[1]))); s.listen(0)
held = []
for _ in range(8):
    c = socket.socket(); c.setblocking(False)
    try: c.connect(('127.0.0.1', int(sys.argv[1])))
    except BlockingIOError: pass
    held.append(c); time.sleep(0.05)
print('silent', flush=True)
while True: time.sleep(3600)
`

/** Neither an answer nor a refusal: without that these tests would show nothing, so they fail here instead. */
async function mustBeSilent () {
  const [host, port] = SILENT.split(':')
  const said = await new Promise<string | null>(resolve => {
    const socket = connect(Number(port), host)
    const end = (what: string | null) => { clearTimeout(timer); socket.destroy(); resolve(what) }
    const timer = setTimeout(end, 500, null)
    // Where the connection is taken, a word on it is the answer that must not come.
    socket.on('connect', () => { if (TAKES_AND_SAYS_NOTHING) socket.write('GET / HTTP/1.1\r\nHost: silent\r\n\r\n'); else end('it answers') })
    socket.on('data', () => end('it answers'))
    socket.on('close', () => end('it hangs up'))
    socket.on('error', error => end(error.message))
  })
  if (said) throw new Error(`${SILENT} is not silent here (${said}). Is this run in a sandbox that refuses it?`)
}

export async function silentNetwork () {
  let silent: ChildProcess | null = null
  if (process.platform !== 'darwin') {
    silent = spawn(process.env.PYTHON || 'python', ['-c', TAKES_AND_SAYS_NOTHING ? MUTE : FULL_QUEUE, String(SILENT_PORT)], { stdio: ['ignore', 'pipe', 'inherit'] })
    // Gone before it said a word: the test fails here and now, not after its whole time.
    const gone = once(silent, 'exit').then(() => { throw new Error(`nothing could be made silent on port ${SILENT_PORT}`) })
    await Promise.race([once(silent.stdout!, 'data'), gone])
    gone.catch(() => { /* ended by close() */ })
  }
  await mustBeSilent().catch(error => { silent?.kill(); throw error })
  const printer = {
    /** When each stop came, and how. */
    stops: [] as Array<{ at: number, via: 'http' | 'socket' }>,
    /** Whether it takes a new socket. */
    sockets: true,
    /** It takes no notice of a stop over HTTP, as when the request is lost on the way. */
    deaf: false,
    dropSockets () {
      printer.sockets = false
      for (const client of sockets.clients) client.terminate()
    },
    async close () {
      silent?.kill()
      for (const client of sockets.clients) client.terminate()
      server.close()
      server.closeAllConnections()
    }
  }
  const server = createServer((req, res) => {
    if (req.url === '/server/muon/identity') {
      res.writeHead(200, {
        'content-type': 'application/json',
        'access-control-allow-origin': req.headers.origin ?? '*',
        'access-control-allow-headers': '*, authorization, content-type, x-api-key, x-access-token',
        'access-control-allow-credentials': 'true'
      })
      return res.end(req.method === 'OPTIONS' ? '' : JSON.stringify(IDENTITY))
    }
    if (req.url === '/printer/emergency_stop' && printer.deaf) return
    if (req.url === '/printer/emergency_stop' && req.method === 'POST') printer.stops.push({ at: Date.now(), via: 'http' })
    const on = request({ host: '127.0.0.1', port: MOCK_PORT, path: req.url, method: req.method, headers: req.headers }, answer => {
      res.writeHead(answer.statusCode ?? 502, answer.headers)
      answer.pipe(res)
    })
    on.on('error', () => { res.writeHead(502); res.end() })
    req.pipe(on)
  })
  const sockets = new WebSocketServer({ noServer: true })
  server.on('upgrade', (req, socket, head) => {
    if (!printer.sockets) return socket.destroy()
    sockets.handleUpgrade(req, socket, head, client => {
      const mock = new NodeSocket(`ws://127.0.0.1:${MOCK_PORT}${req.url}`)
      const early: string[] = []
      mock.on('open', () => { for (const message of early.splice(0)) mock.send(message) })
      mock.on('message', data => { if (client.readyState === NodeSocket.OPEN) client.send(String(data)) })
      mock.on('close', () => client.close())
      mock.on('error', () => client.close())
      client.on('close', () => mock.close())
      client.on('message', data => {
        const message = String(data)
        if (message.includes('"server.muon.identity"')) return client.send(JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(message).id, result: IDENTITY }))
        if (message.includes('"printer.emergency_stop"')) printer.stops.push({ at: Date.now(), via: 'socket' })
        if (mock.readyState === NodeSocket.OPEN) mock.send(message); else early.push(message)
      })
    })
  })
  server.listen(PRINTER_PORT, '127.0.0.1')
  await once(server, 'listening')
  if ((server.address() as AddressInfo).port !== PRINTER_PORT) throw new Error('the printer is not where the browser looks for it')
  return printer
}
