import { describe, expect, it } from 'vitest'
import Vuetify from 'vuetify'
import { createLocalVue, mount } from '@vue/test-utils'
import Vue from 'vue'
import VueRouter from 'vue-router'
import store from '@/store'
import Printers from '../Printers.vue'

Vue.use(Vuetify)

// The first run (frame 2.11) lists what has answered, so it stays up while found printers exist.
type Found = { entry: { row?: { action: string } } }
const open: Found = { entry: { row: { action: 'open' } } }
const showWelcome = (page: { welcome: boolean, counts: { printers: number }, found: Found[], printingNow?: unknown[] }): boolean => {
  const computed = (Printers as unknown as { options: { computed: Record<string, { get?: () => boolean } | (() => boolean)> } }).options.computed
  const entry = computed.showWelcome
  const get = typeof entry === 'function' ? entry : entry.get!
  return get.call({ page: { printingNow: [], ...page } })
}

describe('Printers: when the first run shows', () => {
  it('shows with no printers and nothing found', () => {
    expect(showWelcome({ welcome: false, counts: { printers: 0 }, found: [] })).toBe(true)
  })

  it('stays up while printers that answered are listed, with no printer of your own', () => {
    expect(showWelcome({ welcome: false, counts: { printers: 0 }, found: [open, open] })).toBe(true)
  })

  it('stays up for a signed-out LAN find that opens as it is, which the standard found list then shows inside it', () => {
    expect(showWelcome({ welcome: false, counts: { printers: 0 }, found: [open] })).toBe(true)
  })

  it('gives way to the printers page for a printer heard over Bluetooth, where its routes live', () => {
    expect(showWelcome({ welcome: false, counts: { printers: 0 }, found: [{ entry: { nearby: true, row: { action: 'open' } } } as Found] })).toBe(false)
  })

  it('gives way to the printers page once there is a printer', () => {
    expect(showWelcome({ welcome: false, counts: { printers: 1 }, found: [open] })).toBe(false)
  })

  it('keeps the printers page for a found printer that is printing', () => {
    expect(showWelcome({ welcome: false, counts: { printers: 0 }, found: [open], printingNow: [{}] })).toBe(false)
  })

  it('keeps the printers page for a found printer the first run cannot add', () => {
    expect(showWelcome({ welcome: false, counts: { printers: 0 }, found: [open, { entry: { row: { action: 'ask' } } }] })).toBe(false)
  })
})

describe('Printers: the found list inside the first run', () => {
  const tile = (key: string, name: string, action: string) => ({ key, name, suffix: null, label: 'Ready', tone: 'ok', state: 'ready', detail: 'Ready', entry: { key, name, host: `${key}.local`, row: { action } } })
  const render = (cards = false) => {
    const localVue = createLocalVue()
    localVue.use(VueRouter)
    const app = document.createElement('div')
    app.setAttribute('data-app', 'true')
    document.body.appendChild(app)
    return mount(Printers, {
      localVue,
      router: new VueRouter({ mode: 'abstract', routes: [] }),
      vuetify: new Vuetify(),
      attachTo: app,
      computed: {
        page: () => ({
          welcome: false,
          other: [],
          offline: [],
          groups: [],
          cloud: [],
          local: [],
          printingNow: [],
          found: [tile('boxwood', 'Boxwood', 'open'), tile('larch', 'Larch', 'set-up')],
          counts: { printers: 0, printing: 0, ready: 0, needsYou: 0, offline: 0, found: 2 }
        }),
        account: () => null,
        isMobileViewport: () => true,
        ...(cards ? { homeGrid: () => true } : {})
      },
      data: () => (cards ? { homeCards: { homeCardModel: (t: { key: string }) => ({ tile: t, path: `/printer/${t.key}` }), cardMenuContext: () => null } } : {}),
      mocks: { $store: store },
      stubs: {
        'router-link': true,
        'frame-icon': true,
        'scan-results': true,
        'nearby-empty-hint': true,
        'printer-bench': { template: '<div><slot /></div>' },
        'printers-section': { template: '<section><slot /></section>' },
        'home-card': { props: ['tile'], template: '<a data-tid="home-card" :aria-label="`Open ` + tile.name">{{ tile.name }}</a>' },
        'bench-printer': { props: ['tile'], template: '<span data-tid="bench-row">{{ tile.name }}</span>' }
      }
    })
  }

  it('lists the signed-out LAN find that opens, not the one to set up, and carries found once', () => {
    const w = render()
    expect(w.find('[data-tid="printers-welcome"]').exists()).toBe(true)
    const list = w.findAll('[data-tid="found"]')
    expect(list).toHaveLength(1)
    const rows = list.at(0).findAll('[data-tid="bench-row"]')
    expect(rows).toHaveLength(1)
    expect(rows.at(0).text()).toBe('Boxwood')
    expect(list.at(0).text()).not.toContain('Larch')
    // Both finds still answer in the first run's own rows with Add.
    expect(w.findAll('[data-tid="welcome-found"]')).toHaveLength(2)
    w.destroy()
  })

  it('with the home cards on, lists the find that opens as a card that links to the printer, still once', () => {
    const w = render(true)
    const list = w.findAll('[data-tid="found"]')
    expect(list).toHaveLength(1)
    const cards = list.at(0).findAll('[data-tid="home-card"]')
    expect(cards).toHaveLength(1)
    expect(cards.at(0).attributes('aria-label')).toBe('Open Boxwood')
    expect(list.at(0).findAll('[data-tid="bench-row"]')).toHaveLength(0)
    expect(w.findAll('[data-tid="welcome-found"]')).toHaveLength(2)
    w.destroy()
  })
})
