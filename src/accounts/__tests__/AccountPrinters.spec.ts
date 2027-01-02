import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FIND_PRINTER_URL } from '../services/links'
import AccountPrintersPage from '../views/account/AccountPrintersPage.vue'
import { memberPage, memberState } from './member-fixture'
import { button } from './sign-in-fixture'

const { route, replace } = vi.hoisted(() => ({
  route: { query: {} as Record<string, string> },
  replace: vi.fn(async () => {})
}))
vi.mock('vue-router/composables', () => ({
  useRoute: () => route,
  useRouter: () => ({ replace })
}))

const row = '[data-tid="printers-list-row"]'
const card = '[data-tid="printer-card"]'
const connection = '[data-tid="printers-connection"]'
const search = '[data-tid="printers-search"]'
const filters = '[data-tid="printers-state-filter"]'
const storageKey = 'muon3d.account.printers.view'
const last = Math.floor(Date.now() / 1000)

function printers () {
  const state = memberState()
  state.printers = [
    { id: 'a', name: 'Printer A', last_route: 'cloud', job: { read_at: Date.now() / 1000, state: 'standby' } },
    { id: 'b', name: 'Printer B', last_route: 'lan', job: { read_at: Date.now() / 1000, state: 'printing', filename: 'parts/Stand.gcode', progress: 0.5, print_duration: 3700 } },
    { id: 'c', name: 'Printer C', last_route: 'cloud', job: { read_at: Date.now() / 1000, state: 'paused', filename: 'Frame.gcode', progress: 0.6, print_duration: 3720 } },
    { id: 'd', name: 'Printer D', last_route: 'ble', job: { read_at: Date.now() / 1000, state: 'standby' } },
    { id: 'e', name: 'Printer E', online: false, job: { read_at: Date.now() / 1000, state: 'standby' } },
    { id: 'f', name: 'Printer F', shared: true, role: 'viewer', job: { read_at: Date.now() / 1000, state: 'standby' } },
    { id: 'g', name: 'Printer G', online: true }
  ].map((p, i) => ({ last_used_at: last - i * 600, linked_at: last - 86400, ...p }))
  return state
}

beforeEach(() => {
  route.query = {}
  replace.mockClear()
})

describe('All printers (6.1″ and 6.5)', () => {
  it.each([true, false])('offers the Control finder without a redundant trail, empty list %s', async empty => {
    const state = printers()
    if (empty) state.printers = []
    const { page } = await memberPage(AccountPrintersPage, state)
    expect(page.text()).not.toContain('Overview')
    const link = page.get('[data-tid="missing-printer"]')
    expect(link.text()).toContain("Don't see your printer?")
    const url = new URL(link.attributes('href')!)
    expect(url.origin + url.pathname).toBe(FIND_PRINTER_URL)
    expect(url.search).toBe('?findPrinter=1')
  })

  it('opens each row as one real Control link separate from the actions', async () => {
    const { page } = await memberPage(AccountPrintersPage, printers())
    expect(page.findAll(row)).toHaveLength(7)
    const first = page.get(row)
    const link = first.get('a')
    expect(link.attributes('href')).toMatch(/^https:\/\/control\.muon3d\.com\//)
    expect(link.text()).toContain('Printer B')
    expect(link.text()).toContain('Printing')
    expect(link.text()).toContain('Stand · 50%')
    expect(link.text()).toContain('Wi-Fi')
    expect(link.get('[data-tid="printer-timer"]').text()).toBe('1:01:40 left')
    expect(link.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('50')
    expect(link.find('button').exists()).toBe(false)
    await first.get('button').trigger('click')
    expect(first.get('[role="menu"]').text()).toContain('Manage sharing')
    expect(first.get('[role="menu"]').text()).toContain('Remove from account')
    expect(page.get('[data-tid="account-find-printer"]').attributes('href')).toBe(FIND_PRINTER_URL)
    expect(page.get('[data-tid="account-find-printer"]').text()).toContain('Add a printer')
  })

  it('combines job search, state counts and connection filters, then clears all three', async () => {
    const { page } = await memberPage(AccountPrintersPage, printers())
    const tools = page.get(filters)
    expect(tools.text()).toMatch(/Printing\s*1/)
    expect(tools.text()).toMatch(/Paused\s*1/)
    expect(tools.text()).toMatch(/Idle\s*3/)
    await page.get(connection).setValue('cloud')
    expect(page.findAll(row)).toHaveLength(2)
    expect(tools.text()).toMatch(/Printing\s*0/)
    await page.get(search).setValue('fraME')
    expect(page.findAll(row)).toHaveLength(1)
    expect(page.get(row).text()).toContain('Frame · 60% · paused')
    expect(page.get(row).get('[role="progressbar"]').attributes('aria-valuenow')).toBe('60')
    await tools.findAll('button').at(1).trigger('click')
    expect(page.text()).toContain('No printers match')
    await button(page, 'Clear filters').trigger('click')
    expect(page.findAll(row)).toHaveLength(7)
    expect((page.get(connection).element as HTMLSelectElement).value).toBe('any')
    expect((page.get(search).element as HTMLInputElement).value).toBe('')
    for (const [kind, name] of [['shared', 'F'], ['ble', 'D'], ['offline', 'E'], ['lan', 'B']]) {
      await page.get(connection).setValue(kind)
      expect(page.findAll(row)).toHaveLength(1)
      expect(page.get(row).text()).toContain('Printer ' + name)
    }
  })

  it('uses a truthful fallback when the list includes no job or route', async () => {
    const { page } = await memberPage(AccountPrintersPage, printers())
    await page.get(search).setValue('Printer G')
    expect(page.get(row).text()).toContain('Status in Muon3D Print')
    expect(page.get(row).text()).not.toMatch(/Cloud|Idle|Ready/)
    expect(page.get(row).find('[role="progressbar"]').exists()).toBe(false)
  })

  it('uses a tinted Remove pill and draws the job percentage and clock on active cards', async () => {
    route.query.view = 'cards'
    const { page } = await memberPage(AccountPrintersPage, printers())
    const cards = page.findAll(card).wrappers
    const remove = cards[0].get('.pc-remove')
    expect(remove.text()).toBe('Remove')
    expect(remove.classes()).toContain('a-btn--danger')
    expect(cards[0].get('.pc-well [role="progressbar"]').attributes('aria-valuenow')).toBe('50')
    expect(cards[0].get('.pc-well [role="progressbar"]').text()).toBe('50%')
    expect(cards[0].get('.pc-progress__line').attributes('style')).toContain('height: 50%')
    expect(cards[0].get('.printer-state__timer--card').text()).toMatch(/1:01:40 left · done \d\d:\d\d/)
    expect(cards[1].get('.pc-well [role="progressbar"]').attributes('aria-valuenow')).toBe('60')
    expect(cards[1].get('.printer-state__timer--card').text()).not.toContain('done')
    expect(page.findAll('.pc-progress')).toHaveLength(2)
    expect(page.findAll('.printer-state__timer--card')).toHaveLength(2)
    await remove.trigger('click')
    expect(page.get('[role="alertdialog"] h2').text()).toBe('Remove Printer B from your account?')
  })

  it('shows a reported zero percent without predicting a finish time', async () => {
    const state = printers()
    state.printers = [{ id: 'a', name: 'Printer A', job: { read_at: Date.now() / 1000, state: 'printing', progress: 0 } }]
    const { page } = await memberPage(AccountPrintersPage, state)
    expect(page.get('.pc-progress').text()).toBe('0%')
    expect(page.find('[data-tid="printer-timer"]').exists()).toBe(false)
  })

  it('keeps the estimate anchored across sorting and the switch to smaller cards', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      const { page } = await memberPage(AccountPrintersPage, printers())
      await vi.advanceTimersByTimeAsync(5000)
      await page.get('[data-tid="printers-sort"]').trigger('click')
      await button(page, 'name').trigger('click')
      expect(page.get(row).text()).toContain('Printer A')
      expect(page.findAll(row).at(1).text()).toContain('1:01:35 left')
      await button(page, 'Cards').trigger('click')
      expect(page.findAll(card)).toHaveLength(7)
      expect(page.get(card).text()).toContain('Yours since')
      expect(page.findAll(card).at(1).text()).toContain('Printing')
      expect(page.findAll(card).at(1).text()).toContain('1:01:35 left')
      expect(page.findAll(card).at(2).text()).toContain('Paused')
      expect(page.findAll(card).at(6).text()).toContain('Status in Muon3D Print')
      expect(page.get(card).text()).toContain('Manage sharing')
      expect(page.get(card).text()).toContain('Remove')
      expect(localStorage.getItem(storageKey)).toBe('cards')
      expect(replace).toHaveBeenCalledWith({ query: { view: 'cards' } })
    } finally {
      vi.useRealTimers()
    }
  })

  it('uses the list for more than six printers even when data arrives after mount', async () => {
    const { page, context, state } = await memberPage(AccountPrintersPage)
    context.printersLoaded.value = false
    await page.vm.$nextTick()
    expect(page.text()).not.toContain('No printers on your account yet')
    state.printers = printers().printers
    await context.refreshPrinters()
    await page.vm.$nextTick()
    expect(page.findAll(row)).toHaveLength(7)
  })

  it('preserves explicit and remembered view choices', async () => {
    localStorage.setItem(storageKey, 'cards')
    const first = await memberPage(AccountPrintersPage, printers())
    expect(first.page.findAll(card)).toHaveLength(7)
    route.query.view = 'list'
    const next = await memberPage(AccountPrintersPage, printers())
    expect(next.page.findAll(row)).toHaveLength(7)
  })
})

it('KAN-14835: a list left open dates the job when the reading expires', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
  try {
    const state = printers()
    state.printers = [{ id: 'p', name: 'M1', job: { state: 'printing', progress: 0.43, print_duration: 90, read_at: Date.now() / 1000 } }]
    const { page } = await memberPage(AccountPrintersPage, state)
    expect(page.find('[data-tid="printer-timer"]').exists()).toBe(true)
    await vi.advanceTimersByTimeAsync(30000)
    expect(page.text()).toContain('Printing 43%, 30 sec. ago')
    expect(page.find('[data-tid="printer-timer"]').exists()).toBe(false)
  } finally { vi.useRealTimers() }
})
