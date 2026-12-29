import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import FileSystem from '../FileSystem.vue'
import FileSystemBrowser from '../FileSystemBrowser.vue'
import { SocketActions } from '@/api/socketActions'
import { httpClientActions } from '@/api/httpClientActions'
import { fresh } from '@/services/print-start/__tests__/fresh'
import { EventBus } from '@/eventBus'
import { Filters as filters } from '@/plugins/filters'
import { Globals } from '@/globals'
import Vue from 'vue'
import { clearRemoteThumbnails, MAX_CACHED, MAX_HELD, remoteJobThumbnail, remoteThumbnails } from '@/services/jobs/thumbnail'

vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'm1', printerHomePath: () => '/m1', printerPath: (s: string) => `/${s}` }))

const dir = (name: string) => ({ type: 'directory', name, dirname: name, modified: 1, size: 0, permissions: 'rw' })
const up = { type: 'directory', name: '..', dirname: '..', modified: 0, size: 0 }
const file = (name: string, extra: Record<string, unknown> = {}) => ({
  type: 'file', name, filename: name, extension: name.split('.').pop(), path: 'gcodes', modified: 1, size: 10, permissions: 'rw', ...extra
})

interface Setup { at?: { path: string }, path?: string, ready?: boolean, confirm?: boolean, folder?: unknown[] }

function mountFiles ({ path = 'gcodes', at = Vue.observable({ path }), ready = true, confirm = true, folder = [] }: Setup = {}) {
  const dispatch = vi.fn()
  const $confirm = vi.fn(async () => confirm)
  const rootProperties = { readonly: false, accepts: ['.gcode'], canView: ['.png'], filterTypes: [] }
  const wrapper = shallowMount(FileSystem, {
    propsData: { roots: ['gcodes', 'config'], name: 'test', bulkActions: true },
    mocks: {
      $store: {
        state: { files: { uploads: [] }, config: { uiSettings: { editor: { autoEditExtensions: ['.cfg'] }, general: {}, fileSystem: { activeFilters: {} }, spoolman: {} } } },
        getters: {
          'files/getRootProperties': () => rootProperties,
          'files/isRootAvailable': () => true,
          'files/getCurrentPathByRoot': () => at.path,
          'files/getDirectory': () => folder,
          'config/getMergedTableHeaders': (h: unknown) => h,
          'spoolman/getAvailable': false,
          'server/componentSupport': () => true
        },
        dispatch,
        commit: vi.fn()
      },
      $t: (k: string) => k,
      $tc: (k: string, n: number) => `${k}:${n}`,
      $waits: { onFileSystem: 'onFileSystem' },
      $confirm,
      $filters: filters,
      $route: { meta: {}, path: '/x' },
      $router: { currentRoute: { name: 'Jobs', path: '/x' }, push: vi.fn() }
    },
    computed: {
      controlReady: () => ready,
      klippyReady: () => ready,
      printerPrinting: () => false,
      printerPaused: () => false,
      busy: () => false,
      hasWaitsBy: () => () => false,
      printerName: () => 'M1',
      panelTarget: () => 'a|p'
    },
    stubs: ['file-system-toolbar', 'file-system-bulk-actions', 'file-system-browser', 'file-system-context-menu',
      'file-editor-dialog', 'file-name-dialog', 'app-drag-overlay', 'file-system-upload-dialog', 'file-preview-dialog',
      'v-card']
  })
  Object.defineProperty(wrapper.vm, '$route', { value: { meta: {}, path: '/m1' }, configurable: true })
  return { wrapper, vm: wrapper.vm as any, dispatch, $confirm }
}

describe('file manager: pictures from folder to folder (KAN-721)', () => {
  const createObjectURL = URL.createObjectURL
  const revokeObjectURL = URL.revokeObjectURL
  beforeEach(() => { vi.spyOn(SocketActions, 'serverFilesGetDirectory').mockImplementation(vi.fn() as any) })
  afterEach(() => {
    clearRemoteThumbnails()
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = revokeObjectURL
    vi.restoreAllMocks()
  })

  it('leaves the picture the cache holds alone when its preview closes', async () => {
    URL.revokeObjectURL = vi.fn()
    const { vm } = mountFiles()
    vm.getThumb = () => ({ url: 'blob:cached', width: 300 })
    await vm.handleViewThumbnail(file('a.gcode'))
    await Vue.nextTick()
    vm.filePreviewState.open = false
    await Vue.nextTick()
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
  })

  it('cuts the cache back on a folder change, and it never passes the fixed limit', async () => {
    let n = 0
    URL.createObjectURL = vi.fn(() => `blob:f${++n}`)
    URL.revokeObjectURL = vi.fn()
    const at = Vue.observable({ path: 'gcodes' })
    mountFiles({ at })
    const held = () => Object.keys(remoteThumbnails.urls).length
    const read = vi.fn(async () => {
      expect(held()).toBeLessThanOrEqual(MAX_HELD)
      return new Blob(['png'])
    })
    for (let folder = 0; folder < 4; folder++) {
      at.path = `gcodes/f${folder}`
      // The folder redraws, then the cache is cut back.
      await new Promise(resolve => setTimeout(resolve))
      expect(held()).toBeLessThanOrEqual(MAX_CACHED)
      const before = read.mock.calls.length
      for (let i = 0; i < 350; i++) remoteJobThumbnail('p1', `/f${folder}/${i}.png`, 1, read)
      await vi.waitFor(() => expect(read.mock.calls.length).toBe(before + 350), { timeout: 20000 })
      await new Promise(resolve => setTimeout(resolve))
      // The folder on screen is whole, over the trimmed size.
      expect(held()).toBeGreaterThanOrEqual(350)
      expect(held()).toBeLessThanOrEqual(MAX_HELD)
    }
  }, 60000)
})

describe('file manager: folders', () => {
  beforeEach(() => { vi.spyOn(SocketActions, 'serverFilesGetDirectory').mockImplementation(vi.fn() as any) })
  afterEach(() => { vi.restoreAllMocks() })

  it('opens a folder when its row is clicked, and forgets the selection', () => {
    const { vm, dispatch } = mountFiles({ folder: [dir('parts')] })
    vm.selected = [file('a.gcode')]
    vm.handleRowClick(dir('parts'), { type: 'click' })
    expect(dispatch).toHaveBeenCalledWith('files/updateCurrentPathByRoot', { root: 'gcodes', path: 'gcodes/parts' })
    expect(vm.selected).toEqual([])
  })

  it('goes up from the .. row', () => {
    const { vm, dispatch } = mountFiles({ path: 'gcodes/parts/small', folder: [up] })
    vm.handleRowClick(up, { type: 'click' })
    expect(dispatch).toHaveBeenCalledWith('files/updateCurrentPathByRoot', { root: 'gcodes', path: 'gcodes/parts' })
  })

  it('shows the breadcrumbs for the folder it is in, and a crumb opens that folder', () => {
    const { vm, dispatch } = mountFiles({ path: 'gcodes/parts/small' })
    expect(vm.crumbs.map((c: any) => c.label)).toEqual(['gcodes', 'parts', 'small'])
    vm.handleCrumb({ label: 'parts', path: 'parts' })
    expect(dispatch).toHaveBeenCalledWith('files/updateCurrentPathByRoot', { root: 'gcodes', path: 'gcodes/parts' })
    vm.handleCrumb({ label: 'gcodes', path: '' })
    expect(dispatch).toHaveBeenCalledWith('files/updateCurrentPathByRoot', { root: 'gcodes', path: 'gcodes' })
  })

  it('moves a dragged file into a folder', () => {
    const { vm } = mountFiles({ path: 'gcodes' })
    const move = vi.spyOn(SocketActions, 'serverFilesMove').mockImplementation(vi.fn() as any)
    vm.handleMove([file('a.gcode')], dir('parts'))
    expect(move).toHaveBeenCalledWith('gcodes/a.gcode', 'gcodes/parts/a.gcode')
  })
})

describe('file manager: bulk delete', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('asks once for the whole selection, counting the files and not the .. row', async () => {
    const { vm, $confirm } = mountFiles()
    vi.spyOn(SocketActions, 'serverFilesDeleteFile').mockImplementation(vi.fn() as any)
    await vm.handleRemove([up, file('a.gcode'), file('b.gcode')])
    expect($confirm).toHaveBeenCalledTimes(1)
    expect(($confirm.mock.calls[0] as unknown[])[0]).toBe('app.general.simple_form.msg.confirm_delete:2')
  })

  it('deletes nothing when the answer is no', async () => {
    const { vm } = mountFiles({ confirm: false })
    const del = vi.spyOn(SocketActions, 'serverFilesDeleteFile').mockImplementation(vi.fn() as any)
    const delDir = vi.spyOn(SocketActions, 'serverFilesDeleteDirectory').mockImplementation(vi.fn() as any)
    await vm.handleRemove([file('a.gcode'), dir('parts')])
    expect(del).not.toHaveBeenCalled()
    expect(delDir).not.toHaveBeenCalled()
  })

  it('deletes each file, and each folder with what is in it, when confirmed', async () => {
    const { vm } = mountFiles()
    const del = vi.spyOn(SocketActions, 'serverFilesDeleteFile').mockImplementation(vi.fn() as any)
    const delDir = vi.spyOn(SocketActions, 'serverFilesDeleteDirectory').mockImplementation(vi.fn() as any)
    await vm.handleRemove([up, file('a.gcode'), dir('parts')])
    expect(del).toHaveBeenCalledWith('gcodes/a.gcode')
    expect(delDir).toHaveBeenCalledWith('gcodes/parts', true)
    expect(del).toHaveBeenCalledTimes(1)
  })
})

describe('file manager: upload', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it.each([true, false])('only copies an internal drop on the wrapper, not an already-handled row: %s', async (onWrapper) => {
    const { vm, wrapper } = mountFiles()
    const copy = vi.spyOn(SocketActions, 'serverFilesCopy').mockImplementation(vi.fn() as any)
    const target = {}
    await vm.handleDrop({
      target,
      currentTarget: onWrapper ? target : {},
      stopPropagation: vi.fn(),
      dataTransfer: { types: [Globals.FILE_DATA_TRANSFER_TYPES.files], getData: () => JSON.stringify({ path: 'gcodes/source', items: ['part.gcode'] }) }
    })
    expect(copy).toHaveBeenCalledTimes(onWrapper ? 1 : 0)
    wrapper.destroy()
  })

  it('ignores an empty external drop', async () => {
    const { vm, wrapper } = mountFiles()
    const upload = vi.spyOn(vm, 'handleUpload')
    await vm.handleDrop({ stopPropagation: vi.fn(), dataTransfer: { types: [], files: [], items: [] } })
    expect(upload).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('uploads into the folder it is in and shows it is busy meanwhile', async () => {
    const { vm, dispatch } = mountFiles({ path: 'gcodes/parts' })
    const upload = vi.spyOn(vm, 'uploadFiles').mockResolvedValue(['parts/a.gcode'])
    const files = [new File(['x'], 'a.gcode')]
    await vm.handleUpload(files, false)
    expect(upload).toHaveBeenCalledWith(files, 'parts', 'gcodes', false, expect.any(Function))
    expect(dispatch).toHaveBeenCalledWith('wait/addWait', 'onFileSystem/gcodes/parts/')
    expect(dispatch).toHaveBeenLastCalledWith('wait/removeWait', 'onFileSystem/gcodes/parts/')
  })

  it('upload and print uploads first, then prints through the asked-first path', async () => {
    const { vm, $confirm } = mountFiles({ path: 'gcodes/parts' })
    const upload = vi.spyOn(vm, 'uploadFiles').mockResolvedValue(['parts/a.gcode'])
    const again = vi.spyOn(vm, 'printAgain').mockResolvedValue(undefined)
    const start = vi.spyOn(SocketActions, 'printerPrintStart').mockImplementation(vi.fn() as any)
    await vm.handleUpload([new File(['x'], 'a.gcode')], true)
    expect(upload.mock.calls[0][3]).toBe(false)
    expect(again).toHaveBeenCalledWith('parts/a.gcode')
    expect(start).not.toHaveBeenCalled()
    expect($confirm).not.toHaveBeenCalled()
  })

  it('upload and print ends in the one start call for that file, and only after a yes', async () => {
    vi.spyOn(httpClientActions, 'get').mockResolvedValue(fresh() as never)
    const start = vi.spyOn(SocketActions, 'printerPrintStart').mockImplementation(vi.fn() as any)
    for (const yes of [false, true]) {
      const { vm, $confirm } = mountFiles({ path: 'gcodes/parts', confirm: yes })
      vi.spyOn(vm, 'uploadFiles').mockResolvedValue(['parts/a.gcode'])
      await vm.handleUpload([new File(['x'], 'a.gcode')], true)
      expect($confirm).toHaveBeenCalledTimes(1)
      expect(start.mock.calls).toEqual(yes ? [['parts/a.gcode']] : [])
    }
  })

  it('does not print after a batch of files, or when the printer changed mid-upload', async () => {
    const { vm } = mountFiles()
    const again = vi.spyOn(vm, 'printAgain').mockResolvedValue(undefined)
    vi.spyOn(vm, 'uploadFiles').mockResolvedValue(['a.gcode', 'b.gcode'])
    await vm.handleUpload([new File(['x'], 'a.gcode'), new File(['y'], 'b.gcode')], true)
    expect(again).not.toHaveBeenCalled()
    vi.spyOn(vm, 'uploadFiles').mockResolvedValue(false)
    await vm.handleUpload([new File(['x'], 'a.gcode')], true)
    expect(again).not.toHaveBeenCalled()
  })

  it('does not print a file whose upload was cancelled or failed', async () => {
    const { vm } = mountFiles()
    const again = vi.spyOn(vm, 'printAgain').mockResolvedValue(undefined)
    const emit = vi.spyOn(EventBus, '$emit')
    vi.spyOn(vm, 'uploadFiles').mockResolvedValue([])
    await vm.handleUpload([new File(['x'], 'a.gcode')], true)
    expect(again).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalledWith('Stopped: the printer changed', expect.anything())
  })

  it('stops the rest of a batch when the printer or account changes', async () => {
    const { vm } = mountFiles()
    let target = 'a|p'
    Object.defineProperty(vm, 'panelTarget', { get: () => target, configurable: true })
    let guard: () => boolean = () => true
    vi.spyOn(vm, 'uploadFiles').mockImplementation(async (_f: any, _p: any, _r: any, _a: any, can: any) => { guard = can; return [] })
    await vm.handleUpload([new File(['x'], 'a.gcode')], false)
    expect(guard()).toBe(true)
    target = 'b|p'
    expect(guard()).toBe(false)
  })

  it('cancels an upload that has not started by marking it, and one that has by aborting it', () => {
    const { vm, dispatch } = mountFiles()
    vm.handleCancelUpload({ filepath: 'a.gcode', loaded: 0, size: 10, complete: false })
    expect(dispatch).toHaveBeenCalledWith('files/updateFileUpload', { filepath: 'a.gcode', cancelled: true })
    const abort = vi.fn()
    vm.handleCancelUpload({ filepath: 'b.gcode', loaded: 5, size: 10, complete: false, abortController: { abort } })
    expect(abort).toHaveBeenCalled()
  })
})

describe('file manager: context menu actions', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('opens the menu for the row that was right-clicked, or for the whole selection', async () => {
    const { vm } = mountFiles()
    const a = file('a.gcode')
    const b = file('b.gcode')
    vm.handleRowClick(a, { type: 'contextmenu', clientX: 10, clientY: 20 })
    await vm.$nextTick()
    expect(vm.contextMenuState).toMatchObject({ open: true, x: 10, y: 20, file: a })
    vm.contextMenuState.open = false
    vm.selected = [a, b]
    vm.handleRowClick(a, { type: 'contextmenu', clientX: 1, clientY: 2 })
    await vm.$nextTick()
    expect(vm.contextMenuState.file).toEqual([a, b])
  })

  it('preheats to the first layer temperatures in the file', () => {
    const { vm } = mountFiles()
    const send = vi.spyOn(vm, 'sendGcode').mockImplementation(() => undefined)
    vm.handlePreheat(file('a.gcode', { first_layer_extr_temp: 215, first_layer_bed_temp: 60 }))
    expect(send).toHaveBeenCalledWith('M104 S215')
    expect(send).toHaveBeenCalledWith('M140 S60')
  })

  it('renames and duplicates through the name dialog, as moves and copies', () => {
    const { vm } = mountFiles({ path: 'gcodes/parts' })
    const move = vi.spyOn(SocketActions, 'serverFilesMove').mockImplementation(vi.fn() as any)
    const copy = vi.spyOn(SocketActions, 'serverFilesCopy').mockImplementation(vi.fn() as any)
    vm.handleRenameDialog(file('a.gcode'))
    vm.fileNameDialogState.handler('b.gcode')
    expect(move).toHaveBeenCalledWith('gcodes/parts/a.gcode', 'gcodes/parts/b.gcode')
    vm.handleDuplicateDialog(file('a.gcode'))
    vm.fileNameDialogState.handler('c.gcode')
    expect(copy).toHaveBeenCalledWith('gcodes/parts/a.gcode', 'gcodes/parts/c.gcode')
  })

  it('puts files in the queue, skipping folders and files the printer cannot print', async () => {
    const { vm } = mountFiles()
    vi.spyOn(httpClientActions, 'get').mockRejectedValue(new Error('not asked here'))
    const queue = vi.spyOn(SocketActions, 'serverJobQueuePostJob').mockImplementation(vi.fn() as any)
    vm.handleEnqueue([file('a.gcode', { path: 'gcodes/x' }), dir('parts'), file('notes.txt')])
    await vi.waitFor(() => expect(queue).toHaveBeenCalledWith(['gcodes/x/a.gcode']))
  })

  it('print asks first, as Jobs does, and starts only on yes', async () => {
    const yes = mountFiles()
    vi.spyOn(httpClientActions, 'get').mockResolvedValue(fresh() as never)
    const start = vi.spyOn(SocketActions, 'printerPrintStart').mockImplementation(vi.fn() as any)
    await yes.vm.handlePrint(file('a.gcode', { path: 'parts' }))
    expect(yes.$confirm).toHaveBeenCalledTimes(1)
    expect(start).toHaveBeenCalledWith('parts/a.gcode')
    start.mockClear()
    const no = mountFiles({ confirm: false })
    await no.vm.handlePrint(file('a.gcode'))
    expect(start).not.toHaveBeenCalled()
  })

  it('says why when Control is not ready, and does not print', async () => {
    const { vm, $confirm } = mountFiles({ ready: false })
    const start = vi.spyOn(SocketActions, 'printerPrintStart').mockImplementation(vi.fn() as any)
    const emit = vi.spyOn(EventBus, '$emit').mockImplementation(vi.fn() as any)
    await vm.handlePrint(file('a.gcode'))
    expect(emit).toHaveBeenCalledWith(expect.stringContaining("Can't print yet"), expect.objectContaining({ type: 'warning' }))
    expect($confirm).not.toHaveBeenCalled()
    expect(start).not.toHaveBeenCalled()
  })
})

describe('file manager: selection and delete paths', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('deletes from the folder that was open when the dialog was asked', async () => {
    const { vm } = mountFiles({ path: 'gcodes/parts' })
    const del = vi.spyOn(SocketActions, 'serverFilesDeleteFile').mockImplementation(vi.fn() as any)
    let folder = 'gcodes/parts'
    Object.defineProperty(vm, 'currentPath', { get: () => folder, configurable: true })
    vm.$confirm = vi.fn(async () => { folder = 'gcodes/other'; return true })
    await vm.handleRemove([file('a.gcode')])
    expect(del).toHaveBeenCalledWith('gcodes/parts/a.gcode')
  })

  it('keeps the selection when the list refreshes, and drops only what is gone', async () => {
    const a = file('a.gcode')
    const b = file('b.gcode')
    const { vm } = mountFiles({ folder: [a, b] })
    vm.selected = [a, b]
    vm.onFilesChange()
    expect(vm.selected).toEqual([a, b])
    Object.defineProperty(vm, 'files', { get: () => [b], configurable: true })
    vm.onFilesChange()
    expect(vm.selected).toEqual([b])
  })
})

describe('file manager: sorting', () => {
  const sort = (rows: any[], by: string, desc: boolean) => filters.fileSystemSort([...rows], [by], [desc], 'en', 'default')

  it('keeps the .. row and folders first, whatever the column', () => {
    const rows = [file('b.gcode', { size: 5 }), dir('zeta'), file('a.gcode', { size: 50 }), up]
    expect(sort(rows, 'size', true).map(r => r.name)).toEqual(['..', 'zeta', 'a.gcode', 'b.gcode'])
    expect(sort(rows, 'size', false).map(r => r.name)).toEqual(['..', 'zeta', 'b.gcode', 'a.gcode'])
  })

  it('sorts by print time and by filament from the metadata in the file', () => {
    const rows = [file('a.gcode', { estimated_time: 100, filament_total: 9 }), file('b.gcode', { estimated_time: 300, filament_total: 2 })]
    expect(sort(rows, 'estimated_time', true).map(r => r.name)).toEqual(['b.gcode', 'a.gcode'])
    expect(sort(rows, 'filament_total', false).map(r => r.name)).toEqual(['b.gcode', 'a.gcode'])
  })

  it('remembers the sort for each root, and starts with the newest first', () => {
    const dispatch = vi.fn()
    const state = { config: { uiSettings: { general: {}, fileSystem: { sortBy: { gcodes: 'size' }, sortDesc: {} } } } }
    const ctx: any = { $store: { state, dispatch }, root: 'gcodes' }
    const get = (k: string) => (FileSystemBrowser as any).options.computed[k]
    expect(get('sortBy').get.call(ctx)).toBe('size')
    expect(get('sortDesc').get.call(ctx)).toBe(true)
    get('sortBy').set.call(ctx, 'name')
    expect(dispatch).toHaveBeenCalledWith('config/updateFileSystemSortBy', { root: 'gcodes', value: 'name' })
  })
})
