import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocalPrinterTransport } from '../localTransport'
import type { PrinterSocket } from '../types'

function fakeSocket (): PrinterSocket & { emitClose: () => void, closeSpy: ReturnType<typeof vi.fn> } {
  const listeners = new Map<string, Array<(event: never) => void>>()
  const closeSpy = vi.fn()
  return {
    readyState: 1,
    send: vi.fn(),
    closeSpy,
    close: closeSpy,
    addEventListener: (type, listener) => {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
    emitClose: () => {
      for (const listener of listeners.get('close') ?? []) listener({} as never)
    }
  }
}

describe('LocalPrinterTransport.fetch', () => {
  it('resolves the path against the base URL and passes the init through', async () => {
    const seen: Array<[string, RequestInit | undefined]> = []
    const transport = new LocalPrinterTransport({
      baseUrl: 'https://printer.local:7125',
      fetchImplementation: async (input, init) => {
        seen.push([String(input), init])
        return new Response('ok', { status: 201 })
      }
    })

    const init: RequestInit = { method: 'POST', body: 'payload' }
    const response = await transport.fetch('/server/info', init)
    await transport.fetch('printer/objects/list')

    expect(response.status).toBe(201)
    expect(seen).toEqual([
      ['https://printer.local:7125/server/info', init],
      ['https://printer.local:7125/printer/objects/list', undefined]
    ])
  })

  it('propagates a fetch failure to the caller', async () => {
    const failure = new Error('unreachable')
    const transport = new LocalPrinterTransport({
      baseUrl: 'http://printer.local',
      fetchImplementation: async () => { throw failure }
    })

    await expect(transport.fetch('/server/info')).rejects.toBe(failure)
  })

  it('defaults the base URL to the page origin and fetch to the global fetch', async () => {
    const fetchSpy = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchSpy)
    try {
      const transport = new LocalPrinterTransport()
      await transport.fetch('/server/info')
      expect(fetchSpy).toHaveBeenCalledWith(`${location.origin}/server/info`, undefined)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('LocalPrinterTransport.openWebSocket', () => {
  it('rewrites https to wss and returns the factory socket', async () => {
    const socket = fakeSocket()
    const urls: string[] = []
    const transport = new LocalPrinterTransport({
      baseUrl: 'https://printer.local',
      webSocketFactory: (url) => {
        urls.push(url)
        return socket
      }
    })

    await expect(transport.openWebSocket('/websocket?token=abc')).resolves.toBe(socket)
    expect(urls).toEqual(['wss://printer.local/websocket?token=abc'])
  })

  it('rewrites http to ws', async () => {
    const urls: string[] = []
    const transport = new LocalPrinterTransport({
      baseUrl: 'http://printer.local:7125',
      webSocketFactory: (url) => {
        urls.push(url)
        return fakeSocket()
      }
    })

    await transport.openWebSocket('/websocket')
    expect(urls).toEqual(['ws://printer.local:7125/websocket'])
  })
})

describe('LocalPrinterTransport.close', () => {
  it('closes every tracked socket once, and not again on a second close', async () => {
    const first = fakeSocket()
    const second = fakeSocket()
    const sockets = [first, second]
    const transport = new LocalPrinterTransport({
      baseUrl: 'http://printer.local',
      webSocketFactory: () => sockets.shift() ?? fakeSocket()
    })

    await transport.openWebSocket('/one')
    await transport.openWebSocket('/two')

    transport.close()
    expect(first.closeSpy).toHaveBeenCalledTimes(1)
    expect(second.closeSpy).toHaveBeenCalledTimes(1)

    transport.close()
    expect(first.closeSpy).toHaveBeenCalledTimes(1)
    expect(second.closeSpy).toHaveBeenCalledTimes(1)
  })

  it('forgets a socket that closed on its own, so close() does not close it again', async () => {
    const socket = fakeSocket()
    const transport = new LocalPrinterTransport({
      baseUrl: 'http://printer.local',
      webSocketFactory: () => socket
    })

    await transport.openWebSocket('/websocket')
    socket.emitClose()
    transport.close()

    expect(socket.closeSpy).not.toHaveBeenCalled()
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})
