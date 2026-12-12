import { describe, expect, it, vi } from 'vitest'
import { LocalPrinterTransport } from '../localTransport'
import type { PrinterSocket } from '../types'

function fakeSocket () {
  const listeners = new Map<string, Array<(event: any) => void>>()
  const socket: PrinterSocket & { close: ReturnType<typeof vi.fn> } = {
    readyState: 1,
    send: vi.fn(),
    close: vi.fn(),
    addEventListener: (type: string, listener: (event: any) => void) => {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    }
  }
  const fireClose = () => listeners.get('close')?.forEach(listener => listener({ type: 'close' }))
  return { socket, fireClose, listeners }
}

describe('LocalPrinterTransport.fetch', () => {
  it('resolves the path against its base URL and passes the init through', async () => {
    const seen: Array<{ url: string, init?: RequestInit }> = []
    const transport = new LocalPrinterTransport({
      baseUrl: 'http://printer.example.test',
      fetchImplementation: async (input, init) => {
        seen.push({ url: String(input), init })
        return new Response('{"result":"ok"}', { status: 200 })
      }
    })
    const init: RequestInit = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"x":1}' }

    const response = await transport.fetch('/server/info', init)

    expect(seen).toEqual([{ url: 'http://printer.example.test/server/info', init }])
    expect(seen[0].init).toBe(init)
    await expect(response.json()).resolves.toEqual({ result: 'ok' })
  })

  it('joins a relative path to a base with a path, and replaces the path for an absolute one', async () => {
    const urls: string[] = []
    const transport = new LocalPrinterTransport({
      baseUrl: 'http://printer.example.test/api/',
      fetchImplementation: async input => {
        urls.push(String(input))
        return new Response(null, { status: 204 })
      }
    })

    await transport.fetch('info')
    await transport.fetch('/server/info')

    expect(urls).toEqual([
      'http://printer.example.test/api/info',
      'http://printer.example.test/server/info'
    ])
  })

  it('defaults its base to the page origin', async () => {
    const urls: string[] = []
    const transport = new LocalPrinterTransport({
      fetchImplementation: async input => {
        urls.push(String(input))
        return new Response(null, { status: 204 })
      }
    })

    await transport.fetch('/server/info')
    expect(urls).toEqual([`${location.origin}/server/info`])
  })

  it('passes on a failed request as it came', async () => {
    const failure = new TypeError('socket closed (fake)')
    const transport = new LocalPrinterTransport({
      baseUrl: 'http://printer.example.test',
      fetchImplementation: async () => { throw failure }
    })

    await expect(transport.fetch('/server/info')).rejects.toBe(failure)
  })
})

describe('LocalPrinterTransport.openWebSocket', () => {
  it('turns an https base into a wss URL and hands back the factory socket', async () => {
    const { socket } = fakeSocket()
    const urls: string[] = []
    const transport = new LocalPrinterTransport({
      baseUrl: 'https://printer.example.test',
      webSocketFactory: url => {
        urls.push(url)
        return socket
      }
    })

    await expect(transport.openWebSocket('/websocket')).resolves.toBe(socket)
    expect(urls).toEqual(['wss://printer.example.test/websocket'])
  })

  it('turns an http base into a ws URL', async () => {
    const urls: string[] = []
    const transport = new LocalPrinterTransport({
      baseUrl: 'http://printer.example.test:8123',
      webSocketFactory: url => {
        urls.push(url)
        return fakeSocket().socket
      }
    })

    await transport.openWebSocket('/websocket?token=fake-token')
    expect(urls).toEqual(['ws://printer.example.test:8123/websocket?token=fake-token'])
  })

  it('passes on a socket factory that throws, opening nothing to close', async () => {
    const failure = new Error('no socket (fake)')
    const transport = new LocalPrinterTransport({
      baseUrl: 'http://printer.example.test',
      webSocketFactory: () => { throw failure }
    })

    await expect(transport.openWebSocket('/websocket')).rejects.toBe(failure)
    expect(() => transport.close()).not.toThrow()
  })
})

describe('LocalPrinterTransport.close', () => {
  it('closes every socket it still holds, once', async () => {
    const a = fakeSocket()
    const b = fakeSocket()
    const sockets = [a.socket, b.socket]
    const transport = new LocalPrinterTransport({
      baseUrl: 'http://printer.example.test',
      webSocketFactory: () => sockets.shift() ?? a.socket
    })

    await transport.openWebSocket('/one')
    await transport.openWebSocket('/two')
    transport.close()

    expect(a.socket.close).toHaveBeenCalledTimes(1)
    expect(b.socket.close).toHaveBeenCalledTimes(1)

    transport.close()
    expect(a.socket.close).toHaveBeenCalledTimes(1)
    expect(b.socket.close).toHaveBeenCalledTimes(1)
  })

  it('does not close a socket twice when it closed itself first', async () => {
    const { socket, fireClose } = fakeSocket()
    const transport = new LocalPrinterTransport({
      baseUrl: 'http://printer.example.test',
      webSocketFactory: () => socket
    })

    await transport.openWebSocket('/websocket')
    fireClose()
    transport.close()

    expect(socket.close).not.toHaveBeenCalled()
  })

  it('is harmless with no socket ever opened', () => {
    expect(() => new LocalPrinterTransport({ baseUrl: 'http://printer.example.test' }).close()).not.toThrow()
  })
})
