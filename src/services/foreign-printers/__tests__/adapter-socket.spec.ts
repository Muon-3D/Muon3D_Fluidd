import { expect, it, vi } from 'vitest'
import { createAdapter } from '../adapters'
import type { DirectKind, ForeignPrinterRecord } from '../types'

vi.mock('@/services/muon-cloud/discovery', () => ({ lanFetch: vi.fn() }))

function setup (kind: DirectKind, login = new Response('{"name":"local","session":"session"}')) {
  const sockets: FakeSocket[] = []
  const send = vi.fn()

  class FakeSocket {
    static readonly OPEN = 1
    static readonly CLOSING = 2

    readyState = 0
    onopen: (() => void) | null = null
    onmessage: ((event: { data: string }) => void) | null = null
    send = send

    constructor () {
      sockets.push(this)
      queueMicrotask(() => {
        this.readyState = FakeSocket.OPEN
        this.onopen?.()
      })
    }

    close () { this.readyState = 3 }

    message (data: string) { this.onmessage?.({ data }) }
  }

  const record: ForeignPrinterRecord = {
    id: kind,
    kind,
    name: kind,
    host: '192.168.1.50',
    via: 'direct',
    formFactor: 'bed-slinger',
    credentialsRef: null,
    addedAt: 0
  }
  const fetch = vi.fn(async (url: string) =>
    url.endsWith('/api/login') ? login : new Response('{}')
  )
  const adapter = createAdapter(record, null, { fetch, WebSocket: FakeSocket as unknown as typeof WebSocket })
  return { adapter, sockets, send, fetch }
}

const kinds: DirectKind[] = ['creality', 'elegoo-cc', 'moonraker', 'octoprint']

it.each(kinds)('%s ignores a null WebSocket frame without changing status', async kind => {
  const { adapter, sockets } = setup(kind)
  try {
    await adapter.connect()
    const status = adapter.status
    expect(() => sockets[0].message('null')).not.toThrow()
    expect(adapter.status).toBe(status)
  } finally {
    adapter.close()
  }
})

async function expectOctoPrintPolling (login: Response) {
  const { adapter, sockets, send, fetch } = setup('octoprint', login)
  try {
    await expect(adapter.connect()).resolves.toBeUndefined()
    expect(sockets).toHaveLength(0)
    expect(send).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledWith('http://192.168.1.50/api/job', expect.anything())
    expect(fetch).toHaveBeenCalledWith('http://192.168.1.50/api/printer', expect.anything())
  } finally {
    adapter.close()
  }
}

it.each([
  '{}',
  'null',
  '{"name":"local"}',
  '{"session":"session"}',
  '{"name":123,"session":"session"}',
  '{"name":"local","session":" "}',
  '{'
])('OctoPrint polls after receiving malformed login body %s', async body => {
  await expectOctoPrintPolling(new Response(body))
})

it('OctoPrint polls after receiving HTTP 204 from login', async () => {
  await expectOctoPrintPolling(new Response(null, { status: 204 }))
})
