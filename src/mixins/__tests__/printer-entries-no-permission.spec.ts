/**
 * KAN-12380: a printer that answered and refused this person is not "can't reach". Control says it has no
 * permission, and does not offer muon3d.local or another route, which would be refused the same way.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PrinterEntriesMixin from '../printer-entries'
import * as cloudStateModule from '@/services/muon-cloud/state'
import { activateCloudPrinter, activateLocalPrinter } from '@/services/muon-cloud/activate'
import { noPermissionProblem, permissionRefused, PrinterAccessRefused } from '@/services/managed-transport/refusal'
import { stopUsingBluetoothFor } from '@/services/muon-ble/link'
import { chooseRouteMode, routeMode } from '@/services/muon-cloud/route-choice'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

vi.mock('@/services/muon-cloud/activate', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-cloud/activate')>(),
  activateCloudPrinter: vi.fn(async () => {}),
  activateLocalPrinter: vi.fn()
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
    routeProblemEntry: null as unknown,
    $store: { state: { socket: { open: false, ready: false } } },
    $emit: vi.fn(),
    afterOpen: vi.fn(),
    failRoute: vi.fn(),
    run: methods.run,
    localInstance: methods.localInstance,
    connectCloud: methods.connectCloud
  }
  return c
}

// What muon-link and the Aux API answer when they refuse: a 403 with the Aux API's code, or muon-link's words.
const forbidden = () => Object.assign(new Error('Request failed with status code 403'), { response: { status: 403, data: { error: 'owner_only' } } })
const policyWords = () => new Error('muon-link policy refused `server.config`: not on the remote allowlist; unlisted endpoints are Owner-only by default')

const drop = vi.spyOn(cloudStateModule, 'dropCloudConnection').mockImplementation(() => {})

beforeEach(() => { activate.mockReset(); chooseRouteMode('newt', 'auto') })
afterEach(() => { stopUsingBluetoothFor('newt'); drop.mockClear() })

describe('permissionRefused', () => {
  it('is a 403, or muon-link policy words', () => {
    expect(permissionRefused(forbidden())).toBe(true)
    expect(permissionRefused({ status: 403 })).toBe(true)
    expect(permissionRefused(policyWords())).toBe(true)
  })

  it('is not a 403 the gate gives for something other than this person\'s role (LAN_GATE_CONTRACT section 10)', () => {
    for (const code of ['origin_not_allowed', 'claim_rejected']) {
      expect(permissionRefused({ status: 403, body: { error: code } })).toBe(false)
      expect(permissionRefused({ response: { status: 403, data: { error: code, message: 'x' } } })).toBe(false)
      expect(permissionRefused({ status: 403, message: `{"error":"${code}"}` })).toBe(false)
      expect(permissionRefused({ status: 403, code })).toBe(false)
    }
  })

  it('is not a sign-in problem, a timeout, or a printer that did not answer', () => {
    expect(permissionRefused({ response: { status: 401 } })).toBe(false)
    expect(permissionRefused(new Error('The printer didn\'t open in time'))).toBe(false)
    expect(permissionRefused(new Error('connection closed'))).toBe(false)
    expect(permissionRefused(null)).toBe(false)
  })
})

describe('a printer that refused this person (KAN-12380)', () => {
  it('says so, in place of the muon3d.local question, when Auto opened it over the cloud', async () => {
    activate.mockRejectedValue(forbidden())
    const c = component()
    const opened = await methods.openCloudEntry.call(c, entry())
    expect(opened).toBe(false)
    expect(c.askMuonLocal).toBe(false)
    expect(c.routeProblem).toEqual(noPermissionProblem('newt'))
    expect(c.routeProblem!.line).toBe("You don't have access to this printer")
  })

  it('says so, in place of "Couldn\'t connect over the cloud", when the person picked Muon3D', async () => {
    activate.mockRejectedValue(policyWords())
    const c = component()
    await methods.connectCloud.call(c, entry(), 'relay')
    expect(c.failRoute).not.toHaveBeenCalled()
    expect(c.routeProblem?.line).toBe("You don't have access to this printer")
  })

  // KAN-12575: the printer's own address refused a request that carried no Muon3D session (activateLocalPrinter says so
  // with PrinterAccessRefused): that is not "no access". The account route is tried, and only its refusal is.
  describe('a refusal at the printer\'s own address', () => {
    const local = (host: string) => ({ ...entry(), cloud: undefined, host, section: 'local' })

    it.each(['192.168.1.24', 'newt.local', '10.42.0.1'])('with no account route at %s says nothing of access', async host => {
      vi.mocked(activateLocalPrinter).mockRejectedValueOnce(new PrinterAccessRefused())
      const c = component()
      await methods.connectLocal.call(c, local(host))
      expect(c.routeProblem).toBeNull()
      expect(activate).not.toHaveBeenCalled()
    })

    it('tries the account route when the account holds the printer online, and opens it', async () => {
      vi.mocked(activateLocalPrinter).mockRejectedValueOnce(new PrinterAccessRefused())
      const c = component()
      await methods.connectLocal.call(c, { ...entry(), host: '192.168.1.24', section: 'local' })
      expect(activate).toHaveBeenCalledWith('newt')
      expect(c.routeProblem).toBeNull()
      // The 'lan' hold of the click does not stay on a route that was refused: a later drop still fails over.
      expect(routeMode('newt')).toBe('auto')
    })

    it('shows "no access" only when the account route itself refuses', async () => {
      vi.mocked(activateLocalPrinter).mockRejectedValueOnce(new PrinterAccessRefused())
      activate.mockRejectedValue(forbidden())
      const c = component()
      await methods.connectLocal.call(c, { ...entry(), host: '192.168.1.24', section: 'local' })
      expect(c.routeProblem).toEqual(noPermissionProblem('newt'))
    })

    it('keeps a 403 that did not come from the printer\'s own address as "no access"', async () => {
      vi.mocked(activateLocalPrinter).mockRejectedValueOnce(forbidden())
      const c = component()
      await methods.connectLocal.call(c, local('192.168.1.24'))
      expect(c.routeProblem).toEqual(noPermissionProblem('newt'))
    })
  })

  it('handles Bluetooth even when Auto went straight to the nearby printer', async () => {
    activate.mockRejectedValueOnce(policyWords())
    const c = component()
    const device = { addEventListener () {}, removeEventListener () {} }
    await methods.connectCloud.call(c, entry(), device, true)
    expect(c.routeProblem).toEqual(noPermissionProblem('newt'))
    expect(c.failRoute).not.toHaveBeenCalled()
  })

  it('does not let a late refusal replace the next printer', async () => {
    const c = component()
    let fail!: (error: Error) => void
    const first = c.run('old', () => new Promise((_resolve, reject) => { fail = reject }))
    await c.run('new', async () => true, true)
    fail(forbidden())
    await first
    expect(c.routeProblem).toBeNull()
  })

  it('still asks about muon3d.local when the printer did not answer', async () => {
    activate.mockRejectedValue(new Error('connection closed'))
    const c = component()
    await methods.openCloudEntry.call(c, entry())
    expect(c.askMuonLocal).toBe(true)
    expect(c.failRoute).toHaveBeenCalledOnce()
    expect(c.routeProblem).toBeNull()
  })

  it('forgets the refusal on the next try of that printer', async () => {
    activate.mockRejectedValueOnce(forbidden()).mockRejectedValueOnce(new Error('connection closed'))
    const c = component()
    await methods.openCloudEntry.call(c, entry())
    c.routeProblem = null
    await methods.openCloudEntry.call(c, entry())
    expect(c.askMuonLocal).toBe(true)
    expect(c.failRoute).toHaveBeenCalledOnce()
    expect(c.routeProblem).toBeNull()
  })
})
