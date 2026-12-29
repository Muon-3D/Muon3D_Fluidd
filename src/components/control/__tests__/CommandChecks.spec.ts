import Vue from 'vue'
import { mount, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Console from '@/views/Console.vue'
import ConsoleWidget from '@/components/widgets/console/Console.vue'
import CommandBar from '@/components/layout/CommandBar.vue'
import Prompt from '@/components/common/ActionCommandPromptDialog.vue'
import ControlMacros from '../ControlMacros.vue'
import SetupPartsDialog from '@/components/setup/SetupPartsDialog.vue'
import { CHECKING_RIGHTS } from '@/services/muon-ble/granted-role'
import { clearPending, partsGate } from '@/services/setup-anim/gate'
import { headStatus, releaseHandMove, scriptsInFlight } from '@/services/control/safe-move'
import { clearHeld } from '@/services/control/hand-queue'
import { httpClientActions } from '@/api/httpClientActions'
import { notePrintInterrupted } from '@/services/print-start/interrupt'
import { fresh } from '@/services/print-start/__tests__/fresh'
import { EventBus } from '@/eventBus'
import { filamentSend } from '@/mixins/filament-actions'
import { panelStore, panelStubs, waits } from './panel-fixture'

const socket = vi.hoisted(() => ({ printerGcodeScript: vi.fn(), printerEmergencyStop: vi.fn(), serverFilesListRoot: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))
// Lazy panels import the app router. Keep each fixture's route local.
vi.mock('@/router', () => ({ default: {} }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { ready: true, printers: [], account: null, activePrinterId: null } }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'mock', isForeignSlug: () => false, knownPrinters: () => [], printerHomePath: () => '/' }))
vi.mock('@/services/muon-cloud/directory', () => ({ savedName: () => 'Printer' }))
vi.mock('@/services/slicer-bridge/slicerUrl', () => ({ slicerPresence: { state: 'absent' } }))
vi.mock('@/services/dev-mode/state', () => ({ knowDevMode: vi.fn(), showsErrorDetail: () => false }))

let store: ReturnType<typeof panelStore>
let status: any
const mounted: { destroy: () => void }[] = []
const sent = () => socket.printerGcodeScript.mock.calls.map(c => c[0] as string)
const tick = () => vi.advanceTimersByTimeAsync(0)
const stubs = {
  ...panelStubs,
  'dynamic-scroller': { template: '<div />', methods: { scrollToBottom () {} } },
  'v-dialog': { props: ['value'], template: '<div v-if="value"><slot /></div>' }
}

function show (component: any, full = false, computed = {}, propsData = {}) {
  const w = (full ? mount : shallowMount)(component, {
    propsData,
    computed: { isMobileViewport: () => false, sectionContext: () => ({ foreign: false }), ...computed },
    stubs,
    mocks: {
      $store: store,
      $waits: waits,
      $route: { params: { printer: 'mock' }, fullPath: '/control', meta: {} },
      $vuetify: { breakpoint: {} },
      $t: (k: string) => k,
      $filters: {},
      $confirm: vi.fn().mockResolvedValue(true)
    }
  } as any)
  mounted.push(w)
  return w
}

function define (name: string, gcode: string) {
  Vue.set(status.configfile.settings, 'gcode_macro ' + name.toLowerCase(), { gcode })
  store.getters['macros/getMacros'].push({ name: name.toLowerCase(), visible: true })
}

function state (now: string) {
  store.getters['printer/getPrinterState'] = now
  Vue.set(status, 'print_stats', { state: now === 'ready' || now === 'busy' ? 'standby' : now })
  Vue.set(status, 'idle_timeout', { state: now === 'ready' ? 'Ready' : 'Printing' })
}

function prompt (command: string, text = 'Go', checking = false) {
  const button = { text, command }
  store.state.console.promptDialog = { open: true, items: [{ ...button, type: 'button' }], footerButtons: [button] }
  return show(Prompt, true, checking ? { commandControlAvailable: () => false, noControlReason: () => CHECKING_RIGHTS } : {})
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(EventBus, '$emit')
  store = panelStore()
  status = store.state.printer.printer
  state('ready')
  store.state.config.uiSettings.general.enableKeyboardShortcuts = true
  Object.assign(store.getters, {
    'config/getDisplayName': 'Printer',
    'console/getConsoleEntries': [],
    'console/getAllKnownCommands': {},
    'macros/getVisibleMacros': [{ id: 'main', name: null, macros: store.getters['macros/getMacros'] }],
    'files/getRootFiles': () => []
  })
})

afterEach(() => {
  mounted.splice(0).forEach(w => w.destroy())
  clearHeld()
  releaseHandMove()
  scriptsInFlight.count = 0
  clearPending()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.useRealTimers()
})

const lacksPlate = () => Vue.set(status, 'm1_machine', { missing: { home_z: ['plate_absent'], home_xy: [], print: ['plate_absent'] } })

describe('M1 mixed scripts', () => {
  const script = 'G28 X Y\nPAUSE\nG1 Z10\nCANCEL_PRINT\nTURN_OFF_HEATERS\nM107'
  const immediate = ['PAUSE', 'CANCEL_PRINT', 'TURN_OFF_HEATERS', 'M107']
  it.each(['chip', 'typed', 'widget', 'palette', 'prompt'])('%s sends just the urgent lines immediately and explains the rest', async entry => {
    state('printing')
    const w = entry === 'prompt' ? prompt(script) : show(entry === 'palette' ? CommandBar : entry === 'widget' ? ConsoleWidget : Console)
    const vm = w.vm as any
    if (entry === 'chip') {
      const chip = { command: script, send: true }
      expect(vm.chipOff(chip)).toBe(false)
      vm.tapQuick(chip)
    } else if (entry === 'typed') {
      vm.command = script
      vm.send()
    } else if (entry === 'palette') {
      vm.query = '> ' + script
      vm.runAt(0)
    } else if (entry === 'widget') {
      store.state.console.consoleCommand = script
      vm.sendCommand(script)
    } else vm.handleClick(vm.dialog.items[0])
    expect(sent()).toEqual(immediate)
    await tick()
    expect(vm.commandRefusal).toContain('The rest was not sent.')
    expect(vm.commandRefusal).toMatch(/printing|print is running/i)
    expect(sent()).toEqual(immediate)
    expect(partsGate.pending).toBeNull()
  })

  it.each(['M25', 'M524', 'M104 S0', 'M109 S0', 'M140 S0', 'M190 S0', 'M141 S0', 'M191 S0', 'M106 S0', 'M107', 'SET_PART_FAN SPEED=0', 'SET_FAN_SPEED FAN=part SPEED=0', 'SET_HEATER_TEMPERATURE HEATER=extruder TARGET=0', 'M104 S{0}', 'M106.1 S0', 'TURN_OFF_HEATERS', 'CANCEL_PRINT', 'PAUSE'])('does not hold the outer macro that calls %s', off => {
    state('printing')
    lacksPlate()
    define('PARK', 'G1 X10\nINNER')
    define('INNER', 'PARK\n{% if needed %} ' + off + ' {% endif %}')
    const panel = show(ControlMacros).vm as any
    const macro = panel.offeredMacros.find((m: any) => m.name === 'PARK')
    expect(macro?.disabledWhilePrinting).toBe(false)
    panel.run(macro)
    expect(sent()).toEqual(['PARK'])
    expect(partsGate.pending).toBeNull()
  })

  it('sends off once, then sends only the remainder on a new press', async () => {
    lacksPlate()
    const w = show(SetupPartsDialog, true)
    const vm = show(Console).vm as any
    const read = vi.spyOn(httpClientActions, 'get')
    vm.command = 'G91\nM140 S0\nG1 Z5\nG90'
    vm.send()
    expect(sent()).toEqual(['M140 S0'])
    expect(read).not.toHaveBeenCalled()
    status.m1_machine.missing.home_z = []
    await tick()
    expect(sent()).toEqual(['M140 S0'])
    const answer = fresh()
    Object.assign(answer.data.result.status, { m1_machine: status.m1_machine })
    read.mockResolvedValue(answer as never)
    const go = w.find('[data-tid="parts-go"]')
    await go.trigger('pointerdown')
    await Promise.all([go.trigger('click'), go.trigger('click')])
    await tick()
    expect(read).toHaveBeenCalledOnce()
    expect(sent()).toEqual(['M140 S0', 'G91\nG1 Z5\nG90'])
  })

  it('runs off even when another line fails the sensor preflight', async () => {
    const vm = show(Console).vm as any
    await vm.sendNow('SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0\nM107')
    expect(sent()).toEqual(['M107'])
    expect(vm.commandRefusal).toContain('The rest was not sent.')
    expect(vm.commandRefusal).toMatch(/sensor/i)
  })

  it.each(['move question', 'start question', 'move read', 'start read', 'newer message', 'edited line'])('reports a partial send interrupted during a %s without replacing newer feedback', async where => {
    const waiting = where.endsWith('question')
    const start = where.startsWith('start')
    if (waiting) lacksPlate()
    else Vue.set(status, 'm1_machine', { missing: { home_z: [], home_xy: [], print: [] } })
    show(SetupPartsDialog, true)
    const w = show(Console)
    const vm = w.vm as any
    const answer = fresh()
    Object.assign(answer.data.result.status, { m1_machine: status.m1_machine })
    let finish!: () => void
    const read = new Promise(resolve => { finish = () => resolve(answer) })
    const get = vi.spyOn(httpClientActions, 'get').mockReturnValue(read as never)
    vm.command = 'M107\n' + (start ? 'SDCARD_PRINT_FILE FILENAME=sample.gcode' : 'G28')
    const pending = vm.send()
    await tick()
    expect(sent()).toEqual(['M107'])
    if (waiting) expect(partsGate.pending).not.toBeNull()
    expect(get).toHaveBeenCalledTimes(waiting ? 0 : start ? 2 : 1)
    notePrintInterrupted()
    if (where === 'newer message') vm.commandRefusal = 'Only the emergency stop was sent.'
    if (where === 'edited line') vm.command = 'STATUS'
    clearPending()
    finish()
    await pending
    await tick()
    expect(sent()).toEqual(['M107'])
    if (where === 'newer message') expect(vm.commandRefusal).toBe('Only the emergency stop was sent.')
    else if (where === 'edited line') expect(vm.commandRefusal).toBe('')
    else {
      expect(w.find('[role="alert"]').text()).toContain('The rest was not sent.')
      expect(vm.commandRefusal).toMatch(/interrupted|cancel|pause/i)
    }
  })

  it.each(['M112', 'M 112'])('leaves %s alone on the immediate stop path', command => {
    const vm = show(Console).vm as any
    lacksPlate()
    vm.sendNow('PAUSE\nG28\n' + command + '\nM107')
    expect(socket.printerEmergencyStop).toHaveBeenCalledOnce()
    expect(sent()).toEqual([])
    expect(partsGate.pending).toBeNull()
  })

  it.each(['M112', 'M 112'])('does not look up the command row or its press for a submission containing %s', command => {
    const vm = show(CommandBar).vm as any
    vm.query = '> PAUSE\nG28\n' + command + '\nM107'
    const list = document.createElement('div')
    const lookup = vi.spyOn(list, 'querySelector')
    vm.$refs.list = list
    vm.runAt(0)
    expect(socket.printerEmergencyStop).toHaveBeenCalledOnce()
    expect(sent()).toEqual([])
    expect(lookup).not.toHaveBeenCalled()
    expect(partsGate.pending).toBeNull()
  })
})

describe('M2 pending rights', () => {
  it.each(['CANCEL_AND_CLOSE', 'FILAMENT_INSERT_CANCEL', '_CANCEL_CALIBRATE_PROBE', '_CANCEL_M600', 'BED_PROMPT_CLOSE'])('sends the printer Cancel button for %s even when it only closes a prompt', async command => {
    define(command, 'RESPOND TYPE=command MSG="action:prompt_end"')
    lacksPlate()
    const w = prompt(command, 'Cancel', true)
    const button = w.find('[data-tid="printer-prompt-button-0"]')
    expect(button.attributes('disabled')).toBeUndefined()
    await button.trigger('click')
    expect(sent()).toEqual([command])
    expect(partsGate.pending).toBeNull()
  })

  it('keeps a positive fan request locked even with the disconnected toolhead fallback', async () => {
    define('M106', '{% if toolhead.non_critical_disconnected %}\nM106.1 S0\n{% else %}\nM106.1 {rawparams}\n{% endif %}')
    const button = prompt('M106 S128', 'Fan on', true).find('[data-tid="printer-prompt-item-0"]')
    expect(button.attributes('disabled')).toBeDefined()
    await button.trigger('click')
    expect(sent()).toEqual([])
    await prompt('M106 S0', 'Off', true).find('[data-tid="printer-prompt-item-0"]').trigger('click')
    expect(sent()).toEqual(['M106 S0'])
  })

  it.each(['PAUSE', 'CANCEL_PRINT', 'TURN_OFF_HEATERS', 'M140 S0', 'M107', 'SET_FAN_SPEED FAN=part SPEED=0', 'SECURE_PARK'])('keeps both kinds of %s button working', async command => {
    define('SECURE_PARK', 'G28\nPAUSE')
    state('printing')
    const w = prompt(command, 'Go', true)
    expect(w.text()).toContain(CHECKING_RIGHTS)
    for (const kind of ['item', 'button']) {
      const button = w.find('[data-tid="printer-prompt-' + kind + '-0"]')
      expect(button.attributes('disabled')).toBeUndefined()
      await button.trigger('click')
    }
    expect(sent()).toEqual([command, command])
    expect(partsGate.pending).toBeNull()
  })

  it('only lets the off line through a mixed button while checking rights', async () => {
    const w = prompt('G28\nM107\nM104 S200', 'Cool', true)
    await w.find('[data-tid="printer-prompt-item-0"]').trigger('click')
    expect(sent()).toEqual(['M107'])
    expect(w.text()).toContain('The rest was not sent.')
  })

  it.each(['M104 S200', 'M106 S128', 'G28', 'RESPOND MSG="M107"', 'M104 S0 S230'])('does not allow %s without control', async command => {
    const w = prompt(command, 'Go', true)
    expect(w.find('[data-tid="printer-prompt-item-0"]').attributes('disabled')).toBeDefined()
    const vm = w.vm as any
    vm.handleClick(vm.dialog.items[0])
    expect(sent()).toEqual([])
  })
})

describe('M4 prompt cancellations', () => {
  it.each(['CANCEL_AND_CLOSE', '_CANCEL_CALIBRATE_PROBE', 'DISMISS', 'HOLD_JOB'])('also retires a pending move on %s', async alias => {
    Vue.set(status, 'm1_machine', { missing: { home_z: [], home_xy: [] } })
    define('DISMISS', 'Z_PARK')
    define('HOLD_JOB', 'G1 Z5\nWAIT_HERE')
    define('WAIT_HERE', 'PAUSE')
    const w = prompt(alias, alias === 'DISMISS' ? 'Cancel' : 'Go')
    const answer = fresh()
    Object.assign(answer.data.result.status, { m1_machine: status.m1_machine })
    let finish!: () => void
    const read = new Promise(resolve => { finish = () => resolve(answer) })
    const get = vi.spyOn(httpClientActions, 'get').mockReturnValue(read as never)
    const vm = show(Console).vm as any
    vm.sendNow('G28')
    expect(get).toHaveBeenCalledOnce()
    await w.find('[data-tid="printer-prompt-button-0"]').trigger('click')
    expect(sent()).toEqual([alias])
    finish()
    await tick()
    expect(sent()).toEqual([alias])
  })

  it('does not let a held chip send a move after an intervening interruption', async () => {
    const chip = show(Console).find('[data-tid="console-quick-G28"]')
    await chip.trigger('pointerdown')
    notePrintInterrupted()
    await chip.trigger('click')
    expect(sent()).toEqual([])
  })

  it.each([
    ['ready', 'CANCEL_AND_CLOSE'], ['printing', 'CANCEL_AND_CLOSE'], ['preparing', 'CANCEL_AND_CLOSE'],
    ['busy', '_CANCEL_CALIBRATE_PROBE'], ['busy', 'FINISH_STEP']
  ])('sends Cancel when %s via %s', async (activity, command) => {
    state(activity === 'preparing' ? 'printing' : activity)
    lacksPlate()
    Vue.set(status.m1_machine, 'activity', activity)
    define('CANCEL_AND_CLOSE', 'CANCEL_PRINT\nRESPOND TYPE=command MSG="action:prompt_end"')
    define('CANCEL_PRINT', 'CANCEL_PRINT_BASE\nRESPOND MSG="BED_MESH_CALIBRATE"')
    define('_CANCEL_CALIBRATE_PROBE', '_CLOSE_CALIBRATE_PROBE\n_STOW_IF_IDLE')
    define('_STOW_IF_IDLE', '{% if idle %} Z_PARK {% endif %}')
    define('Z_PARK', 'G0 Z140')
    define('FINISH_STEP', 'Z_PARK')
    const get = vi.spyOn(httpClientActions, 'get').mockResolvedValue(fresh() as never)
    const w = prompt(command, 'CANCEL')
    await w.find('[data-tid="printer-prompt-button-0"]').trigger('click')
    expect(sent()).toEqual([command])
    expect(get).not.toHaveBeenCalled()
    expect(partsGate.pending).toBeNull()
  })

  it.each(['RESPOND MSG="G28"', 'M117 Please run BED_MESH_CALIBRATE', 'M118 G1 X10', '{% set reason = "G28" %}', '{action_respond_info("PRINT_START")}', '; G28', '# PAUSE'])('reads no moves in %s', async body => {
    state('printing')
    define('MESSAGE', body)
    const vm = show(Console).vm as any
    await vm.sendNow('MESSAGE')
    expect(sent()).toEqual(['MESSAGE'])
  })

  it.each(['RESPOND MSG="PAUSE"', 'M117 M107', '# CANCEL_PRINT', '{% set name = "TURN_OFF_HEATERS" %}', 'SET_GCODE_VARIABLE MACRO=PAUSE VARIABLE=message VALUE="M107"', 'M104 S200', 'M106 S255'])('reads no urgent action in %s beside a move', async body => {
    state('printing')
    define('STEP', body + '\nG1 Z10')
    await (show(Console).vm as any).sendNow('STEP')
    expect(sent()).toEqual([])
  })
})

describe('M5 paused', () => {
  it.each(['CHOME', 'G28', 'G28 X Y', 'G28.1'])('keeps %s a Home even if an override uses a filament helper', async command => {
    state('paused')
    lacksPlate()
    define('CHOME', 'G28 O STOW=0')
    if (command !== 'CHOME') {
      define('G28', 'FILAMENT_GRAB\nG28.1 {rawparams}')
      define('FILAMENT_GRAB', 'G1 E3')
    }
    const w = prompt(command, 'Home')
    await w.find('[data-tid="printer-prompt-button-0"]').trigger('click')
    expect(sent()).toEqual([])
    expect(w.text()).toMatch(/paused/i)
    const vm = show(Console).vm as any
    await vm.sendNow(command)
    expect(sent()).toEqual([])
    expect(vm.commandRefusal).toMatch(/paused/i)
    expect(partsGate.pending).toBeNull()
  })

  it('does not mistake arming a sensor in a moving macro for changing filament', async () => {
    state('paused')
    define('PARK', 'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=1\nG28')
    const vm = show(Console).vm as any
    await vm.sendNow('PARK')
    expect(sent()).toEqual([])
    expect(vm.commandRefusal).toMatch(/paused/i)
  })

  it('keeps a direct Home refused even inside a paused script', async () => {
    state('paused')
    const w = prompt('G28\nM107')
    await w.find('[data-tid="printer-prompt-item-0"]').trigger('click')
    expect(sent()).toEqual(['M107'])
    expect(w.text()).toContain('The rest was not sent.')
    expect(w.text()).toMatch(/paused/i)
  })

  it.each(['FILAMENT_LOAD', 'FILAMENT_UNLOAD', 'LOAD_FILAMENT', 'UNLOAD_FILAMENT', 'M701', 'M702', 'M600', 'FILAMENT_CHANGE'])('allows %s and still refuses Home', async name => {
    state('paused')
    lacksPlate()
    define(name, 'Z_PARK')
    define('Z_PARK', 'G0 Z140')
    const vm = show(Console).vm as any
    await vm.sendNow(name)
    await vm.sendNow('G28')
    expect(sent()).toEqual([name])
    expect(vm.commandRefusal).toMatch(/paused/i)
    expect(partsGate.pending).toBeNull()
  })

  it.each(['_DO_UNLOAD_M600', 'FILAMENT_INSERT_FULL_PURGE_GATE', 'NEXT_STEP'])('lets the printer offer %s during a pause', async command => {
    state('paused')
    lacksPlate()
    define(command, 'Z_PARK')
    define('Z_PARK', 'G0 Z140')
    const w = prompt(command)
    await w.find('[data-tid="printer-prompt-item-0"]').trigger('click')
    expect(sent()).toEqual([command])
    expect(partsGate.pending).toBeNull()
  })
})

describe('idle filament macros', () => {
  afterEach(() => { filamentSend.until = 0 })

  it.each(['LOAD_FILAMENT', 'UNLOAD_FILAMENT', 'CUT_FILAMENT', 'FILAMENT_LOAD', 'M701', 'M702', 'PRINT_END', 'END_PRINT'])('checks a park inside %s before a print', async name => {
    lacksPlate()
    define(name, '_STOW_IF_IDLE')
    define('_STOW_IF_IDLE', 'Z_PARK')
    define('Z_PARK', 'G0 Z140')
    const vm = show(Console).vm as any
    vm.sendNow(name)
    expect(sent()).toEqual([])
    expect(partsGate.pending?.action).toBe('home')
    clearPending()
    state('printing')
    await vm.sendNow(name)
    expect(sent()).toEqual([])
    expect(vm.commandRefusal).toMatch(/running/i)
  })

  it.each(['filament', 'toolhead', 'picker', 'section'])('times and checks the load button in %s', async entry => {
    define('LOAD_FILAMENT', 'Z_PARK')
    define('Z_PARK', 'G0 Z140')
    const w = entry === 'picker'
      ? show((await import('@/components/overview/MaterialPicker.vue')).default)
      : entry === 'section'
        ? show((await import('../FilamentSection.vue')).default)
        : show((await import('@/components/m1/M1PartOptions.vue')).default, false, {}, { part: entry })
    const id = entry === 'picker' ? 'material-load' : entry === 'section' ? 'load-filament' : 'm1-load'
    const button = w.find('[data-tid="' + id + '"]')
    expect(button.attributes('disabled')).toBeUndefined()
    await button.trigger('pointerdown')
    vi.advanceTimersByTime(3001)
    await button.trigger('click')
    expect(sent()).toEqual([])
    expect(filamentSend.until).toBe(0)
    expect(EventBus.$emit).toHaveBeenCalledWith(expect.stringMatching(/too long/i), expect.anything())
    lacksPlate()
    await button.trigger('pointerdown')
    await button.trigger('click')
    expect(partsGate.pending?.action).toBe('home')
    expect(sent()).toEqual([])
    expect(filamentSend.until).toBe(0)
  })

  it.each(['fitted', 'new plan', 'changed macro', 'failed', 'closed'])('starts the send window only for a checked load on %s', async reason => {
    define('LOAD_FILAMENT', 'G28')
    lacksPlate()
    const dialog = show(SetupPartsDialog, true)
    const panel = show((await import('../FilamentSection.vue')).default)
    const vm = panel.vm as any
    const sentLoad = vm.runFilamentPlan('load')
    expect(partsGate.pending?.action).toBe('home')
    expect(sent()).toEqual([])
    expect(filamentSend.until).toBe(0)
    const reply = fresh()
    Object.assign(reply.data.result.status, { m1_machine: { missing: { home_z: [], home_xy: [] } } })
    const get = vi.spyOn(httpClientActions, 'get').mockResolvedValue(reply as never)
    status.m1_machine.missing.home_z = []
    await tick()
    const go = dialog.find('[data-tid="parts-go"]')
    await go.trigger('pointerdown')
    if (reason === 'new plan') store.getters['macros/getMacros'] = []
    if (reason === 'changed macro') status.configfile.settings['gcode_macro load_filament'].gcode = 'G0 Z30'
    if (reason === 'failed') get.mockRejectedValueOnce(new Error('offline'))
    if (reason === 'closed') panel.destroy()
    await go.trigger('click')
    await tick()
    expect(await sentLoad).toBe(reason === 'fitted')
    if (reason === 'fitted') {
      expect(get).toHaveBeenCalledOnce()
      expect(filamentSend.until).toBeGreaterThan(Date.now())
      expect(await vm.runFilamentPlan('load')).toBe(false)
      expect(sent()).toEqual(['LOAD_FILAMENT'])
    } else {
      expect(sent()).toEqual([])
      expect(filamentSend.until).toBe(0)
    }
  })

  it('keeps Unload whole and immediate if it also turns off the heater', async () => {
    define('UNLOAD_FILAMENT', 'M104 S{0}\nZ_PARK')
    define('Z_PARK', 'G1 Z140')
    lacksPlate()
    const vm = show((await import('../FilamentSection.vue')).default).vm as any
    vm.runFilamentPlan('unload')
    expect(sent()).toEqual(['UNLOAD_FILAMENT'])
    expect(partsGate.pending).toBeNull()
    expect(filamentSend.until).toBeGreaterThan(Date.now())
  })
})

describe('common check', () => {
  it.each(['chip', 'prompt', 'macro'])('needs another Enter press after the %s has already sent a move', async source => {
    define('CENTER', 'G1 X5')
    const button = source === 'chip'
      ? show(Console).find('[data-tid="console-quick-G28"]')
      : source === 'prompt'
        ? prompt('CENTER').find('[data-tid="printer-prompt-item-0"]')
        : show(ControlMacros, true).find('[data-tid="macro-CENTER"]')
    const command = source === 'chip' ? 'G28' : 'CENTER'
    const enter = async (repeat: boolean) => {
      button.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true }))
      // The browser activates a focused button on each repeated Enter.
      await button.trigger('click')
      await tick()
    }
    await enter(false)
    expect(sent()).toEqual([command])
    await enter(true)
    vi.advanceTimersByTime(3001)
    await enter(true)
    expect(sent()).toEqual([command])
    await enter(false)
    expect(sent()).toEqual([command, command])
  })

  it('does not retry typed motion when a held Enter repeats after a refusal', async () => {
    const w = show(Console)
    const vm = w.vm as any
    const input = w.find('[data-tid="console-input"]').element
    const enter = async (repeat: boolean) => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, repeat, bubbles: true }))
      await tick()
    }
    state('printing')
    vm.command = 'G1 Z4'
    await enter(false)
    expect(vm.commandRefusal).toMatch(/running/)
    expect(sent()).toEqual([])
    state('ready')
    vi.advanceTimersByTime(3001)
    await enter(true)
    expect(sent()).toEqual([])
    await enter(false)
    expect(sent()).toEqual(['G1 Z4'])
  })

  it.each(['ctrlKey', 'metaKey'])('starts a widget %s shortcut at keydown even after a stale pointer press', async modifier => {
    Vue.set(store.state.console, 'consoleCommand', 'G1 Z2')
    const w = show(ConsoleWidget)
    const vm = w.vm as any
    expect(vm.currentCommand).toBe('G1 Z2')
    const input = w.element.querySelector('console-command-stub')!
    input.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    vi.advanceTimersByTime(3001)
    // ConsoleCommand emits its shortcut synchronously, before keydown bubbles.
    input.addEventListener('keydown', () => vm.sendCommand('G1 Z2'), { once: true })
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', [modifier]: true, bubbles: true }))
    await tick()
    expect(vm.commandRefusal).toBe('')
    expect(sent()).toEqual(['G1 Z2'])
  })

  it('keeps the original widget Enter down time through key repeat and release', async () => {
    Vue.set(store.state.console, 'consoleCommand', 'G1 Z2')
    const w = show(ConsoleWidget)
    const vm = w.vm as any
    expect(vm.currentCommand).toBe('G1 Z2')
    const input = w.element.querySelector('console-command-stub')!
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    vi.advanceTimersByTime(3001)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true }))
    await vm.sendCommand('G1 Z2')
    expect(sent()).toEqual([])
    expect(vm.commandRefusal).toMatch(/too long/i)
  })

  it.each(['G28', 'N10 G1Z20', 'G1 Z-10', 'G1X1Z2', 'G91\nG1 Z1\nG90'])('checks typed %s even without a macro', code => {
    lacksPlate()
    const vm = show(Console).vm as any
    vm.command = 'M105\n' + code
    vm.send()
    expect(sent()).toEqual([])
    expect(partsGate.pending?.action).toBe('home')
  })

  it.each(['widget', 'palette', 'palette macro'])('offers the same question from the %s', entry => {
    lacksPlate()
    define('TOUCH', 'G1 Z1')
    const vm = show(entry === 'widget' ? ConsoleWidget : CommandBar).vm as any
    if (entry === 'widget') {
      store.state.console.consoleCommand = 'G1 Z1'
      vm.sendCommand('G1 Z1')
    } else if (entry === 'palette') {
      vm.query = '>G1 Z1'
      vm.runAt(0)
    } else {
      vm.macroCommands.find((c: any) => c.id === 'macro-touch').run()
    }
    expect(sent()).toEqual([])
    expect(partsGate.pending?.action).toBe('home')
  })

  it.each([
    'G1 {params.X}', 'G1 X{params.X}', 'FORCE_MOVE STEPPER=stepper_x DISTANCE=10', 'MANUAL_STEPPER STEPPER=drive MOVE=10',
    'SHAPER_CALIBRATE', 'BED_MESH_CALIBRATE', 'PROBE_CALIBRATE', 'PID_CALIBRATE HEATER=extruder TARGET=200',
    'TEST_RESONANCES', 'G29', 'Z_ENDSTOP_CALIBRATE', 'OTHER_PYTHON_COMMAND', 'G{code} X1', '{cmd}', 'G1 X1\n{cmd}'
  ])('asks about uncertain %s only when a part is missing', async code => {
    lacksPlate()
    define('CHOICE', code)
    define('WRAPPER', 'CHOICE')
    const w = show(SetupPartsDialog, true)
    const vm = show(Console).vm as any
    vm.command = 'WRAPPER'
    vm.send()
    await tick()
    expect(sent()).toEqual([])
    expect(partsGate.pending).toMatchObject({ uncertain: true, label: 'Wrapper' })
    expect(w.find('[data-tid="parts-question"]').text()).toBe('app.fitted.uncertain')
    expect(w.find('[data-tid="parts-go"]').exists()).toBe(false)
    await w.find('[data-tid="parts-later"]').trigger('click')
    status.m1_machine.missing.home_z = []
    const answer = fresh()
    Object.assign(answer.data.result.status, { m1_machine: status.m1_machine })
    const read = vi.spyOn(httpClientActions, 'get').mockResolvedValue(answer as never)
    vm.send()
    await tick()
    expect(partsGate.pending).toBeNull()
    expect(read).toHaveBeenCalledOnce()
    expect(sent()).toEqual(['WRAPPER'])
  })

  it.each(['chip', 'macro', 'prompt', 'typed'])('counts the %s parts press from pointer down through the read', async source => {
    lacksPlate()
    const w = show(SetupPartsDialog, true)
    define('TOUCH', 'G1 Z1')
    if (source === 'prompt') {
      const p = prompt('TOUCH')
      await p.find('[data-tid="printer-prompt-item-0"]').trigger('click')
    } else if (source === 'macro') {
      const panel = show(ControlMacros).vm as any
      panel.run(panel.arrangedMacros[0])
    } else {
      const vm = show(Console).vm as any
      if (source === 'typed') { vm.command = 'TOUCH'; vm.send() } else vm.sendNow('TOUCH')
    }
    expect(partsGate.pending).toBeTruthy()
    status.m1_machine.missing.home_z = []
    await tick()
    const answer = fresh()
    Object.assign(answer.data.result.status, { m1_machine: status.m1_machine })
    let finish!: () => void
    const http = new Promise(resolve => { finish = () => resolve(answer) })
    vi.spyOn(httpClientActions, 'get').mockReturnValue(http as never)
    const go = w.find('[data-tid="parts-go"]')
    await go.trigger('pointerdown')
    vi.advanceTimersByTime(2100)
    await go.trigger('click')
    vi.advanceTimersByTime(901)
    finish()
    await tick()
    expect(sent()).toEqual([])
    expect(EventBus.$emit).toHaveBeenCalledWith(expect.stringMatching(/too long|expired/i), expect.anything())
  })

  it.each(['chip', 'prompt'])('never adds another three seconds after a %s start press', async source => {
    lacksPlate()
    const w = show(SetupPartsDialog, true)
    const command = 'SDCARD_PRINT_FILE FILENAME=test.gcode'
    const answer = fresh()
    Object.assign(answer.data.result.status, { m1_machine: status.m1_machine })
    let finish!: () => void
    const http = new Promise(resolve => { finish = () => resolve(answer) })
    const read = vi.spyOn(httpClientActions, 'get').mockReturnValue(http as never)
    if (source === 'chip') (show(Console).vm as any).sendNow(command)
    else await prompt(command).find('[data-tid="printer-prompt-button-0"]').trigger('click')
    expect(read).not.toHaveBeenCalled()
    status.m1_machine.missing.print = []
    await tick()
    const go = w.find('[data-tid="parts-go"]')
    await go.trigger('pointerdown')
    vi.advanceTimersByTime(2100)
    await go.trigger('click')
    await tick()
    expect(read).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(901)
    finish()
    await tick()
    expect(sent()).toEqual([])
  })
})

it.each(['chip', 'prompt', 'macro'])('counts the initial %s press even without a question', async source => {
  define('CENTER', 'G1 X5')
  const prepare = () => {
    if (source === 'chip') return show(Console).find('[data-tid="console-quick-G28"]')
    if (source === 'prompt') return prompt('CENTER').find('[data-tid="printer-prompt-item-0"]')
    return show(ControlMacros, true).find('[data-tid="macro-CENTER"]')
  }
  const button = prepare()
  expect(button.exists()).toBe(true)
  await button.trigger('pointerdown')
  vi.advanceTimersByTime(3001)
  await button.trigger('click')
  await tick()
  expect(sent()).toEqual([])
  await button.trigger('pointerdown')
  await button.trigger('click')
  expect(sent()).toEqual([source === 'chip' ? 'G28' : 'CENTER'])
})

describe('macro buttons and command lifetime', () => {
  it.each(['paused', 'busy', 'printing'])('explains a disabled move while %s without discouraging an urgent action', async activity => {
    state(activity)
    define('PARK_PRINTER', 'G28 X')
    define('COOL_DOWN', 'G28 X\nM107')
    const { default: List } = await import('@/components/console/ConsoleMacros.vue')
    const panel = show(ControlMacros, true)
    const list = show(List, true, {}, { busy: true })
    for (const [w, prefix] of [[panel, 'macro-'], [list, 'console-macro-']] as const) {
      const move = w.find('[data-tid="' + prefix + 'PARK_PRINTER"]')
      const off = w.find('[data-tid="' + prefix + 'COOL_DOWN"]')
      expect(move.attributes('disabled')).toBeDefined()
      expect(move.attributes('title')).toContain(activity)
      expect(w.text()).toContain(activity)
      expect(off.attributes('disabled')).toBeUndefined()
      expect(off.attributes('title')).not.toMatch(/printing|busy|paused/i)
    }
  })

  it.each(['M600', 'M701', 'M702', 'FILAMENT_LOAD', 'FILAMENT_UNLOAD', 'FILAMENT_CHANGE'])('leaves %s available during a filament change', async name => {
    state('paused')
    lacksPlate()
    define(name, 'G28 X Y\nG1 Z5')
    const panel = show(ControlMacros, true)
    const button = panel.find('[data-tid="macro-' + name + '"]')
    expect(button.attributes('disabled')).toBeUndefined()
    await button.trigger('click')
    expect(sent()).toEqual([name])
    expect(partsGate.pending).toBeNull()
  })

  it.each(['typed line', 'prompt', 'macro body', 'nested macro', 'account', 'pagehide', 'other tab', 'lost plate', 'lost connection'])('invalidates a pending read on a change to the %s', async what => {
    define('TRIP', 'SECOND')
    define('SECOND', 'G1 Z5')
    lacksPlate()
    status.m1_machine.missing.home_z = []
    let finish!: () => void
    const answer = fresh()
    Object.assign(answer.data.result.status, { m1_machine: { missing: { home_z: [], home_xy: [] } } })
    const read = new Promise(resolve => { finish = () => resolve(answer) })
    vi.spyOn(httpClientActions, 'get').mockReturnValue(read as never)
    const vm = what === 'prompt' ? prompt('TRIP').vm as any : show(Console).vm as any
    if (what === 'prompt') vm.handleClick(vm.dialog.items[0])
    else {
      vm.command = 'TRIP'
      vm.send()
    }
    expect(sent()).toEqual([])
    switch (what) {
      case 'typed line': vm.command = 'G28'; break
      case 'prompt': store.state.console.promptDialog.open = false; break
      case 'macro body': define('TRIP', 'G28'); break
      case 'nested macro': define('SECOND', 'G28'); break
      case 'account': store.getters['auth/getAuthenticated'] = false; store.getters['auth/getAuthenticated'] = true; break
      case 'lost connection': store.getters['socket/getConnectionState'] = false; store.getters['socket/getConnectionState'] = true; break
      case 'lost plate': status.m1_machine.missing.home_z = ['plate_absent']; status.m1_machine.missing.home_z = []; break
      case 'pagehide': window.dispatchEvent(new Event('pagehide')); break
      case 'other tab': window.dispatchEvent(new StorageEvent('storage', { key: 'parts-press' })); break
    }
    finish()
    await tick()
    expect(sent()).toEqual([])
  })

  it('keeps the permission check for an explicit viewer', async () => {
    const button = { type: 'button', text: 'Cancel', command: 'CANCEL_PRINT' }
    Vue.set(store.state.console, 'promptDialog', { open: true, items: [button], footerButtons: [] })
    const w = show(Prompt, true, { commandControlAvailable: () => false, noControlReason: () => 'Viewer' })
    await tick()
    expect(w.find('[data-tid="printer-prompt-item-0"]').attributes('disabled')).toBeDefined()
    ;(w.vm as any).handleClick(button)
    expect(sent()).toEqual([])
  })
})

it('passes the original press through the command bar Home action', async () => {
  const { default: HomeCommand } = await import('../HomeCommand')
  show(HomeCommand)
  const bar = show(CommandBar, true)
  const vm = bar.vm as any
  vm.open = true
  vm.query = 'home'
  await tick()
  const button = bar.find('[data-tid="command-home"]')
  expect(button.exists()).toBe(true)
  await button.trigger('pointerdown')
  vi.advanceTimersByTime(3001)
  await button.trigger('click')
  expect(sent()).toEqual([])
  expect(EventBus.$emit).toHaveBeenCalledWith(expect.stringMatching(/too long/i), expect.anything())
})

it.each([['toolhead', 'm1-pad-home'], ['toolhead', 'm1-pad-e'], ['plate', 'm1-home'], ['plate', 'm1-plate-up']])('counts the press on the %s control %s', async (part, id) => {
  const { default: Options } = await import('@/components/m1/M1PartOptions.vue')
  headStatus.fresh = true
  Vue.set(status.gcode_move, 'gcode_position', [100, 87, 12.4, 0])
  store.getters['printer/getHomedAxes'] = () => true
  const w = shallowMount(Options, {
    propsData: { part },
    stubs,
    mocks: { $store: store, $waits: waits, $route: { params: {} }, $t: (key: string) => key }
  } as any)
  mounted.push(w)
  const button = w.find('[data-tid="' + id + '"]')
  expect(button.attributes('disabled')).toBeUndefined()
  await button.trigger('pointerdown')
  vi.advanceTimersByTime(3001)
  await button.trigger('click')
  await tick()
  expect(sent()).toEqual([])
  expect(EventBus.$emit).toHaveBeenCalledWith(expect.stringMatching(/too long/i), expect.anything())
})

describe('movement in the same submission as a start', () => {
  const job = 'SDCARD_PRINT_FILE FILENAME=sample.gcode'
  const script = 'G28\n' + job
  const machine = () => ({ missing: { home_z: [] as string[], home_xy: [] as string[], print: ['filament_absent'] } })
  const reply = (m = machine(), state = 'standby') => {
    const answer = fresh(state, state === 'paused')
    Object.assign(answer.data.result.status, { m1_machine: m })
    return answer
  }

  it('uses the same final status and queue check for the entire remainder', async () => {
    Vue.set(status, 'm1_machine', machine())
    show(SetupPartsDialog, true)
    const vm = show(Console).vm as any
    const read = vi.spyOn(httpClientActions, 'get').mockResolvedValue(reply() as never)
    vm.command = 'M107\n' + script
    await vm.send()
    expect(sent()).toEqual(['M107', script])
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('asks once about the union of the print and move parts', async () => {
    const m = machine()
    m.missing.home_xy = ['column_absent']
    m.missing.print = ['plate_absent']
    Vue.set(status, 'm1_machine', m)
    const w = show(SetupPartsDialog, true)
    const vm = show(Console).vm as any
    const read = vi.spyOn(httpClientActions, 'get').mockResolvedValue(reply() as never)
    vm.command = 'G28 X Y\n' + job
    const pending = vm.send()
    await tick()
    expect(w.find('[data-tid="setup-parts-item-spine"]').exists()).toBe(true)
    expect(w.find('[data-tid="setup-parts-item-plate"]').exists()).toBe(true)
    m.missing.home_xy = []
    await tick()
    expect(w.find('[data-tid="parts-go"]').exists()).toBe(false)
    m.missing.print = ['filament_absent']
    await tick()
    expect(read).not.toHaveBeenCalled()
    const go = w.find('[data-tid="parts-go"]')
    await go.trigger('pointerdown')
    await go.trigger('click')
    await pending
    expect(sent()).toEqual(['G28 X Y\n' + job])
    expect(read).toHaveBeenCalledTimes(2)
  })

  it.each(['load cell', 'lost key', 'paused', 'other script', 'new plate', 'other tab'])('holds all movement on %s in the final start check', async reason => {
    const m = machine()
    Vue.set(status, 'm1_machine', m)
    show(SetupPartsDialog, true)
    const vm = show(Console).vm as any
    const latest = machine()
    if (reason === 'load cell') latest.missing.home_z = ['load_cell_fault']
    if (reason === 'lost key') Reflect.deleteProperty(latest.missing, 'home_z')
    const answer = reply(latest, reason === 'paused' ? 'paused' : 'standby')
    let finish!: () => void
    const queue = new Promise(resolve => { finish = () => resolve(answer) })
    let queueRequested = false
    // If a second status read follows a separate move read, the second
    // answer must not be able to undo the checks on the first one.
    vi.spyOn(httpClientActions, 'get').mockImplementation(((url: string) => {
      if (url.includes('job_queue')) { queueRequested = true; return queue }
      return Promise.resolve(queueRequested ? answer : reply())
    }) as never)
    vm.command = 'M107\n' + (reason === 'paused' ? 'G28\nM24' : script)
    const sending = vm.send()
    await tick()
    expect(queueRequested).toBe(true)
    if (reason === 'new plate') { m.missing.home_z = ['plate_absent']; m.missing.home_z = [] }
    if (reason === 'other tab') window.dispatchEvent(new StorageEvent('storage', { key: 'parts-press' }))
    if (reason === 'other script') scriptsInFlight.count++
    finish()
    await sending
    expect(sent()).toEqual(['M107'])
    expect(vm.commandRefusal).toContain('The rest was not sent.')
    if (reason === 'load cell') expect(vm.commandRefusal).toMatch(/load cell/i)
    if (reason === 'paused') expect(vm.commandRefusal).toMatch(/paused/i)
  })
})
