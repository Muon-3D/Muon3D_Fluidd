/**
 * KAN-12380: a printer that answered and refused this person is not "can't reach". Control says it has no
 * permission, and does not offer muon3d.local or another route, which would be refused the same way.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PrinterEntriesMixin from '../printer-entries'
import * as cloudStateModule from '@/services/muon-cloud/state'
import { activateCloudPrinter } from '@/services/muon-cloud/activate'
import { noPermissionProblem, permissionRefused } from '@/services/managed-transport/refusal'
import { stopUsingBluetoothFor } from '@/services/muon-ble/link'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

vi.mock('@/services/muon-cloud/activate', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-cloud/activate')>(),
  activateCloudPrinter: vi.fn(async () => {})
}))
const activate = vi.mocked(activateCloudPrinter)

type Fn = (this: unknown, ...a: unknown[]) => unknown
const methods = (PrinterEntriesMixin as unknown as { options: { methods: Record<string, Fn> } }).options.methods

const entry = (): DirectoryEntry => ({
  key: 'cloud:newt',
  section: 'cloud',
  name: 'Newt',
  endpointId: 'newt',
  health: 'online',
  detail: '',
  host: null,
  active: null,
  linkedTo: 'shared',
  saved: [],
  cloud: { id: 'newt', online: true } as DirectoryEntry['cloud']
} as unknown as DirectoryEntry)

const component = () => {
  const c = {
    busyKey: null as string | null,
    openingRoute: null as unknown,
    holdKey: null as string | null,
    notice: null as string | null,
    askMuonLocal: false,
    refusedKey: null as string | null,
    routeProblem: null as { line: string, detail?: string, choices: unknown[] } | null,
    routeProblemUrl: null as string | null,
    routeProblemEntry: null as unknown,
    $store: { state: { socket: { open: false, ready: false } } },
    $emit: vi.fn(),
    afterOpen: vi.fn(),
    failRoute: vi.fn(),
    run: methods.run,
    noPermission: methods.noPermission,
    connectCloud: methods.connectCloud
  }
  return c
}

// What muon-link and the Aux API answer when they refuse: a 403 with the Aux API's code, or muon-link's words.
const forbidden = () => Object.assign(new Error('Request failed with status code 403'), { response: { status: 403, data: { error: 'owner_only' } } })
const policyWords = () => new Error('muon-link policy refused `server.config`: not on the remote allowlist; unlisted endpoints are Owner-only by default')

const drop = vi.spyOn(cloudStateModule, 'dropCloudConnection').mockImplementation(() => {})

beforeEach(() => { activate.mockReset() })
afterEach(() => { stopUsingBluetoothFor('newt'); drop.mockClear() })

describe('permissionRefused', () => {
  it('is a 403, or muon-link policy words', () => {
    expect(permissionRefused(forbidden())).toBe(true)
    expect(permissionRefused({ status: 403 })).toBe(true)
    expect(permissionRefused(policyWords())).toBe(true)
  })

  it('is not a sign-in problem, a timeout, or a printer that did not answer', () => {
    expect(permissionRefused({ response: { status: 401 } })).toBe(false)
    expect(permissionRefused(new Error('The printer didn\'t open in time'))).toBe(false)
    expect(permissionRefused(new Error('connection closed'))).toBe(false)
    expect(permissionRefused(null)).toBe(false)
  })
})

describe('a printer that refused this person (KAN-12380)', () => {
  it('says so, in place of the muon3d.local question, when Auto opened it over Muon3D', async () => {
    activate.mockRejectedValue(forbidden())
    const c = component()
    const opened = await methods.openCloudEntry.call(c, entry())
    expect(opened).toBe(false)
    expect(c.askMuonLocal).toBe(false)
    expect(c.routeProblem).toEqual({ ...noPermissionProblem('Newt'), choices: [] })
    expect(c.routeProblem!.line).toBe("You don't have permission to use Newt.")
  })

  it('says so, in place of "Couldn\'t connect over Muon3D", when the person picked Muon3D', async () => {
    activate.mockRejectedValue(policyWords())
    const c = component()
    await methods.connectCloud.call(c, entry(), 'relay')
    expect(c.failRoute).not.toHaveBeenCalled()
    expect(c.routeProblem?.line).toBe("You don't have permission to use Newt.")
  })

  it('still asks about muon3d.local when the printer did not answer', async () => {
    activate.mockRejectedValue(new Error('connection closed'))
    const c = component()
    await methods.openCloudEntry.call(c, entry())
    expect(c.askMuonLocal).toBe(true)
    expect(c.routeProblem).toBeNull()
  })

  it('forgets the refusal on the next try of that printer', async () => {
    activate.mockRejectedValueOnce(forbidden()).mockRejectedValueOnce(new Error('connection closed'))
    const c = component()
    await methods.openCloudEntry.call(c, entry())
    c.routeProblem = null
    await methods.openCloudEntry.call(c, entry())
    expect(c.askMuonLocal).toBe(true)
    expect(c.routeProblem).toBeNull()
  })
})
