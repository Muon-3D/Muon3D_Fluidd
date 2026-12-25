import { createLocalVue, shallowMount } from '@vue/test-utils'
import VueRouter from 'vue-router'
import { vi } from 'vitest'
import Vuetify from 'vuetify'
import type { CloudPrinter } from '@/services/muon-cloud/api'
import { cloudState } from '@/services/muon-cloud/state'
import type { PrinterTile } from '@/services/printers-page/model'

export type ActivePrintState = 'printing' | 'paused'

export function activePrintTile (state: ActivePrintState, role?: string, cloud = true): PrinterTile {
  const key = cloud ? 'cloud:hazel' : 'local:hazel'
  const share = {
    id: 'hazel',
    name: 'Hazel',
    model: 'M1',
    version: 'test',
    linked_at: 0,
    last_seen: 0,
    online_since: null,
    online: true,
    shared: true,
    role
  } as CloudPrinter
  return {
    key,
    entry: {
      key,
      section: cloud ? 'cloud' : 'local',
      name: 'Hazel',
      endpointId: 'hazel',
      health: state,
      detail: '',
      host: null,
      active: cloud ? 'cloud' : 'local',
      linkedTo: 'unknown',
      cloud: cloud ? share : undefined,
      saved: []
    },
    name: 'Hazel',
    suffix: null,
    state,
    tone: 'run',
    label: state,
    detail: '',
    remote: cloud,
    job: null,
    groupName: null
  }
}

export async function mountPrintingNow (tile: PrinterTile, mobile: boolean) {
  const [{ default: Printers }, { default: PrintingNowCard }, { default: store }] = await Promise.all([
    import('@/views/Printers.vue'), import('@/components/printers/PrintingNowCard.vue'), import('@/store')
  ])
  const localVue = createLocalVue()
  localVue.use(VueRouter)
  localVue.use(Vuetify)
  return shallowMount(Printers, {
    localVue,
    router: new VueRouter({ mode: 'abstract', routes: [] }),
    vuetify: new Vuetify(),
    computed: {
      // The page's list of printers comes from `page` below: no saved entry to keep current here (KAN-13412).
      directory: () => ({ joined: [], stopIds: [] }),
      page: () => ({
        welcome: false,
        counts: { printers: 1, printing: 1, ready: 0, needsYou: 0, offline: 0, found: 0 },
        printingNow: [tile],
        groups: [],
        offline: [],
        other: [],
        found: [],
        cloud: [],
        local: []
      }),
      isMobileViewport: () => mobile
    },
    mocks: { $store: store },
    stubs: {
      PrintingNowCard,
      PrintersSection: { template: '<section><slot /></section>' },
      PrinterStage: { template: '<div><slot /></div>' },
      'v-icon': true,
      'frame-icon': true
    }
  })
}

export async function pressShiftP (tile: PrinterTile) {
  const { default: App } = await import('@/App.vue')
  const ctx = {
    enableKeyboardShortcuts: true,
    connection: { stale: false },
    handleGoKey: () => false,
    foreignPrinterRoute: false,
    klippyReady: true,
    printerPrinting: tile.state === 'printing',
    printerPaused: tile.state === 'paused',
    pausePrint: vi.fn(),
    resumePrint: vi.fn()
  }
  type KeyHandler = (this: typeof ctx, event: KeyboardEvent) => void
  const { handleKeyDown } = (App as unknown as { options: { methods: { handleKeyDown: KeyHandler } } }).options.methods
  const previous = { printers: cloudState.printers, activePrinterId: cloudState.activePrinterId }
  try {
    cloudState.printers = tile.entry.cloud ? [tile.entry.cloud] : []
    cloudState.activePrinterId = tile.entry.cloud?.id ?? null
    const event = new KeyboardEvent('keydown', { key: 'P', shiftKey: true, cancelable: true })
    handleKeyDown.call(ctx, event)
    return { pause: ctx.pausePrint, resume: ctx.resumePrint, handled: event.defaultPrevented }
  } finally {
    Object.assign(cloudState, previous)
  }
}
