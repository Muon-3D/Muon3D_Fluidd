/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-13413: what the printer's page says when there is no secure connection. One reason, never guessed; "Can be opened"
 * only where the printer has answered; "Connect anyway" is the one press that is consent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLocalVue, mount } from '@vue/test-utils'
import Vue from 'vue'
import Vuetify from 'vuetify'

import PrinterOpening from '../PrinterOpening.vue'
import { activationState } from '@/services/muon-cloud/activate'
import { cloudState } from '@/services/muon-cloud/state'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { forgetTries, noteHere, noteLanTry, noteNameTry } from '@/services/muon-cloud/secure-tries'
import { noteCloudUnreachable, resetCloudOutage } from '@/services/muon-cloud/outage'
import { networkState } from '@/services/connection/network'
import { openingStands } from '@/services/connection/standing'
import type { SecureReach } from '@/services/muon-cloud/secure-head-start'

const page = vi.hoisted(() => ({
  open: vi.fn(() => Promise.resolve(true)),
  state: null as any,
  /** The printer the page names, and its stop is for. */
  target: { kind: 'local', slug: 'maple-e5ca', instance: { name: 'Maple' } } as object
}))
vi.mock('@/services/printer-pages', async () => {
  const { default: Vue } = await import('vue')
  page.state = Vue.observable({ missing: null, notOpened: null as unknown, reason: null, refused: null, choices: null, looking: null })
  return {
    unsavedFor: () => ({ id: 'a1'.repeat(32), name: 'M1' }),
    openPrinterAt: page.open,
    openChosen: vi.fn(),
    printerPagesState: page.state,
    nameOnPage: () => 'Maple',
    printerOnPage: () => page.target,
    resolveSlug: () => ({ kind: 'local', slug: 'maple-e5ca', instance: { name: 'Maple' } })
  }
})
vi.mock('@/services/muon-ble/pairing', () => ({ startPairing: vi.fn() }))

Vue.use(Vuetify)
const localVue = createLocalVue()

const ID = 'a1'.repeat(32)
const NAME = 'abcdefghijklmnopqrst.muonlan.net'
const row = (over: object = {}) => ({ printerId: ID, name: 'Maple', model: 'M1', linked: false, localAddrs: ['192.168.2.7'], secureName: NAME, wt: null, ...over })

const offer = (over: object = {}, top: object = {}) => {
  page.state.notOpened = {
    slug: 'maple-e5ca',
    line: 'x',
    page: null,
    ask: true,
    action: 'Connect anyway',
    link: ID,
    trying: false,
    plain: { id: ID, label: 'Maple', hosts: ['192.168.2.7'], reach: 'yes', said: null, looking: true, ...over },
    ...top
  }
}
const show = () => mount(PrinterOpening, { localVue, vuetify: new Vuetify(), propsData: { slug: 'maple-e5ca' }, stubs: ['router-link', 'link-printer-dialog'] })
/** "Its secure address…": the reason as it stands behind "Why?". */
const whole = (because: string) => `${because[0].toUpperCase()}${because.slice(1)}.`
const tid = (w: ReturnType<typeof show>, id: string) => w.find(`[data-tid="${id}"]`)
const said = (w: ReturnType<typeof show>, id: string) => tid(w, id).text().replace(/\s+/g, ' ')
const name = async (reach: SecureReach) => { noteNameTry(ID, Promise.resolve(reach), NAME); await new Promise(resolve => setTimeout(resolve)) }

beforeEach(() => {
  forgetTries()
  page.open.mockClear()
  cloudState.printers = []
  activationState.switching = null
  activationState.pairing = null
  activationState.error = null
  Object.assign(discoveryState, { cloud: [row()], cloudChecked: true, cloudAt: Date.now(), cloudFailed: false })
  Object.assign(window, { WebTransport: class {} })
})
afterEach(() => {
  delete (window as any).WebTransport
  delete (navigator as any).bluetooth
})
const withBluetooth = () => Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice: vi.fn() } })

type Case = [what: string, arrange: () => unknown, because: string]

describe('the sentence, one reason each', () => {
  const hash = { wt: { port: 7128, cert_hashes: ['h'] } }
  it.each<Case>([
    ['nothing answered yet', () => noteNameTry(ID, new Promise(() => {})), "its secure connection hasn't answered yet"],
    ['the service out of reach', () => Object.assign(discoveryState, { cloud: [], cloudAt: 0, cloudFailed: true }), "we can't reach Muon3D over the internet to confirm that this is really Maple"],
    ['the service does not see it here', () => Object.assign(discoveryState, { cloud: [] }), "Muon3D doesn't see Maple on the same network as this device, so it can't confirm that this is really Maple"],
    ['no certificate', () => Object.assign(discoveryState, { cloud: [row({ secureName: null })] }), 'it has no certificate for a secure connection'],
    ['the name hidden, and no other secure way in its software', () => name('unreachable'), "its software doesn't offer a secure connection on this network yet"],
    ['the name too slow', () => name('late'), "the secure connection didn't answer"],
    ['the name answering with an error', () => name('answered'), 'its secure address answers with an error'],
    ['the other way offered, but failing', () => { discoveryState.cloud = [row(hash)] as never; noteLanTry(ID, 'failed') }, "the secure connection didn't answer"],
    ['the name hidden and the other way failing', () => { discoveryState.cloud = [row(hash)] as never; noteLanTry(ID, 'failed'); return name('unreachable') }, 'neither its secure address nor the other secure way answered'],
    ['a browser without that way', () => { discoveryState.cloud = [row(hash)] as never; delete (window as any).WebTransport }, "this browser can't connect securely on this network"],
    ['a part of the page missing', () => { discoveryState.cloud = [row(hash)] as never; noteLanTry(ID, 'missing') }, "a part of this page that makes the secure connection isn't working"]
  ])('%s', async (_what, arrange, because) => {
    await arrange()
    offer()
    const w = show()
    expect(said(w, 'printer-opening-reason')).toContain(whole(because))
    expect(said(w, 'printer-opening-insecure')).toBe(because.startsWith("its secure connection hasn't") ? 'No secure connection to Maple yet' : "Maple can't be opened securely over this network")
  })

  it('a printer saved by its address alone', () => {
    offer({ id: null })
    expect(said(show(), 'printer-opening-reason')).toContain('This browser only knows its address, not which printer it is.')
  })

  it('shows without the internet, which is a reason of its own; not without any network', async () => {
    noteCloudUnreachable()
    Object.assign(discoveryState, { cloud: [], cloudAt: 0, cloudFailed: true })
    offer()
    const w = show()
    expect(said(w, 'printer-opening-reason')).toContain("We can't reach Muon3D over the internet")
    networkState.online = false
    await Vue.nextTick()
    expect(tid(w, 'printer-opening-insecure').exists()).toBe(false)
    networkState.online = true
    resetCloudOutage()
  })

  it('changes by itself when more is known', async () => {
    let answer!: (reach: SecureReach) => void
    noteNameTry(ID, new Promise(resolve => { answer = resolve }))
    offer()
    const w = show()
    expect(said(w, 'printer-opening-insecure')).toBe('No secure connection to Maple yet')
    answer('unreachable')
    await new Promise(resolve => setTimeout(resolve))
    expect(said(w, 'printer-opening-reason')).toContain("software doesn't offer a secure connection")
    expect(said(w, 'printer-opening-fix')).toBe('Update the printer, then try again.')
  })

  it('offers linking only for a printer that is not on the account already', async () => {
    discoveryState.cloud = [row({ wt: { port: 7128, cert_hashes: ['h'] } })] as never
    noteLanTry(ID, 'failed')
    await name('unreachable')
    offer()
    expect(said(show(), 'printer-opening-fix')).toBe('Try another network, or link the printer to your account.')
    cloudState.printers = [{ id: ID, name: 'Maple', online: true }] as never
    offer({}, { link: null })
    const w = show()
    expect(said(w, 'printer-opening-fix')).toBe('Try another network.')
    expect(tid(w, 'printer-opening-link').exists()).toBe(false)
  })
})

describe('the printer that Bluetooth is offered for (KAN-13412)', () => {
  const OTHER = 'b2'.repeat(32)
  const was = page.target
  afterEach(() => { page.target = was })
  const wanted = () => (show().vm as unknown as { wanted: unknown }).wanted

  it.each([
    ['the one asked about, where the page names one without an id', { kind: 'local', slug: 'maple-e5ca', instance: { name: 'Maple' } }, ID, 'Maple asked'],
    ['the one asked about, where that is the one it names', { kind: 'cloud', slug: 'maple-e5ca', printerId: ID.toUpperCase() }, ID, 'Maple asked'],
    ['the one the page names, a saved one, where another is asked about', { kind: 'local', slug: 'maple-e5ca', instance: { name: 'Maple', endpointId: OTHER } }, OTHER, 'Maple'],
    ['the one the page names, one of the account, where another is asked about', { kind: 'cloud', slug: 'maple-e5ca', printerId: OTHER }, OTHER, 'Maple']
  ])('is %s', (_which, target, id, name) => {
    page.target = target
    offer({ label: 'Maple asked' })
    expect(wanted()).toEqual({ id, name })
  })
})

describe('what it may claim, and what it may offer', () => {
  it.each(['checking', 'asking', 'unanswered', 'no'])('"%s": never says that it can be opened', reach => {
    offer({ reach })
    expect(said(show(), 'printer-opening-insecure')).toMatch(/^(No secure connection to Maple yet|Maple can't be (opened securely over|reached on) this network)$/)
  })

  it.each([['yes', true], ['checking', true], ['unanswered', true], ['asking', false], ['no', false]])('"%s": Connect anyway is offered: %s', (reach, offered) => {
    offer({ reach })
    const w = show()
    expect(tid(w, 'printer-opening-anyway').exists()).toBe(offered)
    expect(tid(w, 'printer-opening-retry').exists()).toBe(true)
  })

  it('with nothing more than the reason known, "Try again" stays, and no button without words', () => {
    offer({}, { action: null, link: null })
    const w = show()
    expect(tid(w, 'printer-opening-insecure').exists()).toBe(true)
    expect(tid(w, 'printer-opening-retry').exists()).toBe(true)
    expect(tid(w, 'printer-opening-anyway').exists()).toBe(false)
    expect(tid(w, 'printer-opening-link').exists()).toBe(false)
  })

  it('says when it has stopped trying the secure connection, and what starts it again', async () => {
    offer({ looking: true, gaveUp: false })
    const w = show()
    expect(said(w, 'printer-opening-still')).toBe('We keep trying the secure connection. If it answers, Maple opens by itself.')
    expect(tid(w, 'printer-opening-gave-up').exists()).toBe(false)
    offer({ looking: false, gaveUp: true })
    await Vue.nextTick()
    expect(tid(w, 'printer-opening-still').exists()).toBe(false)
    expect(said(w, 'printer-opening-gave-up')).toBe('We\'ve stopped trying the secure connection. "Try again" starts anew.')
    expect(tid(w, 'printer-opening-retry').exists()).toBe(true)
  })

  it('says what is remembered, for how long and where', () => {
    offer()
    const w = show()
    expect(said(w, 'printer-opening-kept')).toBe('This tab remembers it for an hour.')
    const text = said(w, 'printer-opening-kept-long')
    expect(text).toContain('for up to 1 hour')
    expect(text).toContain('In a new tab, or on another network, we ask again')
  })

  it.each([
    ['it has said who it is there', 'yes', {}, true],
    ['nothing is known yet', 'checking', {}, false],
    ["the browser's question is open", 'asking', {}, false],
    ["the browser's question was put away", 'unanswered', {}, false],
    ['it does not answer there', 'no', {}, false],
    ['it is locked', 'yes', { access: 'locked' }, false]
  ])('says that the stop does not wait only where it can go out: %s', (_what, reach, over, goes) => {
    discoveryState.cloud = [row(over)] as never
    offer({ reach })
    const line = tid(show(), 'printer-opening-stop-goes')
    expect(line.exists()).toBe(goes)
    if (goes) expect(line.text()).toBe('The emergency stop works either way.')
  })

  // Jack, 24 Dec 2026: a home whose router hides the secure name had only the unencrypted way, and nobody said that
  // Bluetooth is a secure one.
  it('KAN-13413: Bluetooth comes first, "Try again" second, and the way without encryption last of all', () => {
    withBluetooth()
    offer()
    const ids = show().findAll('button').wrappers.map(b => b.attributes('data-tid') ?? b.text())
    expect(ids).toEqual(['printer-opening-why', 'bluetooth-way-connect', 'printer-opening-retry', 'printer-opening-link', 'printer-opening-anyway'])
  })

  it('KAN-13413: a browser without Bluetooth says in one sentence what to use, with no button for it', () => {
    offer()
    const w = show()
    expect(tid(w, 'bluetooth-way-connect').exists()).toBe(false)
    expect(said(w, 'bluetooth-way-why')).toContain("This browser can't use Bluetooth. Use Chrome, Edge")
  })

  it('KAN-13413: a browser without Bluetooth has the next best thing as its main button, once', () => {
    offer()
    const ids = (w: ReturnType<typeof show>) => w.findAll('button').wrappers.map(b => b.attributes('data-tid'))
    expect(ids(show())).toEqual(['printer-opening-why', 'printer-opening-link', 'printer-opening-retry', 'printer-opening-anyway'])
    offer({}, { link: null })
    expect(ids(show())).toEqual(['printer-opening-why', 'printer-opening-retry', 'printer-opening-anyway'])
  })

  // The first look is short (Jack, 24 Dec 2026), and what the press risks is not what was cut.
  it('KAN-13413: what "Connect anyway" risks stands beside it with "Why?" closed; the reason opens in place', async () => {
    offer()
    const w = show()
    const button = tid(w, 'printer-opening-anyway')
    expect(button.element.parentElement!.textContent).toContain("Others on this network could see or change what's sent.")
    const reason = tid(w, 'printer-opening-reason').element as HTMLElement
    expect(reason.style.display).toBe('none')
    expect(tid(w, 'printer-opening-why').attributes('aria-expanded')).toBe('false')
    await tid(w, 'printer-opening-why').trigger('click')
    expect(reason.style.display).toBe('')
    expect(tid(w, 'printer-opening-why').attributes('aria-expanded')).toBe('true')
  })

  it('KAN-13413: a printer behind another router: what is known, and no "can be opened", no weak Wi-Fi', async () => {
    withBluetooth()
    noteHere(ID, 'no')
    noteNameTry(ID, new Promise(() => {}))
    offer({ reach: 'no', said: { line: "Couldn't find Maple on this network. Tried 192.168.2.7." } })
    const w = show()
    expect(said(w, 'printer-opening-insecure')).toBe("Maple can't be reached on this network")
    expect(said(w, 'printer-opening-line')).toBe("It's probably on another one, such as a hotspot or a guest Wi-Fi.")
    expect(tid(w, 'printer-opening-plain-said').exists()).toBe(false)
    expect(tid(w, 'bluetooth-way-connect').exists()).toBe(true)
    expect(tid(w, 'printer-opening-anyway').exists()).toBe(false)
    // It answers after all: that word goes.
    noteHere(ID, 'yes')
    await w.vm.$nextTick()
    expect(said(w, 'printer-opening-reason')).not.toContain('another network')
  })

  it('only "Connect anyway" is consent', async () => {
    offer()
    const w = show()
    await tid(w, 'printer-opening-retry').trigger('click')
    expect(page.open).toHaveBeenLastCalledWith('maple-e5ca', true)
    await tid(w, 'printer-opening-anyway').trigger('click')
    expect(page.open).toHaveBeenLastCalledWith('maple-e5ca', true, true)
  })

  it('shows while the secure ways are still at work, and covers nothing else', () => {
    activationState.switching = 'Maple'
    offer({}, { trying: true })
    const w = show()
    expect(tid(w, 'printer-opening-insecure').exists()).toBe(true)
    expect(tid(w, 'printer-opening-still').exists()).toBe(true)
    // In the page: no dialog and no overlay, so the emergency stop in the bar is never behind it.
    expect(w.find('.v-overlay, .v-dialog').exists()).toBe(false)
  })
})

describe('KAN-13413: the header is told whether anything is on its way', () => {
  it('not while the page asks; again once the page has gone or is trying', async () => {
    offer()
    const w = show()
    expect(openingStands.now).toBe(true)
    offer({}, { plain: null, trying: true })
    await w.vm.$nextTick()
    expect(openingStands.now).toBe(false)
    offer()
    await w.vm.$nextTick()
    expect(openingStands.now).toBe(true)
    w.destroy()
    expect(openingStands.now).toBe(false)
  })
})

describe('KAN-13799: printers that go by the name of the address', () => {
  const ask = (rows: object[]) => {
    page.state.notOpened = null
    page.state.choices = { slug: 'maple-e5ca', rows }
    return show()
  }
  const one = { printerId: ID, label: 'Maple · E5CA at 192.168.2.7', locked: false }
  afterEach(() => { page.state.choices = null })

  it('one is asked about, by its name and the end of its number, never called several', () => {
    const w = ask([one])
    expect(w.text()).toContain('Is this the printer you want?')
    expect(w.text()).not.toContain('More than one')
    expect(said(w, 'printer-opening-which')).toBe('Maple · E5CA at 192.168.2.7, number ending in a1a1')
    expect(said(w, 'printer-opening-choice')).toBe('Open')
  })

  it('several are listed as before', () => {
    const w = ask([one, { ...one, printerId: 'b2'.repeat(32), label: 'Maple · E5CA at 192.168.2.8', locked: true }])
    expect(w.text()).toContain('More than one printer here is called maple-e5ca')
    expect(w.findAll('[data-tid="printer-opening-choice"]').wrappers.map(b => b.text())).toEqual(['Maple · E5CA at 192.168.2.7', 'Maple · E5CA at 192.168.2.8 (locked)'])
  })
})

// KAN-14831: a hotspot range is only a clue. No timer, address or consent is needed to explain the next steps.
it('KAN-14831: an unsaved page helps from the first render through silence, until a way answers', async () => {
  const before = page.target
  const access = discoveryState.lanAccess
  discoveryState.lanAccess = 'granted'
  page.target = null as never
  page.state.notOpened = null
  const w = show()
  try {
    const help = () => w.find('h2').text() + ' ' + said(w, 'listing-help')
    expect(w.find('h2').text()).toBe('Not checked yet')
    expect(help()).not.toContain("can't be reached from here")
    expect(help()).toContain('hotspot')
    expect(help()).toMatch(/same Wi-Fi.*screen.*link.*account.*anywhere/i)
    expect(help()).not.toContain(row().localAddrs[0])
    expect(help()).not.toContain('is on another network')
    discoveryState.cloud = [row({ localAddrs: [] })]
    page.state.notOpened = { slug: 'maple-e5ca', line: 'Old network guess', ask: false }
    await Vue.nextTick()
    expect(help()).not.toContain('hotspot')
    expect(w.text()).not.toContain('Old network guess')
    offer({ reach: 'no' })
    await Vue.nextTick()
    expect(help()).toContain("M1 can't be reached from here.")
    expect(tid(w, 'printer-opening-anyway').exists()).toBe(false)
    noteHere(ID, 'yes')
    await Vue.nextTick()
    expect(tid(w, 'listing-help').exists()).toBe(false)
  } finally {
    w.destroy()
    page.target = before
    discoveryState.lanAccess = access
    page.state.notOpened = null
  }
})

// KAN-14831: following a direct link skips Home's permission check. Do not infer silence or hide an identity error.
it('KAN-14831: a fresh link checks browser access without asking to connect', async () => {
  const before = page.target
  const access = discoveryState.lanAccess
  const query = vi.fn(async () => ({ state: 'denied' }))
  vi.stubGlobal('navigator', { onLine: true, permissions: { query } })
  page.target = null as never
  page.state.notOpened = null
  discoveryState.lanAccess = null
  const w = show()
  try {
    expect(w.text()).not.toContain("can't be reached from here")
    await new Promise(resolve => setTimeout(resolve))
    expect(query).toHaveBeenCalledOnce()
    expect(w.find('h2').text()).toBe('Local access blocked')
    expect(page.open).not.toHaveBeenCalled()
    activationState.error = 'This address now reaches a different printer.'
    await Vue.nextTick()
    expect(w.text()).toContain(activationState.error)
  } finally {
    w.destroy()
    vi.unstubAllGlobals()
    page.target = before
    discoveryState.lanAccess = access
    activationState.error = null
  }
})

// KAN-14835: an old list, a refusal or an unanswered permission question cannot establish a move.
it('KAN-14835: power cycling is suggested only for a fresh unlinked listing with a failed name', async () => {
  const before = page.target
  const access = discoveryState.lanAccess
  discoveryState.lanAccess = 'granted'
  page.target = null as never
  page.state.notOpened = null
  const w = show()
  Vue.set(cloudState.status, ID, { state: 'standby', reachable: false, lastContactAt: Date.now(), updatedAt: Date.now() })
  const words = 'It may have changed its Wi-Fi. Switch it off and on again only if it is still idle.'
  try {
    for (const reach of ['answered', 'blocked', 'unreachable', 'late'] as const) {
      await name(reach)
      expect(w.text().includes(words)).toBe(['unreachable', 'late'].includes(reach))
    }
    discoveryState.lanAccess = 'denied'
    await Vue.nextTick()
    expect(w.text()).not.toContain(words)
    discoveryState.lanAccess = 'granted'
    discoveryState.cloudAt -= 100000
    await Vue.nextTick()
    expect(w.text()).not.toContain(words)
    discoveryState.cloudAt = Date.now()
    cloudState.printers = [{ id: ID } as never]
    await Vue.nextTick()
    expect(w.text()).not.toContain(words)
  } finally {
    w.destroy()
    page.target = before
    cloudState.printers = []
    Vue.delete(cloudState.status, ID)
    discoveryState.lanAccess = access
  }
})

// KAN-14835: a saved link can skip Home. Read permission without prompting,
// and never diagnose a move from a failure for an unknown or previous name.
it('KAN-14835: a saved link needs permission and a failure for its current name', async () => {
  const before = page.target
  const access = discoveryState.lanAccess
  const query = vi.fn(async () => ({ state: 'granted' }))
  vi.stubGlobal('navigator', { onLine: true, permissions: { query } })
  discoveryState.lanAccess = null
  page.target = { ...before, instance: { endpointId: ID } }
  page.state.notOpened = null
  const w = show()
  try {
    for (const probed of [undefined, 'other', NAME]) {
      noteNameTry(ID, Promise.resolve('late'), probed)
      await new Promise(resolve => setTimeout(resolve))
      expect(w.text().includes('It may have changed its Wi-Fi.')).toBe(probed === NAME)
      expect(w.text()).not.toContain('Switch it off and on again')
    }
    expect(query).toHaveBeenCalledOnce()
    expect(page.open).not.toHaveBeenCalled()
  } finally {
    w.destroy()
    vi.unstubAllGlobals()
    page.target = before
    discoveryState.lanAccess = access
  }
})

// KAN-14835: a silent name cannot prove a move, and missing status cannot rule out a job.
it.each(['printing', 'paused', 'error', 'unknown', 'standby', 'idle'])('KAN-14835: Wi-Fi guidance after %s', async state => {
  const before = page.target
  const access = discoveryState.lanAccess
  discoveryState.lanAccess = 'granted'
  page.target = null as never
  page.state.notOpened = null
  if (state !== 'unknown') Vue.set(cloudState.status, ID, { state, reachable: false, lastContactAt: Date.now(), updatedAt: Date.now() })
  await name('late')
  const w = show()
  try {
    expect(w.text()).toContain('It may have changed its Wi-Fi.')
    expect(w.text().includes('Switch it off and on again')).toBe(['standby', 'idle'].includes(state))
  } finally {
    w.destroy()
    Vue.delete(cloudState.status, ID)
    page.target = before
    discoveryState.lanAccess = access
  }
})

it('KAN-14835: newer local work vetoes an older idle observation and vice versa', async () => {
  const before = page.target
  const access = discoveryState.lanAccess
  page.target = null as never
  page.state.notOpened = null
  discoveryState.lanAccess = 'granted'
  await name('unreachable')
  const w = show()
  try {
    const now = Date.now()
    Vue.set(discoveryState.lastJob, ID, { idle: true, at: now - 500 })
    await Vue.nextTick()
    expect(w.text()).toContain('Switch it off and on again')
    Vue.set(cloudState.status, ID, { state: 'paused', reachable: false, lastContactAt: now, updatedAt: now })
    await Vue.nextTick()
    expect(w.text()).not.toContain('Switch it off and on again')
    Vue.set(discoveryState.lastJob, ID, { idle: false, at: now })
    Vue.set(cloudState.status, ID, { state: 'idle', reachable: false, lastContactAt: now - 500, updatedAt: now })
    await Vue.nextTick()
    expect(w.text()).not.toContain('Switch it off and on again')
  } finally {
    w.destroy()
    Vue.delete(cloudState.status, ID)
    if (discoveryState.lastJob) Vue.delete(discoveryState.lastJob, ID)
    page.target = before
    discoveryState.lanAccess = access
  }
})

// KAN-13772: Safari's engine answers 'prompt' for local network access it doesn't have, and never asks.
it.each([
  ['a browser that asks', true, 'Permission needed', "This browser can't check"],
  ['a browser with no such question', false, "This browser can't check", 'Permission needed']
] as const)('KAN-13772: the heading for an unanswered permission in %s', async (_what, asks, heading, never) => {
  const before = page.target
  const access = discoveryState.lanAccess
  if (asks) Object.defineProperty(Request.prototype, 'targetAddressSpace', { configurable: true, value: 'local' })
  page.target = null as never
  page.state.notOpened = null
  discoveryState.lanAccess = 'prompt'
  const w = show()
  try {
    await Vue.nextTick()
    expect(w.find('h2').text()).toBe(heading)
    expect(w.text()).not.toContain(never)
    expect(page.open).not.toHaveBeenCalled()
  } finally {
    w.destroy()
    delete (Request.prototype as unknown as { targetAddressSpace?: string }).targetAddressSpace
    page.target = before
    discoveryState.lanAccess = access
  }
})
