import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSetupClient, type SetupClient, type SetupTransport } from '../client'
import { compareWithPrinter, groupedCharacters } from '../compare'
import { screenFor } from '../screen'
import { applyState, driverToken, resetSetupState, setLocal, setupState } from '../state'
import { isPendingState, isUndecidedState } from '../types'
import { NewPrinter, SETUP, type Via } from './new-printer'

/** The page's client against a printer with the rules of the real one (new-printer.ts). */
const clients: SetupClient[] = []
const LINK_ID = 'ab'.repeat(32)

function connect (printer: NewPrinter, via: Via = 'hotspot', who = 'laptop', printerId?: string, compared?: () => boolean) {
  const transport: SetupTransport = {
    async fetch (path, init) {
      const url = new URL(path, 'http://printer.invalid')
      const { status, body } = printer.ask({ who, via, method: init?.method ?? 'GET', path: url.pathname, args: { ...Object.fromEntries(url.searchParams), ...(init?.body ? JSON.parse(String(init.body)) : {}) } })
      return new Response(JSON.stringify(status === 200 ? { result: body } : body), { status })
    }
  }
  const client = createSetupClient({ transport, printerId, compared, overBluetooth: true })
  clients.push(client)
  return client
}

const screen = () => screenFor(setupState.state, setupState.local, setupState.gate)

beforeEach(() => {
  vi.useFakeTimers()
  resetSetupState()
  setLocal({ droveSetup: false, changingWifi: false, joinRev: null, claimed: false, tokens: {} })
})

afterEach(() => {
  clients.splice(0).forEach(c => c.stop())
  vi.useRealTimers()
})

describe('a page and a new printer', () => {
  it.each(['hotspot', 'bluetooth', 'lan'] as Via[])('over %s: the claim is the first write, and the page goes on to the Wi-Fi', async via => {
    const printer = new NewPrinter()
    const client = connect(printer, via)
    await client.get()
    expect(screen()).toBe('S1')
    expect((await client.claimDriver())?.ok).toBe(true)
    expect(printer.posts).toEqual(['driver'])
    expect(screen()).toBe('S3')
    // Nothing but who is there has reached the printer: it is as new as it was.
    expect(printer.doc.state).toBe('new')
  })

  it('goes on where an earlier page left the printer without the id of its holder', async () => {
    const printer = new NewPrinter()
    printer.ask({ method: 'POST', path: `${SETUP}/language`, args: { code: 'en', rev: 1 } })
    const client = connect(printer)
    await client.get()
    await client.claimDriver()
    expect(setupState.state?.driver?.client_id).toBeNull()
    expect(screen()).toBe('S3')
  })

  it('gets the characters over Bluetooth before they were compared', async () => {
    const client = connect(new NewPrinter(), 'bluetooth', 'laptop', LINK_ID, () => false)
    await client.get()
    await client.claimDriver()
    expect((await client.compare({ printer: LINK_ID, page: LINK_ID })).ok).toBe(true)
  })

  it('is the same device after a reload, over the same Bluetooth link', async () => {
    const printer = new NewPrinter()
    const first = connect(printer, 'bluetooth', 'laptop', LINK_ID)
    await first.get()
    await first.claimDriver()
    await first.post('language', { code: 'en' })
    const token = driverToken(`link:${LINK_ID}`)
    expect(token).toBeTruthy()
    // The page is loaded again: what it holds of the printer is gone, what the printer gave it is not.
    resetSetupState()
    const ask = vi.spyOn(printer, 'ask')
    const second = connect(printer, 'bluetooth', 'laptop', LINK_ID)
    await second.get()
    expect((await second.claimDriver())?.ok).toBe(true)
    expect(ask.mock.calls[ask.mock.calls.length - 1][0].args?.driver_token).toBe(token)
    expect(screen()).toBe('S3')
  })

  it('does not take the Bluetooth link\'s token to the hotspot: the page waits, then is asked about at the printer', async () => {
    const printer = new NewPrinter()
    const first = connect(printer, 'bluetooth', 'laptop', LINK_ID)
    await first.get()
    await first.claimDriver()
    await first.post('language', { code: 'en' })
    resetSetupState()
    // A token is bound to the proven Bluetooth link; the hotspot is a different way in.
    const ask = vi.spyOn(printer, 'ask')
    const second = connect(printer, 'hotspot')
    second.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(screen()).toBe('S9')
    expect((await second.claimDriver())?.ok).toBe(false)
    expect(ask.mock.calls[ask.mock.calls.length - 1][0].args?.driver_token).toBeUndefined()
    // The other page is silent: this one sees it without a press.
    printer.wait(31)
    await vi.advanceTimersByTimeAsync(2000)
    expect(screen()).toBe('S1')
    await second.claimDriver()
    expect(screen()).toBe('S9w')
    printer.answerAtScreen(true)
    await vi.advanceTimersByTimeAsync(3000)
    expect(screen()).toBe('S3')
  })

  it('a page that set nothing leaves the printer free for the next device, with no question at the printer', async () => {
    const printer = new NewPrinter()
    const laptop = connect(printer, 'bluetooth')
    await laptop.get()
    await laptop.claimDriver()
    await laptop.release()
    expect(printer.doc.driver).toBeNull()
    expect(printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/driver`, args: { kind: 'phone', client_id: 'p', app_setup: 1 } }).body.ok).toBe(true)
  })

  it('waits for the yes at the printer, says so again and again, and goes on with it', async () => {
    const printer = new NewPrinter()
    printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/driver`, args: { kind: 'phone', client_id: 'p', app_setup: 1 } })
    const client = connect(printer)
    client.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(screen()).toBe('S9')
    printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/language`, args: { code: 'en', rev: 1, client_id: 'p', driver_token: 'token-1' } })
    printer.wait(31)
    await vi.advanceTimersByTimeAsync(2000)
    expect(screen()).toBe('S1')
    await client.claimDriver()
    expect(setupState.gate).toMatchObject({ kind: 'ask' })
    expect(screen()).toBe('S9w')
    printer.answerAtScreen(true)
    await vi.advanceTimersByTimeAsync(3000)
    expect(setupState.gate).toBeNull()
    expect(screen()).toBe('S3')
  })

  it('stops asking once nobody answered, and says when it may ask again', async () => {
    const printer = new NewPrinter()
    printer.ask({ who: 'phone', method: 'POST', path: `${SETUP}/language`, args: { code: 'en', rev: 1 } })
    printer.wait(31)
    const client = connect(printer)
    client.start()
    await vi.advanceTimersByTimeAsync(0)
    await client.claimDriver()
    printer.wait(61)
    await vi.advanceTimersByTimeAsync(3000)
    expect(setupState.gate).toMatchObject({ kind: 'no_answer', until: expect.any(Number) })
    const asked = printer.posts.length
    await vi.advanceTimersByTimeAsync(30000)
    expect(printer.posts).toHaveLength(asked)
  })

  it('gets the account link\'s code, which no read carries', async () => {
    const printer = new NewPrinter()
    printer.clockSynced()
    const client = connect(printer)
    client.start()
    await vi.advanceTimersByTimeAsync(0)
    await client.claimDriver()
    await client.post('language', { code: 'en' })
    await client.post('network', { kind: 'wifi', ssid: 'HomeWiFi', security: 'wpa2', psk: 'correct horse' })
    printer.operationOver()
    await client.get()
    await client.post('region', { country: 'GB' })
    printer.operationOver()
    await client.get()
    await client.post('name', {})
    await client.post('remote', { mode: 'cloud' })
    printer.codeMade()
    await vi.advanceTimersByTimeAsync(2000)
    expect(setupState.state?.steps.remote.link).toMatchObject({ phase: 'code', code: '482913' })
    // And a read after it does not take it away again.
    await vi.advanceTimersByTimeAsync(4000)
    expect(setupState.state?.steps.remote.link).toMatchObject({ code: '482913' })
  })

  it('has a way for the emergency stop at any moment, claimed or not', async () => {
    const printer = new NewPrinter()
    const target = connect(printer).stopTarget('Mallow')
    const [way] = target!.extra!()
    expect(await way.send(new AbortController().signal)).toBe('stopped')
    expect(printer.asked).toMatchObject([{ method: 'POST', path: '/printer/emergency_stop', status: 200 }])
  })

  it('ends new on a complete answer over the setup transport', async () => {
    const { noteFoundNew, isNewPrinter } = await import('../waiting')
    const printer = new NewPrinter()
    const origin = window.location.origin
    noteFoundNew(origin, '', printer.printerId)
    printer.doc.state = 'complete'
    printer.doc.steps.language.status = 'done'
    printer.press()
    const client = createSetupClient({
      printerId: printer.printerId,
      overBluetooth: true,
      transport: { fetch: async () => new Response(JSON.stringify(printer.doc)) }
    })
    await client.get()
    expect(isNewPrinter(origin, printer.printerId)).toBe(false)
  })

  it('continues asking after an error without a gate', async () => {
    const errors = ['ask_at_printer', 'busy']
    const client = createSetupClient({
      overBluetooth: true,
      transport: {
        fetch: async (_, init) => {
          if (init?.method !== 'POST') return new Promise(() => {})
          const code = errors.shift()
          return new Response(JSON.stringify({ result: code ? { ok: false, error: { code } } : { ok: true } }))
        }
      }
    })
    clients.push(client)
    client.start()
    await client.claimDriver()
    await vi.advanceTimersByTimeAsync(6500)
    expect(setupState.gate).toBeNull()
    expect(setupState.local.claimed).toBe(true)
  })

  it('asks again when the answer is lost while somebody at the printer is being asked', async () => {
    const answers = [
      async () => new Response(JSON.stringify({ result: { ok: false, error: { code: 'ask_at_printer', message: '', detail: {} } } })),
      async (): Promise<Response> => { throw new TypeError('lost') },
      async () => new Response(JSON.stringify({ result: { ok: true } }))
    ]
    let claims = 0
    const client = createSetupClient({
      overBluetooth: true,
      transport: { fetch: (path, init) => init?.method === 'POST' ? answers[Math.min(claims++, 2)]() : new Promise(() => {}) }
    })
    clients.push(client)
    client.start()
    await client.claimDriver()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(claims).toBe(3)
    expect(setupState.gate).toBeNull()
  })

  it('a printer that does not know yet whether it is new is preparing, not set up', () => {
    const printer = new NewPrinter()
    printer.undecided = true
    const said = printer.ask({ method: 'GET', path: SETUP }).body
    expect(said.state).toBe('complete')
    expect(isUndecidedState(said)).toBe(true)
    // Not the long wait of `pending`: it is believed after its own short time.
    expect(isPendingState(said)).toBe(false)
    expect(applyState(said, { fromGet: true })).toBe(false)
  })
})

describe('the characters to compare', () => {
  it.each(['bluetooth', 'hotspot'] as Via[])('are the ones on the printer\'s screen, over %s', async via => {
    const printer = new NewPrinter()
    const client = connect(printer, via)
    await client.get()
    await client.claimDriver()
    const compared = await client.compare(via === 'bluetooth' ? { printer: printer.printerId, page: printer.clientId } : undefined)
    expect(compared).toEqual({ ok: true, code: printer.onScreen })
    expect(printer.onScreen).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/)
  })

  it('differ when another printer or page is at the other end', async () => {
    const printer = new NewPrinter()
    const client = connect(printer, 'bluetooth')
    await client.get()
    await client.claimDriver()
    const compared = await client.compare({ printer: printer.printerId, page: '00'.repeat(32) })
    expect(compared.ok && compared.code).not.toBe(printer.onScreen)
  })

  it('are not shown when the printer changes its number after it has seen this page\'s', async () => {
    const printer = new NewPrinter()
    const client = connect(printer)
    await client.get()
    await client.claimDriver()
    let asked = 0
    const compared = await compareWithPrinter({
      post: async body => {
        const answer = await client.post('driver/compare', body, { rev: false }) as never as { number?: string }
        return ++asked === 2 ? { ...answer, number: 'AAAAAAAAAAAAAAAAAAAAAA' } : answer
      }
    })
    expect(compared).toEqual({ ok: false, reason: 'changed' })
  })

  it('say so where the printer has none', async () => {
    const printer = new NewPrinter()
    printer.compares = false
    const client = connect(printer)
    await client.get()
    await client.claimDriver()
    expect(await client.compare()).toMatchObject({ ok: false, reason: 'unavailable' })
  })

  it('stand in groups, as on the printer', () => {
    expect(groupedCharacters('1D54N5N7')).toBe('1D54 N5N7')
    expect(groupedCharacters('F6QTDH')).toBe('F6Q TDH')
  })
})
