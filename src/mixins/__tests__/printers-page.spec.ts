import { afterEach, describe, expect, it, vi } from 'vitest'

const ble = vi.hoisted(() => ({ wants: false, carrying: false, switching: null as string | null }))
vi.mock('@/services/muon-ble/link', async (original) => {
  const actual = await original() as Record<string, unknown>
  return {
    ...actual,
    wantsBluetoothFor: () => ble.wants,
    bluetoothCarrying: () => ble.carrying
  }
})

// eslint-disable-next-line import/first
import PrintersPageMixin from '../printers-page'
// eslint-disable-next-line import/first
import { activationState } from '@/services/muon-cloud/activate'

const klass = PrintersPageMixin as unknown as {
  options: {
    computed: Record<string, { get: (this: unknown) => unknown }>
    methods: Record<string, (this: unknown, ...args: any[]) => unknown>
  }
}

function context (over: Record<string, unknown> = {}) {
  return {
    printerPrinting: false,
    printerPaused: false,
    directory: { cloud: [], local: [], found: [], foreign: [] },
    account: null,
    deletionPending: false,
    connectingTick: 0,
    connectingTimer: null,
    $store: {
      state: { printer: { printer: {} } },
      getters: {
        'printer/getTimeEstimates': { eta: Date.now() + 60000 },
        'printer/getPrintProgress': 0.42,
        'printer/getPrintLayer': 5,
        'printer/getPrintLayers': 10
      }
    },
    ...over
  }
}

const tile = (over: Record<string, unknown> = {}) => ({
  name: 'Boxwood',
  entry: { key: 'e1', host: '192.168.1.50', endpointId: 'ep1', nearby: null },
  ...over
} as never)

afterEach(() => { ble.wants = false; ble.carrying = false; (activationState as any).switching = null })

describe('PrintersPageMixin.activeJob', () => {
  it('is null when nothing is printing or paused here', () => {
    expect(klass.options.computed.activeJob.get.call(context())).toBeNull()
  })

  it('describes the print here, with temps, targets and time left', () => {
    const ctx = context({
      printerPrinting: true,
      $store: {
        state: {
          printer: {
            printer: {
              print_stats: { filename: 'bracket.gcode' },
              extruder: { temperature: 214.6, target: 215 },
              heater_bed: { temperature: 59.8, target: 60 },
              save_variables: { variables: {} }
            }
          }
        },
        getters: {
          'printer/getTimeEstimates': { eta: Date.now() + 60000 },
          'printer/getPrintProgress': 0.42,
          'printer/getPrintLayer': 5,
          'printer/getPrintLayers': 10
        }
      }
    })
    const job = klass.options.computed.activeJob.get.call(ctx) as any
    expect(job).toMatchObject({ file: 'bracket.gcode', progress: 42, layer: 5, layers: 10, nozzle: 215, bed: 60, nozzleTarget: 215, bedTarget: 60 })
    expect(job.secondsLeft).toBeGreaterThan(0)
  })

  it('rounds missing readings to null instead of NaN', () => {
    const ctx = context({ printerPaused: true })
    const job = klass.options.computed.activeJob.get.call(ctx) as any
    expect(job.nozzle).toBeNull()
    expect(job.bed).toBeNull()
    expect(job.file).toBeNull()
  })
})

describe('PrintersPageMixin.activeTemps', () => {
  it('is null with neither heater reporting', () => {
    expect(klass.options.computed.activeTemps.get.call(context())).toBeNull()
  })

  it('gives rounded temps with one heater', () => {
    const ctx = context({ $store: { state: { printer: { printer: { extruder: { temperature: 33.6, target: 0 } } } }, getters: {} } })
    expect(klass.options.computed.activeTemps.get.call(ctx)).toMatchObject({ nozzle: 34, bed: null })
  })
})

describe('PrintersPageMixin.page and the mixed-content note', () => {
  it('builds an empty page with no directory entries', () => {
    const page = klass.options.computed.page.get.call(context()) as any
    expect(page.groups).toEqual([])
    expect(page.other).toEqual([])
  })

  it('mixedContentBlocked is false with no other tiles', () => {
    expect(klass.options.computed.mixedContentBlocked.get.call(context())).toBe(false)
  })

  it('carries the mixed-content note text', () => {
    const vm = new (PrintersPageMixin as never as new () => { mixedContentNote: string })()
    expect(vm.mixedContentNote).toContain('mixed content')
  })

  it('onAccountChanged bumps the connecting tick', () => {
    const ctx = context()
    klass.options.methods.onAccountChanged.call(ctx)
    expect(ctx.connectingTick).toBe(1)
  })
})

describe('PrintersPageMixin tile actions', () => {
  it('foundActionsFor and offlineActionsFor pass the tile entry through', () => {
    const ctx = context({ foundActions: vi.fn(() => ['set-up']), actionsFor: vi.fn(() => ['open']) })
    expect(klass.options.methods.foundActionsFor.call(ctx, tile())).toEqual(['set-up'])
    expect(klass.options.methods.offlineActionsFor.call(ctx, tile())).toEqual(['open'])
    expect((ctx.foundActions as any).mock.calls[0][0]).toMatchObject({ key: 'e1' })
  })

  it('onFoundAction routes set-up and nearby-info to the found-entry opener', () => {
    const ctx = context({ openFoundEntry: vi.fn(), onAction: vi.fn() })
    klass.options.methods.onFoundAction.call(ctx, (tile() as any).entry, 'set-up')
    expect(ctx.openFoundEntry).toHaveBeenCalledTimes(1)
    klass.options.methods.onFoundAction.call(ctx, (tile() as any).entry, 'nearby-info')
    expect(ctx.openFoundEntry).toHaveBeenCalledTimes(2)
    klass.options.methods.onFoundAction.call(ctx, (tile() as any).entry, 'open')
    expect(ctx.onAction).toHaveBeenCalledWith(expect.objectContaining({ key: 'e1' }), 'open')
  })

  it('onFoundRow and onOfflineRow delegate with the tile entry', () => {
    const ctx = context({ openFoundEntry: vi.fn(), onAction: vi.fn() })
    ;(ctx as any).onFoundAction = (e: unknown, id: string) => klass.options.methods.onFoundAction.call(ctx, e, id)
    klass.options.methods.onFoundRow.call(ctx, tile(), 'set-up')
    expect(ctx.openFoundEntry).toHaveBeenCalledTimes(1)
    klass.options.methods.onOfflineRow.call(ctx, tile(), 'remove')
    expect(ctx.onAction).toHaveBeenCalledWith(expect.objectContaining({ key: 'e1' }), 'remove')
  })

  it('onFoundCancel cancels the open for the tile entry', () => {
    const ctx = context({ cancelOpen: vi.fn() })
    klass.options.methods.onFoundCancel.call(ctx, tile())
    expect(ctx.cancelOpen).toHaveBeenCalledWith(expect.objectContaining({ key: 'e1' }))
  })
})

describe('PrintersPageMixin.connectSteps', () => {
  it('is null when Bluetooth is not wanted for the tile', () => {
    expect(klass.options.methods.connectSteps.call(context(), tile())).toBeNull()
    expect(klass.options.methods.connectSteps.call(context(), tile({ entry: { key: 'e1', host: 'h', endpointId: null, nearby: null } }))).toBeNull()
  })

  it('marks Finding, Connecting or Opening as the attempt goes', () => {
    ble.wants = true
    expect(klass.options.methods.connectSteps.call(context(), tile())).toBe('[Finding ep1] > Connecting > Opening'.replace('ep1', 'Boxwood'))
    ble.carrying = true
    expect(klass.options.methods.connectSteps.call(context(), tile())).toBe('Finding Boxwood > Connecting > [Opening]')
    ble.carrying = false
    ;(activationState as any).switching = 'ep1'
    expect(klass.options.methods.connectSteps.call(context(), tile())).toBe('Finding Boxwood > [Connecting] > Opening')
  })
})
