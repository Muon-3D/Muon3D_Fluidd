import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import QuickActionsMenu from '../QuickActionsMenu.vue'
import { takeAsked } from '@/services/system/restart'
// Fetched at the press by the menu; here already, so that a press is answered within the test's own wait.
import '@/services/system/lead'

vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: null, activePrinterId: null, printers: [] } }))

vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'walnut' }))

const flash = vi.hoisted(() => vi.fn())
vi.mock('@/eventBus', () => ({ EventBus: { $emit: flash, bus: { $on: vi.fn(), $off: vi.fn(), $emit: vi.fn() } } }))

const calls = vi.hoisted(() => ({
  home: vi.fn(),
  motorsOff: vi.fn(),
  coolDown: vi.fn(),
  heatFor: vi.fn(),
  runCheck: vi.fn(),
  sendTypedGcode: vi.fn(),
  sendGcode: vi.fn()
}))

const router = vi.hoisted(() => vi.fn(async () => undefined))

const bedMesh = { id: 'bedMesh', gcode: 'BED_MESH_CALIBRATE', wait: 'w', confirm: '', title: 'Level the bed' }

function show (computed: Record<string, unknown> = {}, confirm = vi.fn(async (): Promise<boolean> => true)) {
  return shallowMount(QuickActionsMenu, {
    computed: {
      controlLock: () => '',
      controlReady: () => true,
      panelTarget: () => 'printer-a',
      busy: () => false,
      printLocked: () => false,
      restartRefusal: () => '',
      checksBlocked: () => '',
      checks: () => [bedMesh],
      materials: () => [],
      material: () => null,
      loadedMaterial: () => ({ name: 'PLA', presetId: 'pla', nozzle: 215, bed: 60 }),
      printerPrinting: () => false,
      printerPaused: () => false,
      printerState: () => 'ready',
      filamentMacros: () => [{ name: 'M600', config: { gcode: 'M117 hi' } }, { name: 'UNLOAD_FILAMENT', config: { gcode: 'M104 S250' } }],
      ...computed
    },
    methods: { ...calls, openFilamentPanel: router },
    mocks: { $store: { getters: {}, state: { console: { promptDialog: { open: false } } } }, $confirm: confirm },
    stubs: {
      'v-menu': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /><slot /></div>' },
      'frame-icon': true
    }
  })
}

const item = (w: ReturnType<typeof show>, id: string) => w.find(`[data-tid="quick-${id}"]`)

afterEach(() => { vi.clearAllMocks() })

describe('QuickActionsMenu', () => {
  it('closes before a System question', async () => {
    const menu = show()
    await menu.setData({ open: true })
    window.dispatchEvent(new Event('system-question-opening'))
    expect(menu.vm.$data.open).toBe(false)
    menu.destroy()
  })

  it('draws the lightning bolt from the frame icon set', () => {
    const w = show()
    expect(w.find('[data-tid="quick-actions"]').html()).toContain('name="bolt"')
  })

  it('lists the seven actions, with Restart Klipper below the rule', () => {
    const w = show()
    expect(['home', 'preheat', 'cool', 'filament', 'level', 'motors', 'restart'].every(id => item(w, id).exists())).toBe(true)
    expect(item(w, 'preheat').text()).toContain('Preheat PLA')
    expect(w.findAll('.acct-menu__rule')).toHaveLength(1)
  })

  it('runs Control commands: home, motors off, cool down, preheat, level and restart', async () => {
    const w = show()
    for (const id of ['home', 'motors', 'cool', 'preheat', 'level', 'restart']) await item(w, id).trigger('click')
    expect(calls.home).toHaveBeenCalledTimes(1)
    expect(calls.motorsOff).toHaveBeenCalledTimes(1)
    expect(calls.coolDown).toHaveBeenCalledTimes(1)
    expect(calls.heatFor).toHaveBeenCalledWith(expect.objectContaining({ name: 'PLA' }))
    expect(calls.runCheck).toHaveBeenCalledWith(bedMesh)
    expect(calls.sendTypedGcode).toHaveBeenCalledWith('RESTART')
  })

  it('idle, change filament sends nothing and opens the material panel on Control (KAN-1700)', async () => {
    const w = show()
    await item(w, 'filament').trigger('click')
    expect(calls.sendGcode).not.toHaveBeenCalled()
    expect(router).toHaveBeenCalledTimes(1)
  })

  it('paused or prompting, change filament is off and sends nothing', async () => {
    for (const over of [{ printerPaused: () => true, printerPrinting: () => true, busy: () => true }]) {
      const w = show(over)
      expect(item(w, 'filament').attributes('aria-disabled')).toBe('true')
      await item(w, 'filament').trigger('click')
      expect(calls.sendGcode).not.toHaveBeenCalled()
    }
  })

  it('does nothing, and says why, when Control is not ready', async () => {
    const w = show({ controlLock: () => 'Klipper is not ready', checksBlocked: () => 'Klipper is not ready', restartRefusal: () => 'Not sent. Klipper is not connected.' })
    expect(item(w, 'home').attributes('aria-disabled')).toBe('true')
    expect(w.find('[data-tid="quick-home-reason"]').text()).toBe('Klipper is not ready')
    expect(w.find('[data-tid="quick-restart-reason"]').text()).toBe('Klipper is not connected.')
    for (const id of ['home', 'motors', 'cool', 'preheat', 'level', 'restart', 'filament']) await item(w, id).trigger('click')
    for (const fn of Object.values(calls)) expect(fn).not.toHaveBeenCalled()
  })

  it('does not home or turn motors off while printing, but still offers cool down', async () => {
    const w = show({ busy: () => true })
    expect(w.find('[data-tid="quick-home-reason"]').text()).toBe('Not while the printer is printing.')
    expect(w.find('[data-tid="quick-motors-reason"]').text()).toBe('Not while the printer is printing.')
    expect(w.find('[data-tid="quick-cool-reason"]').exists()).toBe(false)
    await item(w, 'home').trigger('click')
    await item(w, 'cool').trigger('click')
    expect(calls.home).not.toHaveBeenCalled()
    expect(calls.coolDown).toHaveBeenCalledTimes(1)
  })
})

describe('while a print runs (KAN-2606)', () => {
  it('offers no Home and no Motors off, only a plain line, and still offers cool down', () => {
    const w = show({ busy: () => true, printLocked: () => true })
    expect(w.find('[data-tid="quick-printing"]').text()).toBe('Moving the toolhead is off while printing.')
    expect(item(w, 'home').exists()).toBe(false)
    expect(item(w, 'motors').exists()).toBe(false)
    expect(item(w, 'cool').exists()).toBe(true)
  })
})

describe('on a printer that is printing', () => {
  const busy = { busy: () => true, printerPrinting: () => true }
  const flush = () => new Promise(resolve => setTimeout(resolve, 0))

  it('asks before preheat changes the running print temperatures, and does nothing if declined', async () => {
    const confirm = vi.fn(async (): Promise<boolean> => false)
    const w = show(busy, confirm)
    await item(w, 'preheat').trigger('click')
    await flush()
    expect(confirm).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ title: 'Change the temperatures of the running print?' }))
    expect(calls.heatFor).not.toHaveBeenCalled()
  })

  it('preheats once the question is answered yes', async () => {
    const confirm = vi.fn(async (): Promise<boolean> => true)
    const w = show(busy, confirm)
    await item(w, 'preheat').trigger('click')
    await flush()
    expect(calls.heatFor).toHaveBeenCalledTimes(1)
  })

  it('asks before change filament pauses the print, and does nothing if declined', async () => {
    const confirm = vi.fn(async (): Promise<boolean> => false)
    const w = show(busy, confirm)
    await item(w, 'filament').trigger('click')
    await flush()
    expect(confirm).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ title: 'Pause the print to change filament?' }))
    expect(calls.sendGcode).not.toHaveBeenCalled()
  })

  it('changes filament once the question is answered yes', async () => {
    const w = show(busy, vi.fn(async (): Promise<boolean> => true))
    await item(w, 'filament').trigger('click')
    await flush()
    expect(calls.sendGcode).toHaveBeenCalledWith('M600')
  })
})

describe('when the printer is idle', () => {
  it('preheats without asking; change filament sends nothing and opens the panel', async () => {
    const confirm = vi.fn(async (): Promise<boolean> => true)
    const w = show({}, confirm)
    await item(w, 'preheat').trigger('click')
    await item(w, 'filament').trigger('click')
    expect(confirm).not.toHaveBeenCalled()
    expect(calls.heatFor).toHaveBeenCalledTimes(1)
    expect(calls.sendGcode).not.toHaveBeenCalled()
  })
})

describe('restart', () => {
  const flush = () => new Promise(resolve => setTimeout(resolve, 0))

  it('KAN-15200: while the printer is busy it leads to the System page\'s question, and sends nothing', async () => {
    const currentRoute = { path: '/' }
    const push = vi.fn(async (path: string) => { currentRoute.path = path })
    const w = show({ busy: () => true, printLocked: () => true, commandControlAvailable: () => true, restartRefusal: () => 'Not sent. Wait until the printer has finished and is no longer paused or busy.' })
    Object.defineProperty(w.vm, '$router', { value: { push, currentRoute } })
    expect(w.find('[data-tid="quick-restart-reason"]').exists()).toBe(false)
    await item(w, 'restart').trigger('click')
    await vi.dynamicImportSettled()
    await flush()
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/\/system$/))
    expect(takeAsked(slug => slug === 'walnut')).toBe('klipper')
    expect(calls.sendTypedGcode).not.toHaveBeenCalled()
  })

  it('KAN-15204: at rest: the same', async () => {
    const currentRoute = { path: '/' }
    const push = vi.fn(async (path: string) => { currentRoute.path = path })
    const w = show({ commandControlAvailable: () => true })
    Object.defineProperty(w.vm, '$router', { value: { push, currentRoute } })
    await item(w, 'restart').trigger('click')
    await vi.dynamicImportSettled()
    await flush()
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/\/system$/))
    expect(takeAsked(() => true)).toBe('klipper')
    expect(calls.sendTypedGcode).not.toHaveBeenCalled()
  })

  it('says why when the command is refused', async () => {
    calls.sendTypedGcode.mockResolvedValueOnce(false)
    const w = show({}, vi.fn(async (): Promise<boolean> => true))
    ;(w.vm as unknown as { commandRefusal: string }).commandRefusal = 'Not sent. Klipper is not connected.'
    await item(w, 'restart').trigger('click')
    await vi.dynamicImportSettled()
    await flush()
    expect(flash).toHaveBeenCalledWith('Not sent. Klipper is not connected.', expect.objectContaining({ type: 'error' }))
  })

  it('says nothing when it was sent', async () => {
    calls.sendTypedGcode.mockResolvedValueOnce(true)
    const w = show()
    await item(w, 'restart').trigger('click')
    await vi.dynamicImportSettled()
    await flush()
    expect(flash).not.toHaveBeenCalled()
  })
})
