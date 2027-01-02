import { afterEach, describe, expect, it, vi } from 'vitest'
import FileSystem from '../FileSystem.vue'
import FileEditorDialog from '../FileEditorDialog.vue'
import { EventBus } from '@/eventBus'
import { leadToSystem } from '@/services/system/lead'
import { HALTED, NOT_AT_REST, UNHEARD, restStore, type RestIs } from './rest-store'

vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'm1', printerHomePath: () => '/m1', printerPath: (s: string) => `/${s}` }))
const lead = vi.hoisted(() => ({ why: '', letGo: vi.fn() }))
vi.mock('@/services/system/lead', () => ({ leadToSystem: vi.fn(async () => lead.why), leadPress: () => ({ letGo: lead.letGo }), calledOffSince: () => '' }))

afterEach(() => { lead.why = ''; lead.letGo.mockClear(); vi.mocked(leadToSystem).mockClear() })

/** The Files tile with the editor open on `filename`, saving with `upload`. */
function files (upload: () => Promise<unknown> = async () => ({}), filename = 'printer.cfg', is: Partial<RestIs> = {}) {
  const $store = restStore()
  Object.assign($store.is, is)
  const ctx: any = {
    tile: false,
    visiblePath: '',
    currentRoot: 'config',
    fileEditorDialogState: { open: true, filename, loading: false },
    uploadFile: vi.fn(upload),
    $router: { push: vi.fn() },
    $store,
    firmwareRestartKlippy: vi.fn(),
    serviceRestartMoonraker: vi.fn(),
    serviceRestartByName: vi.fn()
  }
  const save = (restart: string) => (FileSystem as any).options.methods.handleSaveFileChanges.call(ctx, '[printer]\n', restart)
  return { ctx, save }
}

/** The editor's own rule for its Save and restart button. */
const canSaveAndRestart = (service: string, printing: boolean) => (FileEditorDialog as any).options.computed.canSaveAndRestart.get.call({
  readonly: false,
  printerPrinting: printing,
  configMap: { serviceSupported: true, service },
  saveAndRestartMode: 'ask',
  get restartsKlipper () { return service === 'klipper' }
})

describe('the config editor\'s Save and restart for Klipper (KAN-15328)', () => {
  it('at rest: the file is saved, then the restart goes out once; the System page is not asked for', async () => {
    const { ctx, save } = files()
    await save('klipper')
    expect(ctx.uploadFile).toHaveBeenCalledTimes(1)
    expect(ctx.firmwareRestartKlippy).toHaveBeenCalledTimes(1)
    expect(leadToSystem).not.toHaveBeenCalled()
    expect(ctx.serviceRestartByName).not.toHaveBeenCalled()
    expect(ctx.fileEditorDialogState.open).toBe(false)
    expect(lead.letGo).toHaveBeenCalled()
  })

  it.each(['error', 'shutdown'])('Klipper in %s with no print: the restart goes out', async klippy => {
    const { ctx, save } = files(undefined, undefined, { ready: false, klippy })
    await save('klipper')
    expect(ctx.firmwareRestartKlippy).toHaveBeenCalledTimes(1)
    expect(leadToSystem).not.toHaveBeenCalled()
  })

  it.each(HALTED)('Klipper ready at the press and %s at the sending: the System page is asked, nothing is sent here', async (_, is) => {
    let saved = () => {}
    const { ctx, save } = files(() => new Promise<void>(resolve => { saved = resolve }))
    const done = save('klipper')
    Object.assign(ctx.$store.is, is)
    saved()
    await done
    expect(leadToSystem).toHaveBeenCalledTimes(1)
    expect(ctx.firmwareRestartKlippy).not.toHaveBeenCalled()
  })

  it.each(UNHEARD)('%s at the sending: the System page is asked, nothing is sent here', async (_, is) => {
    let saved = () => {}
    const { ctx, save } = files(() => new Promise<void>(resolve => { saved = resolve }))
    const done = save('klipper')
    Object.assign(ctx.$store.is, is)
    saved()
    await done
    expect(leadToSystem).toHaveBeenCalledTimes(1)
    expect(ctx.firmwareRestartKlippy).not.toHaveBeenCalled()
  })

  it('silent at the press and heard again at the sending: at rest, the restart goes out once', async () => {
    let saved = () => {}
    const { ctx, save } = files(() => new Promise<void>(resolve => { saved = resolve }), undefined, { stalled: true })
    const done = save('klipper')
    ctx.$store.is.stalled = false
    saved()
    await done
    expect(ctx.firmwareRestartKlippy).toHaveBeenCalledTimes(1)
    expect(leadToSystem).not.toHaveBeenCalled()
  })

  it('a hot nozzle and no print, also with the setting Always: the System page asks', async () => {
    const { ctx, save } = files(undefined, undefined, { heater: { temperature: 210, target: 210 } })
    await save('klipper')
    expect(leadToSystem).toHaveBeenCalledTimes(1)
    expect(ctx.firmwareRestartKlippy).not.toHaveBeenCalled()
  })

  it.each(NOT_AT_REST)('%s: the System page\'s question is asked for; nothing is restarted here', async (_, is) => {
    const { ctx, save } = files(undefined, undefined, is)
    await save('klipper')
    expect(leadToSystem).toHaveBeenCalledWith(ctx.$router, 'http://hazel.local', 'boards', undefined, expect.objectContaining({ letGo: expect.any(Function) }))
    expect(ctx.firmwareRestartKlippy).not.toHaveBeenCalled()
    expect(ctx.serviceRestartByName).not.toHaveBeenCalled()
    expect(ctx.fileEditorDialogState.open).toBe(false)
    expect(lead.letGo).toHaveBeenCalled()
  })

  it('a print that starts during a slow upload is asked about: at rest is judged at the sending', async () => {
    let saved = () => {}
    const { ctx, save } = files(() => new Promise<void>(resolve => { saved = resolve }))
    const done = save('klipper')
    Object.assign(ctx.$store.is, { state: 'printing', job: 'printing', idle: 'Printing' })
    saved()
    await done
    expect(leadToSystem).toHaveBeenCalledTimes(1)
    expect(ctx.firmwareRestartKlippy).not.toHaveBeenCalled()
  })

  it('the button is offered while printing for Klipper\'s file, and kept off for the other services', () => {
    expect(canSaveAndRestart('klipper', true)).toBe(true)
    expect(canSaveAndRestart('klipper', false)).toBe(true)
    expect(canSaveAndRestart('moonraker', true)).toBe(false)
    expect(canSaveAndRestart('crowsnest', true)).toBe(false)
    expect(canSaveAndRestart('moonraker', false)).toBe(true)
  })

  it('saving fails: no lead, nothing restarted, the editor stays open with the text, and the failure is the one it always was', async () => {
    const failure = new Error('Network Error')
    const { ctx, save } = files(async () => { throw failure })
    await expect(save('klipper')).rejects.toBe(failure)
    expect(leadToSystem).not.toHaveBeenCalled()
    expect(lead.letGo).toHaveBeenCalledTimes(1)
    expect(ctx.firmwareRestartKlippy).not.toHaveBeenCalled()
    expect(ctx.fileEditorDialogState.open).toBe(true)
    expect(ctx.fileEditorDialogState.loading).toBe(false)
  })

  it('saved, but the System page is not reached: both are said', async () => {
    lead.why = 'Nothing was sent. The emergency stop was pressed.'
    const said = vi.spyOn(EventBus, '$emit').mockImplementation(() => {})
    const { ctx, save } = files(undefined, undefined, { state: 'printing', job: 'printing' })
    await save('klipper')
    expect(said).toHaveBeenCalledWith("Saved. Klipper wasn't restarted: Nothing was sent. The emergency stop was pressed.", { type: 'warning', timeout: 15000 })
    expect(ctx.firmwareRestartKlippy).not.toHaveBeenCalled()
    said.mockRestore()
  })

  it('Moonraker and the other services restart as before', async () => {
    const moonraker = files(async () => ({}), 'moonraker.conf')
    await moonraker.save('moonraker')
    expect(moonraker.ctx.serviceRestartMoonraker).toHaveBeenCalledTimes(1)
    const other = files(async () => ({}), 'crowsnest.conf')
    await other.save('crowsnest')
    expect(other.ctx.serviceRestartByName).toHaveBeenCalledWith('crowsnest')
    expect(leadToSystem).not.toHaveBeenCalled()
  })

  it('the editor closes at once for the other services, and stays open for Klipper\'s until it is saved', () => {
    const emitSave = (FileEditorDialog as any).options.methods.emitSave
    for (const [service, open] of [['klipper', true], ['moonraker', false]] as const) {
      const ctx: any = { resetting: false, editorReady: true, configMap: { serviceSupported: true, service }, updatedContent: 'x', $emit: vi.fn(), open: true, get restartsKlipper () { return service === 'klipper' } }
      emitSave.call(ctx, true)
      expect(ctx.$emit).toHaveBeenCalledWith('save', 'x', service)
      expect(ctx.open).toBe(open)
    }
  })
})

describe('KAN-15342: the editor\'s own question before Save and restart says what happens now', () => {
  /** The editor's Save and restart in Ask mode, for `service`'s file, with `lines` changed, in `state`. */
  async function question (service: string, state: 'printing' | 'paused' | 'idle', lines = 1) {
    const $confirm = vi.fn<[string, unknown?], Promise<boolean>>(async () => false)
    const ctx: any = {
      canSaveAndRestart: true,
      saveAndRestartMode: 'ask',
      configMap: { serviceSupported: true, service },
      changed: lines,
      filename: 'printer.cfg',
      printerPrinting: state === 'printing',
      printerPaused: state === 'paused',
      $store: { getters: { 'config/getDisplayName': 'Boxwood' } },
      $confirm,
      emitSave: vi.fn(),
      get restartInfo () { return (FileEditorDialog as any).options.computed.restartInfo.get.call(this) }
    }
    await (FileEditorDialog as any).options.methods.saveAndRestart.call(ctx)
    return $confirm.mock.calls[0][0]
  }

  it.each([
    ['printing', '1 line changed in printer.cfg. Save the file now. Muon3D Print then asks whether to restart Klipper during the print.'],
    ['paused', '1 line changed in printer.cfg. Save the file now. Muon3D Print then asks whether to restart Klipper while the print is paused.'],
    ['idle', "1 line changed in printer.cfg. Restarting Klipper stops a print. Boxwood isn't printing, so it's safe now."]
  ] as const)('Klipper\'s file while %s', async (state, words) => {
    expect(await question('klipper', state)).toBe(words)
  })

  it('more lines, and another service, as before', async () => {
    expect(await question('klipper', 'idle', 3)).toMatch(/^3 lines changed in printer\.cfg\. /)
    expect(await question('moonraker', 'idle', 2)).toBe('2 lines changed in printer.cfg. Saving and restarting restarts Moonraker.')
  })
})
