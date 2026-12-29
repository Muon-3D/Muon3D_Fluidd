import Vue from 'vue'
import store from '../../src/store'
import { appInit } from '../../src/init'
import { IrohPrinter, dialPrinter } from '../../src/services/muon-cloud/iroh'
import { useBluetoothFor, remoteRouteLabel, bluetoothDropped, stopUsingBluetoothFor, releaseBluetoothLink, noteBluetoothDropped } from '../../src/services/muon-ble/link'
import { MUON_BLE_INFO, MUON_BLE_TX } from '../../src/services/muon-ble/webBluetooth'
import { cloudState } from '../../src/services/muon-cloud/state'
import { ManagedIrohPrinterTransport } from '../../src/services/managed-transport'
import { bindHttpClientToPrinterTransport } from '../../src/services/managed-session/httpTransportBinding'
import { connectedEndpointId } from '../../src/services/people-access/identity'
import { MANAGED_API_URL, MANAGED_SOCKET_URL } from '../../src/services/muon-cloud/origin'
import { chooseRouteMode } from '../../src/services/muon-cloud/route-choice'

export const ID = '3fa9c0de'.repeat(8)

/** Fake only the radio and WASM boundary; use Control's real driver and transport. */
/** The update routes muon-link serves: every printer has the first three; a later version has the rest (KAN-13070). */
const LINK_UPDATE_OLD = ['status', 'install', 'presence']
const LINK_UPDATE_NEW = [...LINK_UPDATE_OLD, 'history', 'auto_install', 'check']

/**
 * `updates`: answer the update routes as muon-link does. `/server/aux/` is refused over this way, and
 * `/muon-link/update/<name>` is the printer's `/server/aux/update/<name>` when this version has it (`old` or `new`), else 404.
 * Left out, every path goes through to the mock, as before.
 */
export async function managedBluetooth (origin: string, options: { operator?: boolean, linked?: boolean, updates?: 'old' | 'new', refuseHost?: boolean } = {}) {
  const counts = { dials: 0, routes: [] as Array<string | undefined>, closes: 0, identities: 0, aux: 0, sockets: 0, policyRefusals: 0, linkUpdates: [] as string[], rpc: [] as string[], refusedMethods: [] as string[] }
  // `dropAfter`: bytes after which the next upload's session is cut once (a short drop mid-upload).
  const upload = { pause: false, stall: false, dropAfter: 0, calls: 0, attempts: [] as Array<{ name: string, size: number, root: string, path: string, checksum: string, completed: boolean }> }
  // `ws`: Moonraker's own messages stop while the radio stays alive (the first load queued ahead of them). `radio`: the printer says nothing over the radio (the link is up, nothing carried).
  const silence = { ws: false, radio: false }
  const notices = new Set<(message: string) => void>()
  const policyMessage = 'muon-link policy refused this request: not on the remote allowlist; unlisted endpoints are Owner-only by default'
  const device: any = new EventTarget()
  device.id = 'e2e-printer'
  const tx: any = new EventTarget()
  tx.startNotifications = async () => {}
  tx.readValue = async () => new DataView(new ArrayBuffer(0))
  let radio = false
  let speaker: ReturnType<typeof setInterval> | undefined
  device.gatt = {
    get connected () { return radio },
    connect: async () => {
      radio = true
      // The printer speaks over the radio (QUIC keep-alive): only that makes "Via Bluetooth" true (KAN-2531).
      speaker ??= setInterval(() => {
        if (!radio || silence.radio) return
        tx.value = new DataView(new Uint8Array([0x4b]).buffer)
        tx.dispatchEvent(new Event('characteristicvaluechanged'))
      }, 1000)
      return device.gatt
    },
    disconnect: () => { radio = false; device.dispatchEvent(new Event('gattserverdisconnected')) },
    getPrimaryService: async () => ({
      getCharacteristic: async (uuid: string) => {
        if (uuid === MUON_BLE_TX) return tx
        if (uuid === MUON_BLE_INFO) {
          return {
            readValue: async () => {
              const bytes = new Uint8Array(38)
              bytes[0] = 1
              bytes[4] = 182
              for (let i = 0; i < 32; i++) bytes[6 + i] = parseInt(ID.slice(i * 2, i * 2 + 2), 16)
              return new DataView(bytes.buffer)
            }
          }
        }
        return { properties: { writeWithoutResponse: true }, readValue: async () => new DataView(new ArrayBuffer(0)), writeValueWithoutResponse: async () => {} }
      }
    })
  }
  const wires: WebSocket[] = []
  // What the secure connection hands to the radio: Control's own driver writes it, and its count is the upload's progress.
  const outbox: Uint8Array[] = []
  let wakeRadio: (() => void) | undefined
  const overRadio = (bytes: number) => {
    for (let left = Math.ceil(bytes * 1.1); left > 0; left -= 244) outbox.push(new Uint8Array(Math.min(244, left)))
    wakeRadio?.()
  }
  const endpoint: any = {
    pinBluetooth () {},
    addLink: () => {
      let closed = false
      let wake: (() => void) | undefined
      return {
        connected: async () => ID,
        nextSegment: async () => {
          while (!closed && !outbox.length) await new Promise<void>(resolve => { wake = wakeRadio = resolve })
          return closed ? undefined : outbox.shift()
        },
        onSegment () {},
        retryHandshake: () => true,
        isClosed: () => closed,
        onDisconnected: () => { closed = true; wake?.() },
        close: () => { closed = true; wake?.() }
      }
    },
    connect: async (_id?: string, route?: string) => {
      counts.dials++
      counts.routes.push(route)
      let closed = false
      const session: any = {
        printerId: () => ID,
        close: () => { closed = true; counts.closes++; wires.forEach(w => w.close()) },
        fetchWithProgress: async (method: string, path: string, headers: string[], body: Uint8Array, progress?: (sent: number, total: number) => void) => {
          if (path !== '/server/files/upload') return session.fetch(method, path, headers, body)
          upload.calls++
          const h = new Headers()
          for (let n = 0; n < headers.length; n += 2) h.append(headers[n], headers[n + 1])
          const form = await new Response(body, { headers: h }).formData()
          const file = form.get('file') as File
          const attempt = { name: file.name, size: file.size, root: String(form.get('root')), path: String(form.get('path') ?? ''), checksum: String(form.get('checksum')), completed: false }
          upload.attempts.push(attempt)
          progress?.(0, body.length)
          for (let sent = 32 * 1024; sent < body.length; sent += 32 * 1024) {
            overRadio(32 * 1024)
            progress?.(sent, body.length)
            if (upload.dropAfter && sent >= upload.dropAfter) {
              upload.dropAfter = 0
              session.close()
              throw new Error('Bluetooth connection closed')
            }
            while ((upload.pause || upload.stall) && !closed) await new Promise(resolve => setTimeout(resolve, 25))
            if (closed) throw new Error('Bluetooth connection closed')
          }
          progress?.(body.length, body.length)
          attempt.completed = true
          const item = { path: [attempt.path, attempt.name].filter(Boolean).join('/'), root: attempt.root, size: attempt.size, modified: Date.now() / 1000 }
          for (const notify of notices) notify(JSON.stringify({ jsonrpc: '2.0', method: 'notify_filelist_changed', params: [{ action: 'create_file', item }] }))
          return { status: 201, headers: ['content-type', 'application/json'], body: new TextEncoder().encode(JSON.stringify({ result: { item, action: 'create_file' } })) }
        },
        fetch: async (method: string, path: string, headers: string[], body: Uint8Array) => {
          // A closed session is dead, as the real one is: the transport must dial a new one.
          if (closed) throw new Error('Bluetooth connection closed')
          if (path.startsWith('/server/muon/identity')) {
            counts.identities++
            return { status: 403, headers: ['content-type', 'application/json'], body: new TextEncoder().encode(JSON.stringify({ error: policyMessage })) }
          }
          if (path.startsWith('/server/aux/update/status')) counts.aux++
          if (options.updates) {
            const json = (status: number, body: unknown) => ({ status, headers: ['content-type', 'application/json'], body: new TextEncoder().encode(JSON.stringify(body)) })
            if (path.startsWith('/server/aux/')) return json(403, { error: policyMessage })
            const link = /^\/muon-link\/update\/([a-z_]+)$/.exec(path.split('?')[0])
            if (link) {
              if (!(options.updates === 'new' ? LINK_UPDATE_NEW : LINK_UPDATE_OLD).includes(link[1])) return json(404, { error: 'not_found' })
              counts.linkUpdates.push(`${method} ${link[1]}`)
              path = `/server/aux/update/${link[1]}`
            }
          }
          if (path.startsWith('/server/config') || path.startsWith('/machine/update/status')) {
            return { status: 403, headers: ['content-type', 'application/json'], body: new TextEncoder().encode(JSON.stringify({ error: policyMessage })) }
          }
          const response = await fetch(`${origin}${path}`, { method, body: method === 'GET' ? undefined : body, headers: Object.fromEntries(Array.from({ length: headers.length / 2 }, (_, i) => [headers[i * 2], headers[i * 2 + 1]])) })
          return { status: response.status, headers: ['content-type', response.headers.get('content-type') ?? 'application/json'], body: new Uint8Array(await response.arrayBuffer()) }
        },
        openWebSocket: async () => {
          counts.sockets++
          const wire = new WebSocket(origin.replace('http', 'ws') + '/websocket')
          wires.push(wire)
          const queue: Array<string | null> = []
          let wake: (() => void) | undefined
          const directories = new Map<number, string>()
          const notify = (message: string) => { queue.push(message); wake?.() }
          notices.add(notify)
          const heartbeat = setInterval(() => silence.ws || notify(JSON.stringify({ jsonrpc: '2.0', method: 'notify_status_update', params: [{}, Date.now() / 1000] })), 1000)
          wire.onmessage = event => {
            if (silence.ws) return
            const message = JSON.parse(event.data)
            const directory = directories.get(message.id)
            directories.delete(message.id)
            if (directory && Array.isArray(message.result?.files)) {
              for (const file of upload.attempts) {
                if (file.completed && [file.root, file.path].filter(Boolean).join('/') === directory && !message.result.files.some((entry: any) => entry.filename === file.name)) {
                  message.result.files.push({ filename: file.name, size: file.size, modified: Date.now() / 1000 })
                }
              }
            }
            notify(JSON.stringify(message))
          }
          wire.onclose = () => { clearInterval(heartbeat); notices.delete(notify); queue.push(null); wake?.() }
          await new Promise<void>(resolve => { wire.onopen = () => resolve() })
          return {
            send: async (text: string) => {
              // Nothing is answered while the first load fills the radio (not even a policy refusal).
              if (silence.ws) return
              const request = JSON.parse(text)
              counts.rpc.push(request.method)
              if (request.method === 'server.files.get_directory') directories.set(request.id, request.params.path)
              const uploaded = upload.attempts.find(file => file.completed && [file.path, file.name].filter(Boolean).join('/') === request.params?.filename)
              if (request.method === 'server.files.metadata' && uploaded) {
                notify(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { filename: request.params.filename, size: uploaded.size, modified: Date.now() / 1000 } }))
                return
              }
              if (['server.config', 'machine.update.status', ...(options.refuseHost ? ['machine.reboot', 'machine.shutdown'] : []), ...(options.operator ? [] : ['printer.gcode.script'])].includes(request.method)) {
                counts.policyRefusals++
                counts.refusedMethods.push(request.method)
                queue.push(JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code: 403, message: policyMessage } }))
                wake?.()
              } else wire.send(text)
            },
            close: async () => { wire.close() },
            next: async () => {
              while (!queue.length) await new Promise<void>(resolve => { wake = resolve })
              return queue.shift()!
            }
          }
        }
      }
      return session
    }
  }
  chooseRouteMode(ID, 'ble')
  useBluetoothFor(ID, device)
  const transport = new ManagedIrohPrinterTransport({
    authorizedSession: { contractVersion: 'managed-iroh/v1', sessionId: 'test', tenantId: 'test', printerId: ID, relayUrl: 'https://relay.invalid', expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
    createEndpoint: async () => ({ openRelay: async () => new IrohPrinter(await dialPrinter(endpoint, ID)), close () {} })
  })
  await transport.fetch('/server/info')
  Vue.$socket.releaseTransportSocket(true)
  bindHttpClientToPrinterTransport(Vue.$httpClient, transport)
  cloudState.printers = options.linked === false ? [] : [{ id: ID, name: 'Boxwood · 367A', model: 'M1', version: '1', linked_at: Math.floor(Date.now() / 1000) - 86_400, last_seen: Date.now() / 1000, online: true, role: options.operator ? 'operator' : undefined }]
  cloudState.activePrinterId = ID
  await appInit({ apiUrl: MANAGED_API_URL, socketUrl: MANAGED_SOCKET_URL, name: 'Boxwood · 367A' }, store.state.config.hostConfig)
  Vue.$socket.adoptTransportSocket(await transport.openWebSocket('/websocket'), () => transport.openWebSocket('/websocket'))
  return {
    counts,
    upload,
    silence,
    forgetBluetooth: () => stopUsingBluetoothFor(ID),
    // The radio link is hung up but Bluetooth stays the person's chosen route (KAN-7832): not connected, nothing else chosen.
    releaseLink: () => releaseBluetoothLink(ID),
    dropRoute: () => noteBluetoothDropped(ID, 'The Bluetooth link dropped.'),
    cutSession: () => wires.forEach(w => w.close()),
    refuseIdentity: connectedEndpointId,
    refuseRpc: () => Vue.$socket.emit('machine.update.status'),
    query: () => transport.fetch('/server/info'),
    label: () => remoteRouteLabel(ID),
    dropped: () => bluetoothDropped(ID),
    connection: () => transport.status.connection
  }
}
