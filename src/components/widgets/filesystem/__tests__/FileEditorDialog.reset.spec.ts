import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const gate = await vi.hoisted(async () => (await import('vue')).default.observable({ manage: true as boolean | null, printing: false, paused: false }))
const api = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  copy: vi.fn(),
  move: vi.fn(),
  confirm: vi.fn()
}))

vi.mock('@/mixins/muon-gates', async () => {
  const Vue = (await import('vue')).default
  return {
    default: Vue.extend({
      computed: {
        canManageAccess: () => gate.manage,
        printerPrinting: () => gate.printing,
        printerPaused: () => gate.paused,
        printerBusy: () => gate.printing || gate.paused
      },
      methods: { emergencyStop () {} }
    })
  }
})
vi.mock('@/mixins/browser', async () => ({ default: (await import('vue')).default.extend({ computed: { isMobileUserAgent: () => false } }) }))
vi.mock('@/api/httpClientActions', () => ({
  httpClientActions: { serverFilesGet: api.get, serverFilesUploadPost: api.post, serverFilesCopy: api.copy, serverFilesMove: api.move }
}))
vi.mock('@/api/socketActions', () => ({ SocketActions: { serverFilesCopy: api.copy, serverFilesMove: api.move } }))
vi.mock('../FileEditor.vue', () => ({ default: { name: 'FileEditor', methods: { focus () {} }, render: (h: any) => h('div') } }))
vi.mock('../FileEditorTextOnly.vue', () => ({ default: { name: 'FileEditorTextOnly', render: (h: any) => h('div') } }))
vi.mock('@/util/is-web-assembly-supported', () => ({ default: () => true }))
vi.mock('@/eventBus', () => ({ EventBus: { $emit: vi.fn() } }))

const { default: FileEditorDialog } = await import('../FileEditorDialog.vue')
const { isCalibrationCfg } = await import('@/services/files/calibration-reset')

const DEFAULTS = '[stepper_z]\nposition_endstop: 0.1\n\n[probe]\nz_offset: -1.25\n'

function open (props: Record<string, unknown> = {}, saveConfigPending = false, apiUrl = 'http://printer') {
  return mount(FileEditorDialog, {
    propsData: { value: true, root: 'calibration', path: 'calibration', filename: 'calibration.cfg', contents: '[probe]\nz_offset: -9\n', ...props },
    stubs: {
      'v-dialog': { template: '<div><slot /></div>' },
      'v-card': { template: '<div><slot /></div>' },
      'v-toolbar': { template: '<div><slot /></div>' },
      'v-toolbar-title': { template: '<div><slot /></div>' },
      'v-toolbar-items': { template: '<div><slot /></div>' },
      'v-spacer': true,
      'v-icon': true,
      'peripherals-dialog': true,
      'app-btn': { props: ['disabled'], template: '<button :disabled="disabled" @click="$emit(\'click\', $event)"><slot /></button>' }
    },
    mocks: {
      $t: (key: string) => key,
      $tc: (key: string) => key,
      $confirm: api.confirm,
      $vuetify: { breakpoint: { smAndDown: false } },
      $store: {
        state: {
          config: { apiUrl, uiSettings: { editor: { codeLens: false, textSize: 'm', saveAndRestart: 'never', confirmDirtyEditorClose: false } } },
          files: { uploads: [] },
          printer: { printer: { configfile: { save_config_pending: saveConfigPending } } }
        },
        getters: {
          'server/getConfigMapByFilename': () => ({}),
          'config/getDisplayName': 'Printer',
          'auth/getCurrentUser': { username: 'u' }
        },
        dispatch: vi.fn()
      }
    }
  })
}

const button = (w: ReturnType<typeof open>) => w.find('[data-tid="files-reset-defaults"]')
const ready = async (w: ReturnType<typeof open>) => { (w.vm as any).editorReady = true; await w.vm.$nextTick() }
const uploaded = async () => {
  const [file, path, root, andPrint] = api.post.mock.calls[0]
  return { name: file.name as string, text: await new Promise<string>(resolve => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.readAsText(file as Blob) }), path, root, andPrint }
}

beforeEach(() => {
  gate.manage = true; gate.printing = false; gate.paused = false
  api.get.mockReset().mockResolvedValue({ data: DEFAULTS, headers: {} })
  api.post.mockReset().mockResolvedValue({ data: {} })
  api.copy.mockReset()
  api.move.mockReset()
  api.confirm.mockReset().mockResolvedValue(true)
})

describe('Reset to defaults in the calibration editor', () => {
  it('shows for calibration/calibration.cfg to an owner or admin', async () => {
    const w = open()
    await ready(w)
    expect(button(w).exists()).toBe(true)
    expect(button(w).attributes('disabled')).toBeUndefined()
    w.destroy()
  })

  it.each([
    ['operator or viewer (the printer says no)', { manage: false }, {}],
    ['access not known yet', { manage: null }, {}],
    ['another file in the calibration root', {}, { filename: 'other.cfg' }],
    ['calibration.cfg in a folder', {}, { path: 'calibration/old' }],
    ['calibration.cfg in the config root', {}, { root: 'config', path: 'config' }],
    ['a read-only editor', {}, { readonly: true }]
  ])('is hidden for %s', async (_name, g, props) => {
    Object.assign(gate, g)
    const w = open(props)
    await ready(w)
    expect(button(w).exists()).toBe(false)
    w.destroy()
  })

  it('names the file by root, folder and filename', () => {
    expect(isCalibrationCfg('calibration', '', 'calibration.cfg')).toBe(true)
    expect(isCalibrationCfg('calibration', 'calibration', 'calibration.cfg')).toBe(true)
    expect(isCalibrationCfg('calibration', 'calibrationx', 'calibration.cfg')).toBe(false)
  })

  it('does nothing on Cancel', async () => {
    api.confirm.mockResolvedValue(false)
    const w = open()
    await ready(w)
    await button(w).trigger('click')
    await new Promise(resolve => setTimeout(resolve))
    expect(api.confirm).toHaveBeenCalledTimes(1)
    expect(api.get).not.toHaveBeenCalled()
    expect(api.post).not.toHaveBeenCalled()
    expect((w.vm as any).updatedContent).toBe('[probe]\nz_offset: -9\n')
    w.destroy()
  })

  it('on Reset reads defaults/calibration.cfg, then uploads those exact bytes to root calibration, calibration.cfg', async () => {
    const w = open()
    await ready(w)
    await button(w).trigger('click')
    await vi.waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
    expect(api.get.mock.calls[0][0]).toBe('defaults/calibration.cfg')
    expect(await uploaded()).toEqual({ name: 'calibration.cfg', text: DEFAULTS, path: '', root: 'calibration', andPrint: false })
    await vi.waitFor(() => expect((w.vm as any).updatedContent).toBe(DEFAULTS))
    expect((w.vm as any).dirty).toBe(false)
    expect(w.find('[data-tid="files-reset-message"]').text()).toContain('Restart Klipper')
    w.destroy()
  })

  it('says unsaved edits will be discarded when there are some', async () => {
    const w = open()
    await ready(w);
    (w.vm as any).updatedContent = 'edited'
    await w.vm.$nextTick()
    await button(w).trigger('click')
    expect(api.confirm.mock.calls[0][0]).toContain('unsaved edits')
    expect(api.confirm.mock.calls[0][1]).toMatchObject({ buttonTrueText: 'Reset', buttonFalseText: 'Cancel' })
    w.destroy()
  })

  it('writes nothing and says so when the defaults cannot be read (404)', async () => {
    api.get.mockRejectedValue({ response: { status: 404, data: 'File not found' } })
    const w = open()
    await ready(w)
    await button(w).trigger('click')
    await vi.waitFor(() => expect(w.find('[data-tid="files-reset-message"]').exists()).toBe(true))
    expect(w.find('[data-tid="files-reset-message"]').text()).toBe("This printer's default calibration couldn't be read")
    expect(api.post).not.toHaveBeenCalled()
    expect((w.vm as any).updatedContent).toBe('[probe]\nz_offset: -9\n')
    w.destroy()
  })

  it('shows the printer\'s message and changes nothing when the upload is refused (403)', async () => {
    api.post.mockRejectedValue({ response: { status: 403, data: { error: { message: 'calibration content refused' } } } })
    const w = open()
    await ready(w)
    await button(w).trigger('click')
    await vi.waitFor(() => expect(w.find('[data-tid="files-reset-message"]').exists()).toBe(true))
    expect(w.find('[data-tid="files-reset-message"]').text()).toContain('calibration content refused')
    expect((w.vm as any).updatedContent).toBe('[probe]\nz_offset: -9\n')
    expect((w.vm as any).dirty).toBe(false)
    w.destroy()
  })

  it.each([
    ['printing', { printing: true }, false, false],
    ['paused', { paused: true }, false, false],
    ['SAVE_CONFIG results are pending', {}, true, false],
    ['reaching the printer from away', {}, false, true]
  ])('is off, with a reason, while %s, and the method refuses too', async (_name, g, pending, away) => {
    Object.assign(gate, g)
    const w = open({}, pending, away ? 'https://muon-cloud.invalid' : 'http://printer')
    await ready(w)
    expect(button(w).attributes('disabled')).toBeDefined()
    expect(button(w).attributes('title')).toBeTruthy()
    if (away) expect(button(w).attributes('title')).toBe("Only on the printer's home network.")
    await button(w).trigger('click')
    await (w.vm as any).resetToDefaults()
    expect(api.confirm).not.toHaveBeenCalled()
    expect(api.get).not.toHaveBeenCalled()
    expect(api.post).not.toHaveBeenCalled()
    expect(w.find('[data-tid="files-reset-message"]').text()).toBe(button(w).attributes('title'))
    w.destroy()
  })

  it.each([
    ['a print starts', () => { gate.printing = true }],
    ['a SAVE_CONFIG result is pending', undefined],
    ['the role is lost', () => { gate.manage = false }]
  ])('re-checks after the confirm: nothing is read or written when %s meanwhile', async (_name, change) => {
    const w = open()
    await ready(w)
    api.confirm.mockImplementation(async () => {
      if (change) change()
      else (w.vm as any).$store.state.printer.printer.configfile.save_config_pending = true
      return true
    })
    await (w.vm as any).resetToDefaults()
    expect(api.confirm).toHaveBeenCalledTimes(1)
    expect(api.get).not.toHaveBeenCalled()
    expect(api.post).not.toHaveBeenCalled()
    expect(w.find('[data-tid="files-reset-message"]').exists()).toBe(true)
    w.destroy()
  })

  it('keeps Save off while a reset is running', async () => {
    let release: (v: unknown) => void = () => {}
    api.post.mockReturnValue(new Promise(resolve => { release = resolve }))
    const w = open()
    await ready(w)
    expect(w.find('[data-tid="files-save"]').attributes('disabled')).toBeUndefined()
    await button(w).trigger('click')
    await vi.waitFor(() => expect(api.post).toHaveBeenCalled())
    expect(w.find('[data-tid="files-save"]').attributes('disabled')).toBeDefined()
    release({ data: {} })
    await vi.waitFor(() => expect(w.find('[data-tid="files-save"]').attributes('disabled')).toBeUndefined())
    w.destroy()
  })

  it('keeps Reset off while a save is uploading', async () => {
    const w = open();
    (w.vm as any).$store.state.files.uploads.push({ filepath: 'calibration/calibration.cfg' })
    await ready(w)
    await (w.vm as any).resetToDefaults()
    expect(api.confirm).not.toHaveBeenCalled()
    expect(api.post).not.toHaveBeenCalled()
    w.destroy()
  })

  it('never uses the copy or move routes', async () => {
    const w = open()
    await ready(w)
    await button(w).trigger('click')
    await vi.waitFor(() => expect(api.post).toHaveBeenCalled())
    expect(api.copy).not.toHaveBeenCalled()
    expect(api.move).not.toHaveBeenCalled()
    w.destroy()
  })
})
