import { describe, expect, it, vi } from 'vitest'
import { createPrinterTransportForSelection } from '../selectTransport'
import { LocalPrinterTransport } from '../localTransport'
import { ManagedIrohPrinterTransport } from '../managedIrohTransport'
import type { AuthorizedManagedRelaySession, ManagedIrohEndpoint } from '../types'

function session (over: Partial<AuthorizedManagedRelaySession> = {}): AuthorizedManagedRelaySession {
  return {
    contractVersion: 'managed-iroh/v1',
    sessionId: 'session-1',
    tenantId: 'tenant-1',
    printerId: 'printer-1',
    relayUrl: 'https://relay.example.test',
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    ...over
  }
}

const managedSelection = { kind: 'managed-iroh' as const, printerId: 'printer-1' }

function endpoint (): ManagedIrohEndpoint {
  return {
    openRelay: async () => ({
      fetch: async () => new Response(null, { status: 204 }),
      openWebSocket: async () => ({
        readyState: 1,
        send: () => {},
        close: () => {},
        addEventListener: () => {}
      }),
      close: () => {}
    }),
    close: () => {}
  }
}

describe('createPrinterTransportForSelection', () => {
  it('keeps local transport for an undefined selection, without any handoff', async () => {
    const handoffSelectedPrinter = vi.fn(async () => session())
    const createManagedEndpoint = vi.fn(async () => endpoint())

    const transport = await createPrinterTransportForSelection(undefined, {
      handoffSelectedPrinter,
      createManagedEndpoint
    })

    expect(transport).toBeInstanceOf(LocalPrinterTransport)
    expect(handoffSelectedPrinter).not.toHaveBeenCalled()
    expect(createManagedEndpoint).not.toHaveBeenCalled()
  })

  it('keeps local transport for a local selection, handing it the local options', async () => {
    const handoffSelectedPrinter = vi.fn(async () => session())
    const urls: string[] = []

    const transport = await createPrinterTransportForSelection({ kind: 'local' }, {
      local: {
        baseUrl: 'https://printer.local',
        fetchImplementation: async (input) => {
          urls.push(String(input))
          return new Response(null, { status: 204 })
        }
      },
      handoffSelectedPrinter
    })

    expect(transport).toBeInstanceOf(LocalPrinterTransport)
    await transport.fetch('/server/info')
    expect(urls).toEqual(['https://printer.local/server/info'])
    expect(handoffSelectedPrinter).not.toHaveBeenCalled()
  })

  it('refuses a managed selection with no handoff, before any endpoint work', async () => {
    const createManagedEndpoint = vi.fn(async () => endpoint())

    await expect(createPrinterTransportForSelection(managedSelection, { createManagedEndpoint }))
      .rejects.toThrow('Managed printer session handoff is unavailable')
    expect(createManagedEndpoint).not.toHaveBeenCalled()
  })

  it('refuses a managed selection with no endpoint integration, without asking for a handoff', async () => {
    const handoffSelectedPrinter = vi.fn(async () => session())

    await expect(createPrinterTransportForSelection(managedSelection, { handoffSelectedPrinter }))
      .rejects.toThrow('Managed Iroh endpoint integration is unavailable')
    expect(handoffSelectedPrinter).not.toHaveBeenCalled()
  })

  it('asks the handoff for the selected printer and builds a managed transport', async () => {
    const handoffSelectedPrinter = vi.fn(async () => session())
    const createManagedEndpoint = vi.fn(async () => endpoint())

    const transport = await createPrinterTransportForSelection(managedSelection, {
      handoffSelectedPrinter,
      createManagedEndpoint
    })

    expect(transport).toBeInstanceOf(ManagedIrohPrinterTransport)
    expect(handoffSelectedPrinter).toHaveBeenCalledTimes(1)
    expect(handoffSelectedPrinter).toHaveBeenCalledWith('printer-1')
    // The endpoint is created lazily, when managed traffic first flows.
    expect(createManagedEndpoint).not.toHaveBeenCalled()
  })

  it('propagates a handoff failure', async () => {
    const failure = new Error('console unreachable')
    const handoffSelectedPrinter = vi.fn(async () => { throw failure })

    await expect(createPrinterTransportForSelection(managedSelection, {
      handoffSelectedPrinter,
      createManagedEndpoint: async () => endpoint()
    })).rejects.toBe(failure)
  })

  it('rejects a session for another contract version', async () => {
    const handoffSelectedPrinter = vi.fn(async () => session({ contractVersion: 'managed-iroh/v2' as never }))

    await expect(createPrinterTransportForSelection(managedSelection, {
      handoffSelectedPrinter,
      createManagedEndpoint: async () => endpoint()
    })).rejects.toThrow('Unsupported managed transport contract')
  })

  it('rejects a session for a different printer than the one selected', async () => {
    const handoffSelectedPrinter = vi.fn(async () => session({ printerId: 'printer-2' }))

    await expect(createPrinterTransportForSelection(managedSelection, {
      handoffSelectedPrinter,
      createManagedEndpoint: async () => endpoint()
    })).rejects.toThrow('Managed session does not match selected printer')
  })

  it.each([
    ['sessionId', { sessionId: '' }],
    ['tenantId', { tenantId: '' }],
    ['relayUrl', { relayUrl: '' }],
    ['expiresAt', { expiresAt: '' }]
  ])('rejects an incomplete session with no %s', async (field, over) => {
    const handoffSelectedPrinter = vi.fn(async () => session(over))

    await expect(createPrinterTransportForSelection(managedSelection, {
      handoffSelectedPrinter,
      createManagedEndpoint: async () => endpoint()
    }), field).rejects.toThrow('Managed session handoff is incomplete')
  })

  it('rejects an expired session, and one whose expiry does not parse', async () => {
    for (const expiresAt of [
      new Date(Date.now() - 1000).toISOString(),
      'not-a-date'
    ]) {
      const handoffSelectedPrinter = vi.fn(async () => session({ expiresAt }))

      await expect(createPrinterTransportForSelection(managedSelection, {
        handoffSelectedPrinter,
        createManagedEndpoint: async () => endpoint()
      })).rejects.toThrow('Managed session handoff has expired')
    }
  })
})
