/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9478 (B, C): what the printer's page says for each way a local open fails or waits.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../activate', () => ({ activateLocalPrinter: vi.fn(), activateCloudPrinter: vi.fn(), activationState: { pairing: null as string | null } }))

const { ownPageUrl, cantFindLine, openFailureLine, permissionLine, LOCAL_ACCESS_BLOCKED, NOT_ON_YOUR_NETWORK, moveSavedTo } = await import('../connect-in-place')
const { LNA_PREPROMPT } = await import('../direct-address')
const { discoveryState } = await import('../discovery')
const { default: store } = await import('@/store')

const ID = 'ead9ead9'.repeat(8)
const NAME = 'zjojhyrfupejxhzzjsuw.muonlan.net'

beforeEach(() => {
  discoveryState.cloud = []
  discoveryState.cloudChecked = true
})

describe('openFailureLine', () => {
  it('a name that does not resolve for a printer beside this browser says so, with both fixes', () => {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (Windows NT 10.0) Chrome/150.0.0.0 Safari/537.36' })
    discoveryState.cloud = [{ printerId: ID, name: 'Newt ead9', model: 'M1', linked: false, localAddrs: ['192.168.137.44'], secureName: NAME }]
    const line = openFailureLine({ why: 'unreachable', printerId: ID, label: 'Newt', secureName: NAME })
    expect(line).toBe(cantFindLine('Newt', NAME))
    expect(line).toContain(`Newt's local address (${NAME})`)
    expect(line).toContain("Turn off Chrome's Secure DNS (Settings › Privacy and security › Security)")
    expect(line).toContain("allow muonlan.net in your router's DNS rebind exceptions")
  })
  it('a refused permission is the list page line', () => {
    expect(openFailureLine({ why: 'blocked', printerId: ID, label: 'Newt', secureName: NAME })).toBe(LOCAL_ACCESS_BLOCKED)
  })
  it('a printer the service does not put beside this browser is on another network', () => {
    expect(openFailureLine({ why: 'unreachable', printerId: ID, label: 'Newt', secureName: NAME })).toBe(NOT_ON_YOUR_NETWORK)
  })
  it('anything else adds nothing', () => {
    discoveryState.cloudChecked = false
    expect(openFailureLine({ why: 'failed', printerId: ID, label: 'Newt', secureName: NAME })).toBeNull()
  })
})

describe('permissionLine', () => {
  it('denied and prompt read as the list page does; granted and unknown say nothing', () => {
    expect(permissionLine('denied')).toBe(LOCAL_ACCESS_BLOCKED)
    expect(permissionLine('prompt')).toBe(LNA_PREPROMPT)
    expect(permissionLine('granted')).toBeNull()
    expect(permissionLine('unknown')).toBeNull()
  })

  it('KAN-13772: Safari and Firefox are not told that Chrome will ask', () => {
    for (const ua of ['Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', 'Mozilla/5.0 (Macintosh; rv:140.0) Gecko/20100101 Firefox/140.0']) {
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
      expect(permissionLine('prompt')).toBeNull()
      expect(permissionLine('denied')).toBe(LOCAL_ACCESS_BLOCKED)
      vi.restoreAllMocks()
    }
  })
})

describe('moveSavedTo', () => {
  it('moves each older http entry for the printer to the working address, with the id an old entry lacked', () => {
    const dispatch = vi.spyOn(store, 'dispatch').mockResolvedValue(undefined as never)
    discoveryState.cloud = [{ printerId: ID, name: 'Newt ead9', model: 'M1', linked: false, localAddrs: ['192.168.137.44'], secureName: NAME }]
    store.state.config.instances = [
      { name: 'a', apiUrl: 'http://10.9.9.9', socketUrl: 'ws://10.9.9.9/websocket', active: true, endpointId: ID },
      { name: 'Newt', apiUrl: 'http://192.168.137.44', socketUrl: 'ws://192.168.137.44/websocket', active: false },
      { name: 'c', apiUrl: 'http://10.1.1.1', socketUrl: 'ws://10.1.1.1/websocket', active: false, endpointId: 'other' }
    ]
    moveSavedTo({ name: 'Newt', apiUrl: `https://${NAME}`, socketUrl: `wss://${NAME}/websocket`, active: true }, ID)
    const urls = dispatch.mock.calls.map(c => (c[1] as { apiUrl: string }).apiUrl)
    expect(urls).toEqual(['http://10.9.9.9', 'http://192.168.137.44'])
    expect(dispatch.mock.calls[1][1]).toMatchObject({ changes: { apiUrl: `https://${NAME}`, endpointId: ID } })
    store.state.config.instances = []
  })
})

describe('ownPageUrl (KAN-3935)', () => {
  it('is the http address when the name did not resolve, and the secure name only for a refused permission', () => {
    discoveryState.cloud = [{ printerId: ID, name: 'Newt ead9', model: 'M1', linked: false, localAddrs: ['192.168.137.44'], secureName: NAME }]
    expect(ownPageUrl(ID)).toBe('http://192.168.137.44/newt-ead9')
    expect(ownPageUrl(ID, true)).toBe(`https://${NAME}/newt-ead9`)
    discoveryState.cloud = [{ printerId: ID, name: 'Newt ead9', model: 'M1', linked: false, localAddrs: ['192.168.137.44'], secureName: null }]
    expect(ownPageUrl(ID)).toBe('http://192.168.137.44/newt-ead9')
  })
})
