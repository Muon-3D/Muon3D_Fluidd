/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-6283 (A): the choice of address, and the checks, behind connecting to a printer by its LAN address.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activateLocalPrinter, noteDifferentPrinter } from '../activate'
import { lanFetch, localNetworkPermission } from '../discovery'
import {
  connectByAddress, directCandidates, directFailure, directHttp, directInstance, identityMatches, isPrivateAddress, lnaSupported, stillTheSamePrinter, urlHost
} from '../direct-address'
import { byAddressLabel, directAddressState } from '../direct-address-state'
import { knownAddresses, rememberAddresses } from '../known-addresses'
import { allowPlain, forgetPlainMemory, plainChosen, plainKey } from '../plain-choice'
import { plainIsOver } from '../plain-over'
import store from '@/store'

vi.mock('../activate', () => ({ activateLocalPrinter: vi.fn(), noteDifferentPrinter: vi.fn(), openUnderWay: () => false }))
// The service's own list never comes from the network here: a unit test that asked the real service was red whenever its
// answer took over a second (25 Dec 2026, on develop, after KAN-13896).
vi.mock('../discovery', async (orig) => ({ ...(await orig<object>()), lanFetch: vi.fn(), localNetworkPermission: vi.fn(), refreshCloudNearby: vi.fn(async () => {}) }))

const activate = vi.mocked(activateLocalPrinter)
const fetchLan = vi.mocked(lanFetch)
const permission = vi.mocked(localNetworkPermission)

const ID = 'ab12'.repeat(16)
const identity = (over: Record<string, unknown> = {}) => ({ ok: true, json: async () => ({ result: { name: 'Sloe b26d', endpoint_id: ID, ...over } }) }) as unknown as Response

function agent (ua: string) {
  vi.stubGlobal('navigator', { ...navigator, userAgent: ua })
}
function chrome (major: number) {
  agent(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`)
}

beforeEach(() => {
  forgetPlainMemory()
  sessionStorage.clear()
  vi.unstubAllGlobals()
  activate.mockReset()
  fetchLan.mockReset()
  permission.mockReset()
  permission.mockResolvedValue('granted')
  directAddressState.host = null
  directHttp.fromHttps = true
  chrome(150)
})

describe('with the switch off, the https page never fetches an http address (KAN-9478)', () => {
  it('makes no request at all, and says the browser is not tried', async () => {
    directHttp.fromHttps = false
    expect(lnaSupported()).toBe(false)
    await expect(connectByAddress({ addrs: ['192.168.137.44'], label: 'Newt', printerId: ID })).resolves.toEqual({ ok: false, why: 'unsupported' })
    expect(fetchLan).not.toHaveBeenCalled()
    expect(activate).not.toHaveBeenCalled()
  })
})

describe('which addresses are private', () => {
  it.each(['10.0.0.5', '172.16.0.1', '172.31.255.254', '192.168.137.178', '169.254.10.20', '100.64.0.1', '100.127.255.254', 'fd12:3456::1', 'fc00::2', 'fe80::1'])('%s is', a => {
    expect(isPrivateAddress(a)).toBe(true)
  })
  it.each(['8.8.8.8', '172.32.0.1', '172.15.0.1', '192.169.1.1', '11.0.0.1', '100.63.255.254', '100.128.0.1', '1.2.3.4.5', '010.0.0.1', '256.1.1.1', '2001:db8::1', '2606:4700::1', 'muon3d.local', 'evil.example.com', '192.168.1.1/x', '', null, 42])('%s is not', a => {
    expect(isPrivateAddress(a)).toBe(false)
  })
  it('keeps only private addresses, never the printer hotspot, once each', () => {
    expect(directCandidates(['10.42.0.1', '8.8.8.8', 'muon3d.local', '192.168.1.20', '192.168.1.20', null, '10.0.0.7'])).toEqual(['192.168.1.20', '10.0.0.7'])
  })
  it('keeps a printer on another machine\'s shared network: only .1 is a printer\'s own hotspot (KAN-13413)', () => {
    expect(directCandidates(['10.42.0.1', '10.42.0.17', '100.64.3.9'])).toEqual(['10.42.0.17', '100.64.3.9'])
  })
  it('brackets an IPv6 literal in a URL', () => {
    expect(urlHost('fd00::1')).toBe('[fd00::1]')
    expect(directInstance('fd00::1', 'Sloe').socketUrl).toBe('ws://[fd00::1]/websocket')
  })
})

describe('an entry whose printer the person has yet to confirm (KAN-13412)', () => {
  it('"Connect anyway" counts for its address alone: the card of the printer that answers there still asks', async () => {
    permission.mockResolvedValue('granted')
    fetchLan.mockImplementation(async () => identity())
    activate.mockResolvedValue(true)
    const HERE = '192.168.1.50'
    const key = plainKey(null, HERE)
    const asked = { addrs: [HERE], label: 'Maple', printerId: ID, endpointId: ID, key, byAddress: true }
    allowPlain(key)
    await expect(connectByAddress(asked)).resolves.toEqual({ ok: true, host: HERE })
    expect(activate).toHaveBeenCalledWith(expect.objectContaining({ apiUrl: `http://${HERE}` }), ID, undefined, key)
    expect([plainChosen(key, HERE), plainChosen(plainKey(ID, null))]).toEqual([true, false])
    await expect(connectByAddress({ addrs: [HERE], label: 'Sloe b26d', printerId: ID })).resolves.toMatchObject({ ok: false, why: 'unencrypted' })
  })

  it('is over with a secure open of the printer that answered there, though no list has that address by now', async () => {
    permission.mockResolvedValue('granted')
    fetchLan.mockImplementation(async () => identity())
    activate.mockResolvedValue(true)
    const key = plainKey(null, '192.168.1.50')
    allowPlain(key)
    await connectByAddress({ addrs: ['192.168.1.50'], label: 'Maple', printerId: ID, endpointId: ID, key, byAddress: true })
    localStorage.clear()
    plainIsOver('cd34'.repeat(16))
    expect(plainChosen(key)).toBe(true)
    plainIsOver(ID.toUpperCase())
    expect(plainChosen(key)).toBe(false)
    // Nor after a reload.
    forgetPlainMemory()
    expect(plainChosen(key)).toBe(false)
  })

  it('is over at every address the printer is known at, before anything opened there too', () => {
    const before = store.state.config.instances
    store.state.config.instances = [
      { name: 'Maple', apiUrl: 'http://192.168.1.51', socketUrl: '', active: false, stopId: ID },
      { name: 'Sloe', apiUrl: 'http://192.168.1.52', socketUrl: '', active: false, endpointId: ID },
      { name: 'Newt', apiUrl: 'http://192.168.1.53', socketUrl: '', active: false, endpointId: 'cd34'.repeat(16) }
    ]
    const keys = ['192.168.1.51', '192.168.1.52', '192.168.1.53'].map(host => plainKey(null, host))
    keys.forEach(allowPlain)
    plainIsOver(ID)
    expect(keys.map(k => plainChosen(k))).toEqual([false, false, true])
    store.state.config.instances = before
  })
})

describe('Local Network Access support', () => {
  it('Chrome and Edge 142 and newer', () => {
    chrome(142)
    expect(lnaSupported()).toBe(true)
  })
  it('older Chrome, Firefox, Safari and iOS Chrome are not tried', () => {
    chrome(130)
    expect(lnaSupported()).toBe(false)
    for (const ua of [
      'Mozilla/5.0 (Windows NT 10.0; rv:150.0) Gecko/20100101 Firefox/150.0',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/150.0.0.0 Mobile/15E148 Safari/604.1'
    ]) {
      agent(ua)
      expect(lnaSupported()).toBe(false)
    }
  })
})

describe('the printer must answer as the one expected', () => {
  const want = { ids: ['p1', ID], names: ['Sloe b26d'] }
  it('by its id, whatever the case', () => {
    expect(identityMatches({ endpoint_id: ID.toUpperCase() }, want)).toBe(true)
  })
  it('an id that is not ours is another printer, even with the same name', () => {
    expect(identityMatches({ endpoint_id: 'cd34'.repeat(16), name: 'Sloe b26d' }, want)).toBe(false)
  })
  it('an answer without an id is not a printer whose id we hold, whatever its name (KAN-12442)', () => {
    expect(identityMatches({ name: 'Sloe b26d' }, want)).toBe(false)
  })
  it('by name, only when neither side has an id', () => {
    expect(identityMatches({ name: 'sloe b26d' }, { ids: [null], names: ['Sloe b26d'] })).toBe(true)
    expect(identityMatches({ name: 'Walnut 1234' }, { ids: [null], names: ['Sloe b26d'] })).toBe(false)
  })
  it('nothing usable is not a match', () => {
    expect(identityMatches(null, want)).toBe(false)
    expect(identityMatches({}, want)).toBe(false)
    expect(identityMatches({ endpoint_id: ID }, { ids: [null, undefined], names: [] })).toBe(false)
  })
})

describe('connectByAddress, once the person pressed "Connect anyway"', () => {
  beforeEach(() => allowPlain(ID))

  it('without that press asks the network nothing and opens nothing, for a printer with no secure way too (KAN-13413)', async () => {
    forgetPlainMemory()
    sessionStorage.clear()
    fetchLan.mockResolvedValue(identity())
    expect(await connectByAddress({ label: 'Sloe b26d', printerId: ID, addrs: ['192.168.1.20'] })).toMatchObject({ ok: false, why: 'unencrypted' })
    expect(await connectByAddress({ label: 'Sloe b26d', addrs: ['192.168.1.20'] })).toMatchObject({ ok: false, why: 'unencrypted' })
    expect(fetchLan).not.toHaveBeenCalled()
    expect(activate).not.toHaveBeenCalled()
  })

  it('an anonymous 403 from the identity probe is unreachable, not a refusal of this person (KAN-12442)', async () => {
    // The probe sends no session: a printer refusing it has not refused whoever is asking, so the next route is tried.
    fetchLan.mockResolvedValueOnce(new Response('', { status: 403 }))
    await expect(connectByAddress({ addrs: ['192.168.137.44'], label: 'Newt', printerId: ID })).resolves.toEqual({ ok: false, why: 'unreachable', tried: ['192.168.137.44'] })
    expect(activate).not.toHaveBeenCalled()
  })

  const o = { label: 'Sloe b26d', printerId: ID }

  it('a browser without Local Network Access: nothing is asked of the network', async () => {
    chrome(130)
    expect(await connectByAddress({ ...o, addrs: ['192.168.1.20'] })).toEqual({ ok: false, why: 'unsupported' })
    expect(fetchLan).not.toHaveBeenCalled()
  })

  it('a public address, a name or a hotspot address is never dialled', async () => {
    expect(await connectByAddress({ ...o, addrs: ['8.8.8.8', 'evil.example.com', '10.42.0.1', '2606:4700::1'] })).toEqual({ ok: false, why: 'no-address' })
    expect(fetchLan).not.toHaveBeenCalled()
    expect(activate).not.toHaveBeenCalled()
  })

  it('permission already refused: blocked, and the browser is not asked again', async () => {
    permission.mockResolvedValue('denied')
    expect(await connectByAddress({ ...o, addrs: ['192.168.1.20'] })).toEqual({ ok: false, why: 'blocked' })
    expect(fetchLan).not.toHaveBeenCalled()
  })

  it('the person is told about the browser question before it is asked, once', async () => {
    permission.mockResolvedValue('prompt')
    fetchLan.mockResolvedValue(identity())
    activate.mockResolvedValue(true)
    const told = vi.fn()
    await connectByAddress({ ...o, addrs: ['192.168.1.20'], onAsking: told })
    expect(told).toHaveBeenCalledOnce()
    expect(told.mock.invocationCallOrder[0]).toBeLessThan(fetchLan.mock.invocationCallOrder[0])
  })

  it('connects in place over http and ws, sends nothing of the account, and records the address', async () => {
    fetchLan.mockResolvedValue(identity())
    activate.mockResolvedValue(true)
    expect(await connectByAddress({ ...o, addrs: ['8.8.8.8', '192.168.1.20'] })).toEqual({ ok: true, host: '192.168.1.20' })
    const [url, init] = fetchLan.mock.calls[0]
    expect(url).toBe('http://192.168.1.20/server/muon/identity')
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'error' })
    expect(activate).toHaveBeenCalledWith(
      expect.objectContaining({ apiUrl: 'http://192.168.1.20', socketUrl: 'ws://192.168.1.20/websocket', endpointId: ID }), ID
    )
    expect(byAddressLabel('http://192.168.1.20')).toBe('Connected on your network, without encryption')
    expect(byAddressLabel('http://192.168.1.21')).toBe('')
    expect(byAddressLabel('http://sloe.local')).toBe('')
  })

  it('opens a nearby address temporarily when Save was not selected', async () => {
    fetchLan.mockResolvedValue(identity())
    activate.mockResolvedValue(true)
    await connectByAddress({ ...o, addrs: ['192.168.1.20'], temporary: true })
    expect(activate).toHaveBeenCalledWith(expect.objectContaining({ temporary: true }), ID)
  })

  it('another printer at that address is never shown as this one', async () => {
    fetchLan.mockResolvedValue(identity({ endpoint_id: 'cd34'.repeat(16), name: 'Sloe b26d' }))
    expect(await connectByAddress({ ...o, addrs: ['192.168.1.20'] })).toEqual({ ok: false, why: 'mismatch', tried: ['192.168.1.20'] })
    expect(activate).not.toHaveBeenCalled()
    expect(directAddressState.host).toBeNull()
    // KAN-9809: the address is let go of for the printer asked for, and the printer that answered is named.
    expect(vi.mocked(noteDifferentPrinter)).toHaveBeenCalledWith(o.label, expect.any(String), '192.168.1.20', 'cd34'.repeat(16), 'Sloe b26d')
  })

  it('an address that does not answer goes on to the next, then reports unreachable', async () => {
    fetchLan.mockRejectedValueOnce(new TypeError('no route')).mockResolvedValueOnce(identity())
    activate.mockResolvedValue(true)
    expect(await connectByAddress({ ...o, addrs: ['192.168.1.20', '10.0.0.7'] })).toEqual({ ok: true, host: '10.0.0.7' })
    fetchLan.mockReset()
    fetchLan.mockRejectedValue(new TypeError('no route'))
    expect(await connectByAddress({ ...o, addrs: ['192.168.1.20'] })).toEqual({ ok: false, why: 'unreachable', tried: ['192.168.1.20'] })
  })

  it('a request that fails because the person said no is blocked', async () => {
    permission.mockResolvedValueOnce('prompt').mockResolvedValue('denied')
    fetchLan.mockRejectedValue(new TypeError('blocked'))
    expect(await connectByAddress({ ...o, addrs: ['192.168.1.20'] })).toEqual({ ok: false, why: 'blocked' })
  })

  it('the printer would not open after it answered: failed, nothing recorded', async () => {
    fetchLan.mockResolvedValue(identity())
    activate.mockResolvedValue(false)
    expect(await connectByAddress({ ...o, addrs: ['192.168.1.20'] })).toEqual({ ok: false, why: 'failed', tried: ['192.168.1.20'] })
    expect(directAddressState.host).toBeNull()
  })
})

/** The laptop, 22 Dec: Ferret saved at 192.168.2.3, now at 192.168.137.177, with no certificate so no secure name. */
describe('a saved printer whose address moved (KAN-12442)', () => {
  const FERRET = 'fe44'.repeat(16)
  const o = { label: 'Ferret · 80ED', printerId: FERRET, addrs: ['muon-ferret-80ed.local', '192.168.137.177', '192.168.2.3'] }
  const says = (id: string, over = {}) => identity({ endpoint_id: id, name: 'Ferret', display: 'Ferret · 80ED', derived_name: 'ferret', suffix: '80ed', ...over })
  const at = (hosts: Record<string, Response>) => fetchLan.mockImplementation((url: string) => {
    const host = new URL(url).hostname
    return hosts[host] ? Promise.resolve(hosts[host]) : Promise.reject(new TypeError('Failed to fetch'))
  })
  const saved = () => store.state.config.instances.map(i => [i.apiUrl, i.mdnsHost])

  beforeEach(() => {
    localStorage.clear()
    vi.mocked(noteDifferentPrinter).mockReset()
    activate.mockResolvedValue(true)
    allowPlain(FERRET)
    allowPlain('host muon-ferret-80ed.local')
    store.state.config.instances = [{ name: 'Ferret · 80ED', apiUrl: 'http://192.168.2.3', socketUrl: 'ws://192.168.2.3/websocket', active: false, endpointId: FERRET }]
  })

  it('opens it where it is, and the saved entry has moved, with its .local name, before it opens', async () => {
    at({ '192.168.137.177': says(FERRET) })
    let whenOpened: unknown
    activate.mockImplementation(async () => { whenOpened = saved(); return true })
    expect(await connectByAddress(o)).toEqual({ ok: true, host: '192.168.137.177' })
    expect(activate).toHaveBeenCalledWith(expect.objectContaining({ apiUrl: 'http://192.168.137.177', mdnsHost: 'muon-ferret-80ed.local', endpointId: FERRET }), FERRET)
    // One entry: opening would have added a second beside the stale one.
    expect(whenOpened).toEqual([['http://192.168.137.177', 'muon-ferret-80ed.local']])
  })

  it('opens it by its .local name when that is all that answers', async () => {
    at({ 'muon-ferret-80ed.local': says(FERRET) })
    expect(await connectByAddress(o)).toEqual({ ok: true, host: 'muon-ferret-80ed.local' })
    expect(saved()).toEqual([['http://muon-ferret-80ed.local', 'muon-ferret-80ed.local']])
  })

  it('another printer at the old address is passed over, silently, when the right one answers', async () => {
    at({ '192.168.2.3': says('0ce1'.repeat(16)), '192.168.137.177': says(FERRET) })
    expect(await connectByAddress(o)).toMatchObject({ ok: true, host: '192.168.137.177' })
    expect(noteDifferentPrinter).not.toHaveBeenCalled()
  })

  it('only another printer answers: nothing opens, nothing moves, and it is named', async () => {
    at({ '192.168.2.3': says('0ce1'.repeat(16), { display: 'Cutter · 1A2B' }) })
    expect(await connectByAddress(o)).toMatchObject({ ok: false, why: 'mismatch' })
    expect(activate).not.toHaveBeenCalled()
    expect(saved()).toEqual([['http://192.168.2.3', undefined]])
    expect(noteDifferentPrinter).toHaveBeenCalledWith('Ferret · 80ED', FERRET, '192.168.2.3', '0ce1'.repeat(16), 'Cutter · 1A2B')
  })

  it('an entry saved before ids were kept opens only for a printer with its whole name', async () => {
    store.state.config.instances = [{ name: 'Ferret · 80ED', apiUrl: 'http://192.168.2.3', socketUrl: 'ws://192.168.2.3/websocket', active: false }]
    at({ '192.168.2.3': says('0ce1'.repeat(16), { derived_name: 'cutter', suffix: '1a2b' }) })
    expect(await connectByAddress({ ...o, printerId: null })).toMatchObject({ ok: false, why: 'mismatch' })
    at({ '192.168.137.177': says(FERRET) })
    expect(await connectByAddress({ ...o, printerId: null })).toMatchObject({ ok: true })
    expect(store.state.config.instances[0]).toMatchObject({ apiUrl: 'http://192.168.137.177', endpointId: FERRET })
  })

  it('a newer open while it looked: opens nothing and moves nothing', async () => {
    at({ '192.168.137.177': says(FERRET) })
    expect(await connectByAddress({ ...o, isCurrent: () => false })).toEqual({ ok: false, why: 'stale' })
    expect(activate).not.toHaveBeenCalled()
    expect(saved()).toEqual([['http://192.168.2.3', undefined]])
  })

  it('a newer open while it opened: stale, not a failure to report', async () => {
    at({ '192.168.137.177': says(FERRET) })
    let current = true
    activate.mockImplementation(async () => { current = false; return false })
    expect(await connectByAddress({ ...o, isCurrent: () => current })).toEqual({ ok: false, why: 'stale' })
  })

  it('the browser asked and was not told yes', async () => {
    permission.mockResolvedValue('prompt')
    at({})
    expect(await connectByAddress(o)).toMatchObject({ ok: false, why: 'asking' })
  })

  describe('what the person is told', () => {
    const told = (why: string, tried?: string[]) => directFailure('Ferret', { why, tried })
    it('where it was looked for, and what to do next', () => {
      expect(told('unreachable', o.addrs)).toEqual({
        line: "Couldn't find Ferret on this network. Tried muon-ferret-80ed.local, 192.168.137.177 and 192.168.2.3.",
        detail: 'Check that it\'s on and on the same network as this device, then try again, or remove it here and add it again.'
      })
    })
    it('the permission by name when that is what stopped it, refused or not yet given', () => {
      expect(told('blocked')?.detail).toContain('Allow "Local network access" for control.muon3d.com')
      expect(told('asking')?.detail).toContain('choose Allow when the browser asks')
      // KAN-14059: never the printer's own address as the way in.
      for (const why of ['blocked', 'asking', 'unsupported', 'failed']) expect(JSON.stringify(told(why, o.addrs))).not.toMatch(/own page|http:/)
      expect(told('unsupported')?.detail).toContain('use the Muon3D app, or open this page in Chrome on a computer')
    })
    it('what to do next when another printer has the old address, and nothing when a newer open took over', () => {
      expect(told('mismatch')?.detail).toContain('add it again')
      expect(told('stale')).toBeNull()
    })
  })
})

describe('a slow `.local` name is only for finding the printer (KAN-13896)', () => {
  const ID13896 = 'cd13'.repeat(16)
  const NAME = 'muon-ferret-80ed.local'
  const IP = '192.168.2.3'
  const o = { label: 'Ferret · 80ED', printerId: ID13896, addrs: [NAME, IP] }
  const says = (id = ID13896) => identity({ endpoint_id: id, name: 'Ferret', derived_name: 'ferret', suffix: '80ed' })
  const after = (ms: number, response: Response) => () => new Promise<Response>(resolve => setTimeout(resolve, ms, response))
  const reports = (address: string) => async () => ({ ok: true, json: async () => ({ result: { system_info: { network: { wlan0: { ip_addresses: [{ family: 'ipv4', address }] } } } } }) }) as unknown as Response
  /** Each host answers as given, by host and path; anything else is not there. */
  const at = (answers: Record<string, () => Promise<Response>>) => fetchLan.mockImplementation((url: string) => {
    const { hostname, pathname } = new URL(url)
    const answer = answers[pathname === '/machine/system_info' ? `${hostname}${pathname}` : hostname]
    return answer ? answer() : Promise.reject(new TypeError('Failed to fetch'))
  })
  const saved = (apiUrl: string) => [{ name: 'Ferret · 80ED', apiUrl, socketUrl: `${apiUrl.replace(/^http/, 'ws')}/websocket`, active: false, endpointId: ID13896 }]

  let clock = Date.now()
  let now: { mockRestore: () => void }
  afterEach(() => now.mockRestore())

  beforeEach(() => {
    // Past the gap between two searches.
    now = vi.spyOn(Date, 'now').mockReturnValue(clock += 60_000)
    localStorage.clear()
    activate.mockResolvedValue(true)
    allowPlain(ID13896)
    store.state.config.instances = []
  })

  it('a name that hangs holds nothing up while the numeric address answers', async () => {
    at({ [NAME]: after(6000, says()), [IP]: after(0, says()) })
    expect(await connectByAddress(o)).toEqual({ ok: true, host: IP })
  })

  it('the name answering first still opens by the numeric address that proves itself', async () => {
    at({ [NAME]: after(0, says()), [IP]: after(20, says()) })
    expect(await connectByAddress(o)).toEqual({ ok: true, host: IP })
    expect(activate).toHaveBeenCalledWith(expect.objectContaining({ apiUrl: `http://${IP}`, mdnsHost: NAME }), ID13896)
  })

  it('a numeric address that is another printer is let go, and the name is used', async () => {
    rememberAddresses(ID13896, [IP])
    at({ [NAME]: after(20, says()), [IP]: after(0, says('ee'.repeat(32))) })
    expect(await connectByAddress(o)).toEqual({ ok: true, host: NAME })
    expect(knownAddresses(ID13896)).toEqual([])
  })

  it('opens by the name when only that is known, and keeps the address it reports once that has proven itself', async () => {
    at({ [NAME]: after(0, says()), [`${NAME}/machine/system_info`]: reports(IP), [IP]: after(0, says()) })
    expect(await connectByAddress({ ...o, addrs: [NAME] })).toEqual({ ok: true, host: NAME })
    await vi.waitFor(() => expect(knownAddresses(ID13896)).toEqual([IP]))
  })

  it('with no id nothing is proven, and the first answer is taken as before', async () => {
    allowPlain(plainKey(null, NAME))
    at({ [NAME]: after(0, identity({ endpoint_id: '', name: 'Ferret' })), [IP]: after(20, identity({ endpoint_id: '', name: 'Ferret' })) })
    expect(await connectByAddress({ label: 'Ferret', addrs: [NAME, IP] })).toEqual({ ok: true, host: NAME })
  })

  it('a saved entry that leaves its name for a numeric address keeps the name, and stays one', async () => {
    store.state.config.instances = saved(`http://${NAME}`)
    at({ [IP]: after(0, identity({ endpoint_id: ID13896 })) })
    await connectByAddress(o)
    expect(store.state.config.instances.map(i => [i.apiUrl, i.mdnsHost])).toEqual([[`http://${IP}`, NAME]])
  })

  it('after a drop, a printer that is back at its numeric address stays on it', async () => {
    store.state.config.instances = [{ ...saved(`http://${IP}`)[0], mdnsHost: NAME }]
    store.state.config.apiUrl = `http://${IP}`
    let asked = 0
    at({ [NAME]: after(0, says()), [IP]: () => asked++ ? after(20, says())() : Promise.reject(new TypeError('Failed to fetch')) })
    expect(await stillTheSamePrinter(`ws://${IP}/websocket`, ID13896, 'Ferret · 80ED')).toBe('silent')
    await vi.waitFor(() => expect(asked).toBe(2))
    await new Promise(resolve => setTimeout(resolve, 60))
    expect(activate).not.toHaveBeenCalled()
    store.state.config.apiUrl = ''
  })

  it('after a drop, a silent numeric address has the printer looked for by its name', async () => {
    store.state.config.instances = [{ ...saved(`http://${IP}`)[0], mdnsHost: NAME }]
    store.state.config.apiUrl = `http://${IP}`
    at({ [NAME]: after(0, says()) })
    expect(await stillTheSamePrinter(`ws://${IP}/websocket`, ID13896, 'Ferret · 80ED')).toBe('silent')
    await vi.waitFor(() => expect(activate).toHaveBeenCalledWith(expect.objectContaining({ apiUrl: `http://${NAME}` }), ID13896, expect.any(Function), undefined, true))
    store.state.config.apiUrl = ''
  })
})
