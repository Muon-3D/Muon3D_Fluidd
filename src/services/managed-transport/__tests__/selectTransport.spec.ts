import { describe, expect, it, vi } from 'vitest'
import { createPrinterTransportForSelection } from '../selectTransport'
import { LocalPrinterTransport } from '../localTransport'
import { ManagedIrohPrinterTransport } from '../managedIrohTransport'
import type {
  AuthorizedManagedRelaySession,
  ManagedIrohEndpoint,
  ManagedTransportStatus,
  PrinterSocket,
  PrinterTransportSelection
} from '../types'

function session (over: Partial<AuthorizedManagedRelaySession> = {}): AuthorizedManagedRelaySession {
  return {
    contractVersion: 'managed-iroh/v1',
    sessionId: 'fake-session-1',
    tenantId: 'fake-tenant-1',
    printerId: 'printer-fake-1',
    relayUrl: 'https://relay.example.test',
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    ...over
  }
}

function fakeSocket (): PrinterSocket {
  return { readyState: 1, send: () => {}, close: () => {}, addEventListener: () => {} }
}

function fakeEndpoint () {
  const openRelay = vi.fn(async () => ({
    fetch: async () => new Response(null, { status: 204 }),
    openWebSocket: async () => fakeSocket(),
    close: () => {}
  }))
  const endpoint: ManagedIrohEndpoint = { openRelay, close: () => {} }
  return { createManagedEndpoint: vi.fn(async () => endpoint), openRelay }
}

const managedSelection: PrinterTransportSelection = { kind: 'managed-iroh', printerId: 'printer-fake-1' }

describe('createPrinterTransportForSelection', () => {
  it('keeps the local transport when there is no selection', async () => {
    const fetchImplementation = vi.fn(async () => new Response(null, { status: 200 }))
    const handoffSelectedPrinter = vi.fn()
    const { createManagedEndpoint } = fakeEndpoint()

    const transport = await createPrinterTransportForSelection(undefined, {
      local: { baseUrl: 'http://printer.example.test', fetchImplementation },
      handoffSelectedPrinter,
      createManagedEndpoint
    })

    expect(transport).toBeInstanceOf(LocalPrinterTransport)
    await transport.fetch('/server/info')
    expect(fetchImplementation).toHaveBeenCalledWith('http://printer.example.test/server/info', undefined)
    expect(handoffSelectedPrinter).not.toHaveBeenCalled()
    expect(createManagedEndpoint).not.toHaveBeenCalled()
  })

  it('keeps the local transport for an explicit local selection, ignoring managed wiring', async () => {
    const handoffSelectedPrinter = vi.fn()
    const { createManagedEndpoint } = fakeEndpoint()

    const transport = await createPrinterTransportForSelection({ kind: 'local' }, {
      handoffSelectedPrinter,
      createManagedEndpoint
    })

    expect(transport).toBeInstanceOf(LocalPrinterTransport)
    expect(handoffSelectedPrinter).not.toHaveBeenCalled()
    expect(createManagedEndpoint).not.toHaveBeenCalled()
  })

  it('refuses a managed selection with no handoff to authorise it', async () => {
    const { createManagedEndpoint } = fakeEndpoint()
    await expect(createPrinterTransportForSelection(managedSelection, { createManagedEndpoint }))
      .rejects.toThrowError(new Error('Managed printer session handoff is unavailable'))
    expect(createManagedEndpoint).not.toHaveBeenCalled()
  })

  it('refuses a managed selection with no endpoint integration, before asking for a handoff', async () => {
    const handoffSelectedPrinter = vi.fn(async () => session())
    await expect(createPrinterTransportForSelection(managedSelection, { handoffSelectedPrinter }))
      .rejects.toThrowError(new Error('Managed Iroh endpoint integration is unavailable'))
    expect(handoffSelectedPrinter).not.toHaveBeenCalled()
  })

  it('creates a managed transport from the handoff for the selected printer, dialling lazily', async () => {
    const granted = session()
    const handoffSelectedPrinter = vi.fn(async (printerId: string) => {
      expect(printerId).toBe('printer-fake-1')
      return granted
    })
    const refreshSelectedPrinter = vi.fn(async () => session())
    const presenceEpoch = vi.fn(() => 7)
    const statuses: ManagedTransportStatus[] = []
    const { createManagedEndpoint, openRelay } = fakeEndpoint()

    const transport = await createPrinterTransportForSelection(managedSelection, {
      handoffSelectedPrinter,
      refreshSelectedPrinter,
      presenceEpoch,
      createManagedEndpoint,
      onManagedStatusChange: status => statuses.push(status)
    })

    expect(transport).toBeInstanceOf(ManagedIrohPrinterTransport)
    expect(handoffSelectedPrinter).toHaveBeenCalledTimes(1)
    // The endpoint is only made once traffic starts, and a plain first dial
    // neither refreshes nor re-asks: the handoff in hand is used as it is.
    expect(createManagedEndpoint).not.toHaveBeenCalled()
    expect(presenceEpoch).toHaveBeenCalledWith('printer-fake-1')

    await transport.fetch('/server/info')

    expect(createManagedEndpoint).toHaveBeenCalledTimes(1)
    expect(openRelay).toHaveBeenCalledWith(granted)
    expect(refreshSelectedPrinter).not.toHaveBeenCalled()
    expect(handoffSelectedPrinter).toHaveBeenCalledTimes(1)
    expect(statuses.some(s => s.connection === 'connecting' && s.usage === 'Http')).toBe(true)
    transport.close()
  })

  it('passes on a handoff that fails, without making an endpoint', async () => {
    const failure = new Error('console unreachable (fake)')
    const handoffSelectedPrinter = vi.fn(async () => { throw failure })
    const { createManagedEndpoint } = fakeEndpoint()

    await expect(createPrinterTransportForSelection(managedSelection, {
      handoffSelectedPrinter,
      createManagedEndpoint
    })).rejects.toBe(failure)
    expect(createManagedEndpoint).not.toHaveBeenCalled()
  })

  it.each([
    ['an unsupported contract', session({ contractVersion: 'managed-iroh/v2' as unknown as AuthorizedManagedRelaySession['contractVersion'] }), 'Unsupported managed transport contract'],
    ['another printer', session({ printerId: 'printer-other' }), 'Managed session does not match selected printer'],
    ['no session id', session({ sessionId: '' }), 'Managed session handoff is incomplete'],
    ['no tenant', session({ tenantId: '' }), 'Managed session handoff is incomplete'],
    ['no relay', session({ relayUrl: '' }), 'Managed session handoff is incomplete'],
    ['no expiry', session({ expiresAt: '' }), 'Managed session handoff is incomplete'],
    ['an expired session', session({ expiresAt: new Date(Date.now() - 1000).toISOString() }), 'Managed session handoff has expired'],
    ['an unparseable expiry', session({ expiresAt: 'not-a-date' }), 'Managed session handoff has expired']
  ] as const)('rejects a handoff with %s', async (_label, granted, message) => {
    const handoffSelectedPrinter = vi.fn(async () => granted)
    const { createManagedEndpoint } = fakeEndpoint()

    await expect(createPrinterTransportForSelection(managedSelection, {
      handoffSelectedPrinter,
      createManagedEndpoint
    })).rejects.toThrowError(new Error(message))
    expect(handoffSelectedPrinter).toHaveBeenCalledWith('printer-fake-1')
    expect(createManagedEndpoint).not.toHaveBeenCalled()
  })

  it('asks the handoff for the printer the selection names, not a fixed one', async () => {
    const handoffSelectedPrinter = vi.fn(async (printerId: string) => session({ printerId }))
    const { createManagedEndpoint } = fakeEndpoint()

    const transport = await createPrinterTransportForSelection(
      { kind: 'managed-iroh', printerId: 'printer-fake-2' },
      { handoffSelectedPrinter, createManagedEndpoint }
    )

    expect(transport).toBeInstanceOf(ManagedIrohPrinterTransport)
    expect(handoffSelectedPrinter).toHaveBeenCalledWith('printer-fake-2')
    transport.close()
  })
})
