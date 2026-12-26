import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UsbBrowser from '../UsbBrowser.vue'
import { resetUsb, usb } from '@/services/usb/state'
import type { UsbEntry, UsbJob, UsbStick } from '@/services/usb/types'

const api = vi.hoisted(() => ({
  usbList: vi.fn(),
  usbCopy: vi.fn(),
  usbCancel: vi.fn(),
  usbDownload: vi.fn(),
  usbEject: vi.fn(),
  usbPrint: vi.fn(),
  usbStatus: vi.fn(),
  usbJob: vi.fn(),
  saveBlob: vi.fn()
}))

vi.mock('@/services/usb/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/usb/api')>()
  return {
    ...actual,
    usbList: api.usbList,
    usbCopy: api.usbCopy,
    usbCancel: api.usbCancel,
    usbDownload: api.usbDownload,
    usbEject: api.usbEject,
    usbPrint: api.usbPrint,
    usbStatus: api.usbStatus,
    usbJob: api.usbJob,
    saveBlob: api.saveBlob
  }
})

const makeStick = (overrides: Partial<UsbStick> = {}): UsbStick => ({
  name: 'SANDISK',
  path: 'usb/SANDISK',
  freeBytes: 1_000_000,
  totalBytes: 2_000_000,
  fs: 'vfat',
  writable: false,
  readOnly: false,
  ...overrides
})

const fileEntry = (name: string, overrides: Partial<UsbEntry> = {}): UsbEntry => ({
  name,
  path: `usb/SANDISK/${name}`,
  rel: name,
  size: 100,
  modified: 1705276800,
  isDir: false,
  ...overrides
})

const dirEntry = (name: string, overrides: Partial<UsbEntry> = {}): UsbEntry => ({
  name,
  path: `usb/SANDISK/${name}`,
  rel: name,
  size: 0,
  modified: 1705276800,
  isDir: true,
  ...overrides
})

const makeJob = (overrides: Partial<UsbJob> = {}): UsbJob => ({
  id: 'j1',
  direction: 'to_printer',
  stick: 'SANDISK',
  state: 'running',
  filesTotal: 1,
  filesDone: 0,
  bytesTotal: 100,
  bytesDone: 0,
  current: '',
  items: [],
  skipped: [],
  errors: [],
  reason: '',
  startedAt: 1,
  endedAt: null,
  ...overrides
})

const page = (entries: UsbEntry[], total = entries.length) => ({ entries, total, truncated: false })

const jobPanelStub = {
  props: ['job', 'cancelling'],
  template: '<div v-if="job" data-tid="stub-job" :data-state="job.state" :data-cancelling="String(cancelling)">' +
    '<button type="button" data-tid="stub-job-cancel" @click="$emit(\'cancel\')">CancelJob</button>' +
    '<button type="button" data-tid="stub-job-dismiss" @click="$emit(\'dismiss\')">DismissJob</button></div>'
}
const pickerStub = {
  props: ['value', 'stickName'],
  template: '<div v-if="value" data-tid="stub-picker" :data-stick="stickName">' +
    '<button type="button" data-tid="stub-picker-one" @click="$emit(\'choose\', [\'a.gcode\', \'parts\'])">one</button>' +
    '<button type="button" data-tid="stub-picker-all" @click="$emit(\'choose\', [\'/\'])">all</button>' +
    '<button type="button" data-tid="stub-picker-close" @click="$emit(\'input\', false)">close</button></div>'
}
const dialogStub = { props: ['value'], template: '<div v-if="value" class="dialog"><slot /></div>' }

let wrappers: Array<{ destroy: () => void }> = []
let storeDispatch = vi.fn()
let confirmFn = vi.fn<[text: string, options?: object], Promise<boolean>>(async () => true)

interface MountOptions {
  sticks?: UsbStick[],
  ejected?: Array<{ name: string, at: number | null }>,
  rejected?: Array<{ name: string, fstype: string, label: string }>,
  job?: UsbJob | null,
  supported?: boolean | null,
  controlReady?: boolean,
  mobile?: boolean,
  confirm?: boolean,
  dismissed?: string
}

function mountBrowser (opts: MountOptions = {}) {
  const {
    sticks = [makeStick()],
    ejected = [],
    rejected = [],
    job = null,
    supported = true,
    controlReady = true,
    mobile = false,
    confirm = true,
    dismissed = ''
  } = opts
  resetUsb()
  usb.supported = supported
  usb.status = supported === null ? null : { sticks, ejected, rejected, job }
  usb.job = job
  usb.dismissed = dismissed
  storeDispatch = vi.fn()
  confirmFn = vi.fn<[text: string, options?: object], Promise<boolean>>(async () => confirm)
  const wrapper = mount(UsbBrowser, {
    propsData: { controlReady },
    mocks: {
      $vuetify: { breakpoint: { mobile } },
      $store: { dispatch: storeDispatch },
      $confirm: confirmFn
    },
    stubs: {
      'v-dialog': dialogStub,
      'frame-icon': { props: ['name'], template: '<span />' },
      UsbJobPanel: jobPanelStub,
      UsbPrinterPicker: pickerStub
    }
  })
  wrappers.push(wrapper)
  return wrapper
}

async function flush (wrapper: { vm: any }) {
  await wrapper.vm.$nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await wrapper.vm.$nextTick()
  await new Promise(resolve => setTimeout(resolve, 0))
  await wrapper.vm.$nextTick()
}

const tid = (wrapper: ReturnType<typeof mountBrowser>, id: string) => wrapper.find(`[data-tid="${id}"]`)
const disabled = (wrapper: ReturnType<typeof mountBrowser>, id: string) =>
  (tid(wrapper, id).element as HTMLButtonElement).disabled
const rows = (wrapper: ReturnType<typeof mountBrowser>) => wrapper.findAll('[data-tid="usb-row"]')

async function selectRow (wrapper: ReturnType<typeof mountBrowser>, index: number) {
  await rows(wrapper).at(index).find('[data-tid="usb-row-check"]').setChecked(true)
}

function dialogButton (wrapper: ReturnType<typeof mountBrowser>, tidValue: string, text: string) {
  return tid(wrapper, tidValue).findAll('button').wrappers.find((b: any) => b.text() === text)!
}

beforeEach(() => {
  vi.clearAllMocks()
  resetUsb()
  api.usbList.mockResolvedValue(page([]))
  api.usbCopy.mockResolvedValue('new-job')
  api.usbCancel.mockResolvedValue(undefined)
  api.usbDownload.mockResolvedValue(new Blob(['G28']))
  api.usbEject.mockResolvedValue(undefined)
  api.usbPrint.mockResolvedValue('usb-import/a.gcode')
  api.usbStatus.mockResolvedValue({ sticks: [makeStick()], ejected: [], rejected: [], job: null })
  api.usbJob.mockResolvedValue(null)
  api.saveBlob.mockImplementation(() => {})
})

afterEach(() => {
  for (const wrapper of wrappers) { try { wrapper.destroy() } catch { /* already gone */ } }
  wrappers = []
  resetUsb()
})

describe('UsbBrowser: looking for a stick', () => {
  it('while the first look is outstanding it says so and lists nothing', async () => {
    const wrapper = mountBrowser({ supported: null, sticks: [] })
    await flush(wrapper)
    expect(tid(wrapper, 'usb-loading').exists()).toBe(true)
    expect(tid(wrapper, 'usb-loading').text()).toContain('Looking for a USB stick…')
    expect(api.usbList).not.toHaveBeenCalled()
  })

  it('with no stick it invites one in, and lists nothing', async () => {
    const wrapper = mountBrowser({ sticks: [] })
    await flush(wrapper)
    expect(tid(wrapper, 'usb-none').text()).toContain('No USB stick in the printer')
    expect(tid(wrapper, 'usb-none').text()).toContain('Plug one into the printer\'s USB port')
    expect(api.usbList).not.toHaveBeenCalled()
  })

  it('a rejected stick is named by its fstype', async () => {
    const wrapper = mountBrowser({ sticks: [], rejected: [{ name: 'X', fstype: 'ntfs', label: 'BACKUP' }] })
    await flush(wrapper)
    expect(tid(wrapper, 'usb-none').text()).toContain('can\'t be read (ntfs)')
    expect(tid(wrapper, 'usb-none').text()).toContain('FAT32 or exFAT')
  })

  it('a rejected stick with no fstype is named by its label', async () => {
    const wrapper = mountBrowser({ sticks: [], rejected: [{ name: 'X', fstype: '', label: 'BACKUP' }] })
    await flush(wrapper)
    expect(tid(wrapper, 'usb-none').text()).toContain('can\'t be read (BACKUP)')
  })

  it('a rejected stick with neither fstype nor label is named by its name', async () => {
    const wrapper = mountBrowser({ sticks: [], rejected: [{ name: 'MYSTERY', fstype: '', label: '' }] })
    await flush(wrapper)
    expect(tid(wrapper, 'usb-none').text()).toContain('can\'t be read (MYSTERY)')
  })

  it('a just-ejected stick gets the safe-to-remove screen instead of the empty one', async () => {
    const wrapper = mountBrowser({ sticks: [], ejected: [{ name: 'OLD', at: 5 }] })
    await flush(wrapper)
    expect(tid(wrapper, 'usb-ejected').exists()).toBe(true)
    expect(tid(wrapper, 'usb-ejected').text()).toContain('Safe to remove')
    expect(tid(wrapper, 'usb-ejected').text()).toContain('OLD is ejected')
    expect(tid(wrapper, 'usb-none').exists()).toBe(false)
  })
})

describe('UsbBrowser: listing the stick', () => {
  it('lists the first stick on mount: name, space, rows with kinds and sizes, and the count', async () => {
    api.usbList.mockResolvedValue(page([dirEntry('parts'), fileEntry('a.gcode', { size: 2000 })]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    expect(api.usbList).toHaveBeenCalledWith('SANDISK', '', 0, 100)
    expect(tid(wrapper, 'usb-stick-name').text()).toBe('SANDISK')
    expect(tid(wrapper, 'usb-space').text()).toBe('1 MB free of 2 MB')
    expect(rows(wrapper).length).toBe(2)
    expect(rows(wrapper).at(0).attributes('data-kind')).toBe('folder')
    expect(rows(wrapper).at(0).find('[data-tid="usb-open-folder"]').text()).toContain('parts')
    expect(rows(wrapper).at(1).attributes('data-kind')).toBe('file')
    expect(rows(wrapper).at(1).text()).toContain('a.gcode')
    expect(rows(wrapper).at(1).text()).toContain('2 KB')
    expect(tid(wrapper, 'usb-count').text()).toBe('Showing 2 of 2')
    expect(wrapper.text()).toContain('Modified')
  })

  it('space says only what is free when the total is unknown, and nothing when free space is unknown', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const freeOnly = mountBrowser({ sticks: [makeStick({ totalBytes: null })] })
    await flush(freeOnly)
    expect(tid(freeOnly, 'usb-space').text()).toBe('1 MB free')
    freeOnly.destroy()

    const unknown = mountBrowser({ sticks: [makeStick({ freeBytes: null })] })
    await flush(unknown)
    expect(tid(unknown, 'usb-space').exists()).toBe(false)
  })

  it('with several sticks it offers a picker and loads the chosen one', async () => {
    api.usbList.mockImplementation(async (stick: string) =>
      stick === 'BETA' ? page([fileEntry('b.gcode')]) : page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser({ sticks: [makeStick({ name: 'ALPHA', path: 'usb/ALPHA' }), makeStick({ name: 'BETA', path: 'usb/BETA' })] })
    await flush(wrapper)
    expect(tid(wrapper, 'usb-stick-select').exists()).toBe(true)
    expect(tid(wrapper, 'usb-stick-name').exists()).toBe(false)
    expect(wrapper.text()).toContain('a.gcode')

    await tid(wrapper, 'usb-stick-select').setValue('BETA')
    await flush(wrapper)
    expect(api.usbList).toHaveBeenLastCalledWith('BETA', '', 0, 100)
    expect(wrapper.text()).toContain('b.gcode')
    expect((wrapper.vm as any).stickName).toBe('BETA')
  })

  it('a read-only stick warns that nothing can be copied onto it, but can still be printed from', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser({ sticks: [makeStick({ readOnly: true })] })
    await flush(wrapper)
    expect(tid(wrapper, 'usb-readonly').text()).toContain('read-only')
    expect(disabled(wrapper, 'usb-copy-from-printer')).toBe(true)
    expect(disabled(wrapper, 'usb-copy-all')).toBe(false)
  })

  it('an empty stick root says there is no G-code on it', async () => {
    api.usbList.mockResolvedValue(page([]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    expect(tid(wrapper, 'usb-empty').text()).toContain('No G-code on this stick')
    expect(tid(wrapper, 'usb-empty').text()).toContain('Only G-code files')
  })

  it('while the first page is in flight it says it is reading the stick, then shows the rows', async () => {
    let resolveList: (value: unknown) => void = () => {}
    api.usbList.mockImplementationOnce(() => new Promise(resolve => { resolveList = resolve }))
    const wrapper = mountBrowser()
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('Reading the stick…')
    resolveList(page([fileEntry('a.gcode')]))
    await flush(wrapper)
    expect(rows(wrapper).length).toBe(1)
  })

  it('a failed read shows the error and Try again reloads', async () => {
    api.usbList.mockRejectedValueOnce(new Error('boom'))
    const wrapper = mountBrowser()
    await flush(wrapper)
    expect(tid(wrapper, 'usb-error').text()).toContain('Couldn\'t read the stick')
    expect(tid(wrapper, 'usb-error').text()).toContain('boom')

    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    await tid(wrapper, 'usb-error').find('button').trigger('click')
    await flush(wrapper)
    expect(tid(wrapper, 'usb-error').exists()).toBe(false)
    expect(rows(wrapper).length).toBe(1)
  })

  it('a 404 read means the stick was removed, and the status is re-read', async () => {
    api.usbList.mockRejectedValueOnce({ response: { status: 404, data: 'Not Found' } })
    const wrapper = mountBrowser()
    await flush(wrapper)
    expect((wrapper.vm as any).loadError).toBe('The USB stick was taken out.')
    expect(api.usbStatus).toHaveBeenCalled()
  })

  it('Show more pages in the next entries and updates the count until all are shown', async () => {
    api.usbList
      .mockResolvedValueOnce(page([fileEntry('a.gcode'), fileEntry('b.gcode')], 3))
      .mockResolvedValueOnce(page([fileEntry('c.gcode')], 3))
    const wrapper = mountBrowser()
    await flush(wrapper)
    expect(tid(wrapper, 'usb-count').text()).toBe('Showing 2 of 3')
    expect(tid(wrapper, 'usb-more').text()).toBe('Show more (1 left)')

    await tid(wrapper, 'usb-more').trigger('click')
    await flush(wrapper)
    expect(api.usbList).toHaveBeenLastCalledWith('SANDISK', '', 2, 100)
    expect(rows(wrapper).length).toBe(3)
    expect(tid(wrapper, 'usb-count').text()).toBe('Showing 3 of 3')
    expect(tid(wrapper, 'usb-more').exists()).toBe(false)
  })

  it('a slow answer for a folder already left is dropped', async () => {
    let resolveFirst: (value: unknown) => void = () => {}
    api.usbList
      .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
      .mockResolvedValueOnce(page([fileEntry('in-parts.gcode', { rel: 'parts/in-parts.gcode', path: 'usb/SANDISK/parts/in-parts.gcode' })]))
    const wrapper = mountBrowser()
    await wrapper.vm.$nextTick()
    await (wrapper.vm as any).openFolder('parts')
    await flush(wrapper)
    expect(wrapper.text()).toContain('in-parts.gcode')

    resolveFirst(page([fileEntry('stale.gcode')]))
    await flush(wrapper)
    expect(wrapper.text()).toContain('in-parts.gcode')
    expect(wrapper.text()).not.toContain('stale.gcode')
  })

  it('opening a folder clears the selection, shows crumbs with the current one disabled, and an empty folder says so', async () => {
    api.usbList.mockImplementation(async (_stick: string, rel: string) =>
      rel === 'parts' ? page([]) : page([dirEntry('parts'), fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 1)
    expect((wrapper.vm as any).selected).toEqual(['a.gcode'])

    await rows(wrapper).at(0).find('[data-tid="usb-open-folder"]').trigger('click')
    await flush(wrapper)
    expect((wrapper.vm as any).rel).toBe('parts')
    expect((wrapper.vm as any).selected).toEqual([])
    expect(api.usbList).toHaveBeenLastCalledWith('SANDISK', 'parts', 0, 100)
    expect(tid(wrapper, 'usb-empty').text()).toContain('This folder is empty')

    const crumbs = wrapper.findAll('[data-tid="usb-crumb"]')
    expect(crumbs.wrappers.map((c: any) => c.text())).toEqual(['SANDISK', 'parts'])
    expect((crumbs.at(1).element as HTMLButtonElement).disabled).toBe(true)
    await crumbs.at(0).trigger('click')
    await flush(wrapper)
    expect((wrapper.vm as any).rel).toBe('')
    expect(api.usbList).toHaveBeenLastCalledWith('SANDISK', '', 0, 100)
  })

  it('crumbs for a nested folder navigate to each level', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await (wrapper.vm as any).openFolder('parts/small')
    await flush(wrapper)
    const crumbs = wrapper.findAll('[data-tid="usb-crumb"]')
    expect(crumbs.wrappers.map((c: any) => c.text())).toEqual(['SANDISK', 'parts', 'small'])
    expect((crumbs.at(2).element as HTMLButtonElement).disabled).toBe(true)
    await crumbs.at(1).trigger('click')
    await flush(wrapper)
    expect(api.usbList).toHaveBeenLastCalledWith('SANDISK', 'parts', 0, 100)
  })
})

describe('UsbBrowser: selection and disabled rules', () => {
  it('ticking rows selects them (name click toggles too), ticks the row, and labels Copy with the count', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode'), fileEntry('b.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await rows(wrapper).at(1).find('span.usb__name').trigger('click')
    await wrapper.vm.$nextTick()
    expect((wrapper.vm as any).selected).toEqual(['a.gcode', 'b.gcode'])
    expect(rows(wrapper).at(0).classes()).toContain('usb__row--on')
    expect(rows(wrapper).at(0).attributes('aria-selected')).toBe('true')
    expect(tid(wrapper, 'usb-copy-to-printer').text()).toContain('Copy to printer (2)')
    expect(disabled(wrapper, 'usb-copy-to-printer')).toBe(false)
    expect(disabled(wrapper, 'usb-download')).toBe(false)
    expect(disabled(wrapper, 'usb-print')).toBe(true)

    await rows(wrapper).at(1).find('span.usb__name').trigger('click')
    await wrapper.vm.$nextTick()
    expect((wrapper.vm as any).selected).toEqual(['a.gcode'])
    expect(disabled(wrapper, 'usb-print')).toBe(false)
  })

  it('select-all ticks every row, and again clears them', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode'), dirEntry('parts')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    expect((tid(wrapper, 'usb-select-all').element as HTMLInputElement).checked).toBe(false)
    await tid(wrapper, 'usb-select-all').setChecked(true)
    await wrapper.vm.$nextTick()
    expect((wrapper.vm as any).selected).toEqual(['a.gcode', 'parts'])
    expect((tid(wrapper, 'usb-select-all').element as HTMLInputElement).checked).toBe(true)
    await tid(wrapper, 'usb-select-all').setChecked(false)
    await wrapper.vm.$nextTick()
    expect((wrapper.vm as any).selected).toEqual([])
  })

  it('a selected folder alone selects for copying but is neither downloadable nor printable', async () => {
    api.usbList.mockResolvedValue(page([dirEntry('parts')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    expect(disabled(wrapper, 'usb-copy-to-printer')).toBe(false)
    expect(disabled(wrapper, 'usb-download')).toBe(true)
    expect(disabled(wrapper, 'usb-print')).toBe(true)
    expect(tid(wrapper, 'usb-download').text()).toBe('Download')
  })

  it('with nothing selected: Copy to printer, Download and Print are off, Copy all stays on', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    expect(disabled(wrapper, 'usb-copy-to-printer')).toBe(true)
    expect(tid(wrapper, 'usb-copy-to-printer').text()).toContain('Copy to printer')
    expect(disabled(wrapper, 'usb-copy-all')).toBe(false)
    expect(disabled(wrapper, 'usb-download')).toBe(true)
    expect(disabled(wrapper, 'usb-print')).toBe(true)
    expect(disabled(wrapper, 'usb-copy-from-printer')).toBe(false)
    expect(disabled(wrapper, 'usb-eject')).toBe(false)
  })

  it('while a copy runs: eject, both to-printer copies, copy-from and print are off (eject explains why)', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser({ job: makeJob() })
    await flush(wrapper)
    await selectRow(wrapper, 0)
    expect(disabled(wrapper, 'usb-eject')).toBe(true)
    expect(tid(wrapper, 'usb-eject').attributes('title')).toBe('A copy is running. Cancel it or wait for it to finish.')
    expect(disabled(wrapper, 'usb-copy-to-printer')).toBe(true)
    expect(disabled(wrapper, 'usb-copy-all')).toBe(true)
    expect(disabled(wrapper, 'usb-copy-from-printer')).toBe(true)
    expect(disabled(wrapper, 'usb-print')).toBe(true)
    expect(disabled(wrapper, 'usb-download')).toBe(false)
  })

  it('when Control is not ready, copy-from and print are off but the rest are not', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser({ controlReady: false })
    await flush(wrapper)
    await selectRow(wrapper, 0)
    expect(disabled(wrapper, 'usb-copy-from-printer')).toBe(true)
    expect(disabled(wrapper, 'usb-print')).toBe(true)
    expect(disabled(wrapper, 'usb-copy-to-printer')).toBe(false)
    expect(disabled(wrapper, 'usb-download')).toBe(false)
  })
})

describe('UsbBrowser: copying to the printer', () => {
  it('asks the conflict question first; Cancel closes it without copying', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await tid(wrapper, 'usb-copy-to-printer').trigger('click')
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'usb-conflict').text()).toContain('Copy 1 selected to the printer')
    expect(tid(wrapper, 'usb-conflict').text()).toContain('Keep both.')
    expect(tid(wrapper, 'usb-conflict').text()).toContain('Skip it.')
    expect(tid(wrapper, 'usb-conflict').text()).toContain('Overwrite it.')
    await dialogButton(wrapper, 'usb-conflict', 'Cancel').trigger('click')
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'usb-conflict').exists()).toBe(false)
    expect(api.usbCopy).not.toHaveBeenCalled()
  })

  it('confirming copies the selected paths spelled for Moonraker, defaults to rename, clears the selection and re-reads the job', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode'), fileEntry('b.gcode', { rel: 'parts/b.gcode', path: 'usb/SANDISK/parts/b.gcode' })]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 1)
    await selectRow(wrapper, 0)
    await tid(wrapper, 'usb-copy-to-printer').trigger('click')
    await tid(wrapper, 'usb-conflict-confirm').trigger('click')
    await flush(wrapper)
    expect(api.usbCopy).toHaveBeenCalledWith({
      direction: 'to_printer',
      stick: 'SANDISK',
      items: ['usb/SANDISK/parts/b.gcode', 'usb/SANDISK/a.gcode'],
      onConflict: 'rename'
    })
    expect((wrapper.vm as any).selected).toEqual([])
    expect(api.usbJob).toHaveBeenCalled()
  })

  it('the chosen conflict answer is the one sent', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await tid(wrapper, 'usb-copy-to-printer').trigger('click')
    await tid(wrapper, 'usb-conflict-replace').setChecked(true)
    await tid(wrapper, 'usb-conflict-confirm').trigger('click')
    await flush(wrapper)
    expect(api.usbCopy.mock.calls[0][0].onConflict).toBe('replace')
  })

  it('Copy all asks about everything on the stick and sends the stick root', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await tid(wrapper, 'usb-copy-all').trigger('click')
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'usb-conflict').text()).toContain('Copy everything on the stick to the printer')
    await tid(wrapper, 'usb-conflict-confirm').trigger('click')
    await flush(wrapper)
    expect(api.usbCopy.mock.calls[0][0].items).toEqual(['usb/SANDISK'])
  })

  it('a copy refused because one is already running says so, as a bad notice, and closes the dialog', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    api.usbCopy.mockRejectedValueOnce({ response: { status: 409, data: { error: { message: 'running', reason: 'job_running' } } } })
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await tid(wrapper, 'usb-copy-to-printer').trigger('click')
    await tid(wrapper, 'usb-conflict-confirm').trigger('click')
    await flush(wrapper)
    expect(tid(wrapper, 'usb-notice').text()).toBe('A copy is already running. Wait for it to finish, or cancel it first.')
    expect(tid(wrapper, 'usb-notice').classes()).toContain('usb__notice--bad')
    expect(tid(wrapper, 'usb-conflict').exists()).toBe(false)
  })

  it.each([
    [{ response: { status: 500, data: { error: { message: 'Nope', reason: 'no_space' } } } }, 'There is not enough space.'],
    [{ response: { status: 500, data: { error: { message: 'Printer said no', reason: '' } } } }, 'Printer said no'],
    [{}, 'The printer could not start the copy.']
  ])('a failed copy start says %s', async (error: unknown, shown: string) => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    api.usbCopy.mockRejectedValueOnce(error)
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await tid(wrapper, 'usb-copy-to-printer').trigger('click')
    await tid(wrapper, 'usb-conflict-confirm').trigger('click')
    await flush(wrapper)
    expect(tid(wrapper, 'usb-notice').text()).toBe(shown)
    expect(tid(wrapper, 'usb-notice').classes()).toContain('usb__notice--bad')
  })
})

describe('UsbBrowser: copying from the printer', () => {
  it('the copy-from button opens the picker for this stick', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await tid(wrapper, 'usb-copy-from-printer').trigger('click')
    await wrapper.vm.$nextTick()
    expect((wrapper.vm as any).picker).toBe(true)
    expect(tid(wrapper, 'stub-picker').attributes('data-stick')).toBe('SANDISK')
  })

  it('choosing files in the picker asks the conflict question for the stick and sends their printer paths unchanged', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await tid(wrapper, 'usb-copy-from-printer').trigger('click')
    await tid(wrapper, 'stub-picker-one').trigger('click')
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'usb-conflict').text()).toContain('Copy 2 selected to SANDISK')
    await tid(wrapper, 'usb-conflict-confirm').trigger('click')
    await flush(wrapper)
    expect(api.usbCopy).toHaveBeenCalledWith({
      direction: 'to_usb',
      stick: 'SANDISK',
      items: ['a.gcode', 'parts'],
      onConflict: 'rename'
    })
  })

  it('choosing everything in the picker asks about everything on the printer and sends [\'/\']', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await tid(wrapper, 'usb-copy-from-printer').trigger('click')
    await tid(wrapper, 'stub-picker-all').trigger('click')
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'usb-conflict').text()).toContain('Copy everything on the printer to SANDISK')
    await tid(wrapper, 'usb-conflict-confirm').trigger('click')
    await flush(wrapper)
    expect(api.usbCopy.mock.calls[0][0]).toMatchObject({ direction: 'to_usb', items: ['/'] })
  })
})

describe('UsbBrowser: the job panel wiring', () => {
  it('shows the current job, hides it once dismissed, and shows a new job again', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser({ job: makeJob() })
    await flush(wrapper)
    expect(tid(wrapper, 'stub-job').exists()).toBe(true)
    expect(tid(wrapper, 'stub-job').attributes('data-state')).toBe('running')

    await tid(wrapper, 'stub-job-dismiss').trigger('click')
    await wrapper.vm.$nextTick()
    expect(usb.dismissed).toBe('j1')
    expect(tid(wrapper, 'stub-job').exists()).toBe(false)

    usb.job = makeJob({ id: 'j2', state: 'done' })
    usb.dismissed = ''
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'stub-job').exists()).toBe(true)
  })

  it('cancelling calls the printer with the job id, reports cancelling meanwhile, then re-reads the job', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    let resolveCancel: () => void = () => {}
    api.usbCancel.mockImplementationOnce(() => new Promise<void>(resolve => { resolveCancel = resolve }))
    const wrapper = mountBrowser({ job: makeJob() })
    await flush(wrapper)
    await tid(wrapper, 'stub-job-cancel').trigger('click')
    await wrapper.vm.$nextTick()
    expect(api.usbCancel).toHaveBeenCalledWith('j1')
    expect(tid(wrapper, 'stub-job').attributes('data-cancelling')).toBe('true')

    resolveCancel()
    await flush(wrapper)
    expect(tid(wrapper, 'stub-job').attributes('data-cancelling')).toBe('false')
    expect(api.usbJob).toHaveBeenCalled()
  })

  it('a failed cancel says why, and cancelling with no job calls nothing', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    api.usbCancel.mockRejectedValueOnce(new Error('no answer'))
    const wrapper = mountBrowser({ job: makeJob() })
    await flush(wrapper)
    await tid(wrapper, 'stub-job-cancel').trigger('click')
    await flush(wrapper)
    expect(tid(wrapper, 'usb-notice').text()).toBe('no answer')
    expect((wrapper.vm as any).cancelling).toBe(false)

    usb.job = null
    await (wrapper.vm as any).cancelJob()
    expect(api.usbCancel).toHaveBeenCalledTimes(1)
  })
})

describe('UsbBrowser: downloading', () => {
  it('downloads the selected files only (folders excluded), saving each by name, with an abort signal', async () => {
    const blob = new Blob(['G28'])
    api.usbDownload.mockResolvedValue(blob)
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode'), dirEntry('parts'), fileEntry('b.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await selectRow(wrapper, 1)
    await selectRow(wrapper, 2)
    expect(tid(wrapper, 'usb-download').text()).toContain('Download (2)')
    await tid(wrapper, 'usb-download').trigger('click')
    await flush(wrapper)
    expect(api.usbDownload.mock.calls.map((c: any) => [c[0], c[1]])).toEqual([['SANDISK', 'a.gcode'], ['SANDISK', 'b.gcode']])
    expect(api.usbDownload.mock.calls[0][2].signal).toBeInstanceOf(AbortSignal)
    expect(api.saveBlob.mock.calls).toEqual([[blob, 'a.gcode'], [blob, 'b.gcode']])
    expect((wrapper.vm as any).downloading).toBeNull()
  })

  it('shows progress with percent while downloading, and Cancel aborts it without a failure notice', async () => {
    let rejectDownload: (error: unknown) => void = () => {}
    let captured: any = null
    api.usbDownload.mockImplementationOnce((_stick: string, _rel: string, opts: any) => {
      captured = opts
      opts.onProgress(50, 100)
      return new Promise((_resolve, reject) => { rejectDownload = reject })
    })
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode', { size: 100 })]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await tid(wrapper, 'usb-download').trigger('click')
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'usb-download-progress').text()).toContain('Downloading a.gcode… 50%')
    expect(disabled(wrapper, 'usb-download')).toBe(true)

    await tid(wrapper, 'usb-download-cancel').trigger('click')
    expect(captured.signal.aborted).toBe(true)
    rejectDownload(new Error('canceled'))
    await flush(wrapper)
    expect(tid(wrapper, 'usb-download-progress').exists()).toBe(false)
    expect(tid(wrapper, 'usb-notice').exists()).toBe(false)
    expect(api.saveBlob).not.toHaveBeenCalled()
  })

  it('leaving the page aborts an in-flight download', async () => {
    let captured: any = null
    api.usbDownload.mockImplementationOnce((_stick: string, _rel: string, opts: any) => {
      captured = opts
      return new Promise(() => {})
    })
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await tid(wrapper, 'usb-download').trigger('click')
    await wrapper.vm.$nextTick()
    wrapper.destroy()
    expect(captured.signal.aborted).toBe(true)
  })

  it('a file over 100 MB asks first; saying no downloads nothing', async () => {
    const big = fileEntry('huge.gcode', { size: 101 * 1024 * 1024 })
    api.usbList.mockResolvedValue(page([big]))
    const wrapper = mountBrowser({ confirm: false })
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await tid(wrapper, 'usb-download').trigger('click')
    await flush(wrapper)
    expect(confirmFn).toHaveBeenCalledTimes(1)
    expect(confirmFn.mock.calls[0][0]).toContain('huge.gcode is 106 MB')
    expect(confirmFn.mock.calls[0][1]).toEqual({ title: 'Large download', buttonTrueText: 'Download' })
    expect(api.usbDownload).not.toHaveBeenCalled()
  })

  it('several large files are counted in the question, with the largest named by size', async () => {
    api.usbList.mockResolvedValue(page([
      fileEntry('a.gcode', { size: 101 * 1024 * 1024 }),
      fileEntry('b.gcode', { size: 150 * 1024 * 1024 })
    ]))
    const wrapper = mountBrowser({ confirm: false })
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await selectRow(wrapper, 1)
    await tid(wrapper, 'usb-download').trigger('click')
    await flush(wrapper)
    expect(confirmFn.mock.calls[0][0]).toContain('2 of these files are large (up to 157 MB)')
    expect(api.usbDownload).not.toHaveBeenCalled()
  })

  it('a file of exactly 100 MB does not ask, and saying yes to a large one downloads it', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('exact.gcode', { size: 100 * 1024 * 1024 })]))
    const wrapper = mountBrowser({ confirm: false })
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await tid(wrapper, 'usb-download').trigger('click')
    await flush(wrapper)
    expect(confirmFn).not.toHaveBeenCalled()
    expect(api.usbDownload).toHaveBeenCalledTimes(1)
    wrapper.destroy()

    api.usbList.mockResolvedValue(page([fileEntry('huge.gcode', { size: 101 * 1024 * 1024 })]))
    const yes = mountBrowser({ confirm: true })
    await flush(yes)
    await selectRow(yes, 0)
    await tid(yes, 'usb-download').trigger('click')
    await flush(yes)
    expect(confirmFn).toHaveBeenCalledTimes(1)
    expect(api.usbDownload).toHaveBeenCalledTimes(2)
  })

  it.each([
    [{ response: { status: 404, data: 'Not Found' } }, 'The USB stick was taken out.'],
    [new Error('kaput'), 'The download failed. kaput']
  ])('a failed download says %s', async (error: unknown, shown: string) => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    api.usbDownload.mockRejectedValueOnce(error)
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await tid(wrapper, 'usb-download').trigger('click')
    await flush(wrapper)
    expect(tid(wrapper, 'usb-notice').text()).toBe(shown)
    expect(tid(wrapper, 'usb-notice').classes()).toContain('usb__notice--bad')
    expect((wrapper.vm as any).downloading).toBeNull()
  })

  it('downloading with no stick calls nothing', async () => {
    const wrapper = mountBrowser({ sticks: [] })
    await flush(wrapper)
    await (wrapper.vm as any).download()
    expect(api.usbDownload).not.toHaveBeenCalled()
  })
})

describe('UsbBrowser: printing', () => {
  it('Print asks first; cancelling the question prints nothing', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await tid(wrapper, 'usb-print').trigger('click')
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'usb-print-confirm').text()).toContain('Print a.gcode?')
    expect(tid(wrapper, 'usb-print-confirm').text()).toContain('copies it from the stick to itself first')
    await dialogButton(wrapper, 'usb-print-confirm', 'Cancel').trigger('click')
    await wrapper.vm.$nextTick()
    expect(api.usbPrint).not.toHaveBeenCalled()
  })

  it('confirming prints the file, says so plainly, and notifies', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode', { rel: 'parts/a.gcode', path: 'usb/SANDISK/parts/a.gcode' })]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await tid(wrapper, 'usb-print').trigger('click')
    await tid(wrapper, 'usb-print-confirm-go').trigger('click')
    await flush(wrapper)
    expect(api.usbPrint).toHaveBeenCalledWith('SANDISK', 'parts/a.gcode')
    expect(tid(wrapper, 'usb-notice').text()).toBe('Started printing a.gcode.')
    expect(tid(wrapper, 'usb-notice').classes()).not.toContain('usb__notice--bad')
    expect(storeDispatch).toHaveBeenCalledWith('notifications/pushNotification', {
      title: 'Printing from USB', description: 'a.gcode', type: 'success', snackbar: true
    })
  })

  it.each([
    [{ response: { status: 409, data: { error: { message: 'busy' } } } }, 'The printer is busy, so nothing was printed.'],
    [{ response: { status: 404, data: 'Not Found' } }, 'The USB stick was taken out.'],
    [{ response: { status: 500, data: { error: { message: 'Printer said no' } } } }, 'Printer said no'],
    [{}, 'The printer could not start the print.']
  ])('a refused print says %s and notifies nothing', async (error: unknown, shown: string) => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    api.usbPrint.mockRejectedValueOnce(error)
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    await tid(wrapper, 'usb-print').trigger('click')
    await tid(wrapper, 'usb-print-confirm-go').trigger('click')
    await flush(wrapper)
    expect(tid(wrapper, 'usb-notice').text()).toBe(shown)
    expect(storeDispatch).not.toHaveBeenCalled()
  })

  it('printing with nothing asked prints nothing', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await (wrapper.vm as any).print()
    expect(api.usbPrint).not.toHaveBeenCalled()
  })
})

describe('UsbBrowser: ejecting', () => {
  it('ejects the stick, re-reads the status and says it is safe to remove', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await tid(wrapper, 'usb-eject').trigger('click')
    await flush(wrapper)
    expect(api.usbEject).toHaveBeenCalledWith('SANDISK')
    expect(api.usbStatus).toHaveBeenCalled()
    expect(tid(wrapper, 'usb-notice').text()).toBe('SANDISK is ejected. Safe to remove.')
  })

  it('while ejecting, the button says so and is off', async () => {
    let resolveEject: () => void = () => {}
    api.usbEject.mockImplementationOnce(() => new Promise<void>(resolve => { resolveEject = resolve }))
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await tid(wrapper, 'usb-eject').trigger('click')
    await wrapper.vm.$nextTick()
    expect(tid(wrapper, 'usb-eject').text()).toContain('Ejecting…')
    expect(disabled(wrapper, 'usb-eject')).toBe(true)
    resolveEject()
    await flush(wrapper)
    expect(tid(wrapper, 'usb-eject').text()).toBe('Eject')
  })

  it.each([
    [{ response: { status: 409, data: { error: { message: 'busy' } } } }, 'A copy is still running. Cancel it or wait for it to finish, then eject.'],
    [{ response: { status: 500, data: { error: { message: 'busy', reason: 'job_running' } } } }, 'A copy is still running. Cancel it or wait for it to finish, then eject.'],
    [{ response: { status: 500, data: { error: { message: 'Stuck' } } } }, 'Stuck'],
    [{}, 'The printer could not eject the stick.']
  ])('a refused eject says %s', async (error: unknown, shown: string) => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    api.usbEject.mockRejectedValueOnce(error)
    const wrapper = mountBrowser()
    await flush(wrapper)
    await tid(wrapper, 'usb-eject').trigger('click')
    await flush(wrapper)
    expect(tid(wrapper, 'usb-notice').text()).toBe(shown)
    expect(tid(wrapper, 'usb-notice').classes()).toContain('usb__notice--bad')
    expect((wrapper.vm as any).ejecting).toBe(false)
  })

  it('ejecting while a copy runs, or with no stick, calls nothing', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const running = mountBrowser({ job: makeJob() })
    await flush(running)
    await (running.vm as any).eject()
    expect(api.usbEject).not.toHaveBeenCalled()
    running.destroy()

    const none = mountBrowser({ sticks: [] })
    await flush(none)
    await (none.vm as any).eject()
    expect(api.usbEject).not.toHaveBeenCalled()
  })
})

describe('UsbBrowser: reactive reloads and the phone layout', () => {
  it('when a running copy finishes, the list is re-read (a copy onto the stick changed it)', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser({ job: makeJob({ state: 'running' }) })
    await flush(wrapper)
    api.usbList.mockClear()
    usb.job = makeJob({ state: 'done' })
    await flush(wrapper)
    expect(api.usbList).toHaveBeenCalledWith('SANDISK', '', 0, 100)
  })

  it('a job that only moves between queued and running does not re-read the list', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser({ job: makeJob({ state: 'queued' }) })
    await flush(wrapper)
    api.usbList.mockClear()
    usb.job = makeJob({ state: 'running' })
    await flush(wrapper)
    expect(api.usbList).not.toHaveBeenCalled()
  })

  it('when the stick on show changes underneath, the list follows; when it vanishes, the view clears', async () => {
    api.usbList.mockImplementation(async (stick: string) =>
      stick === 'BETA' ? page([fileEntry('b.gcode')]) : page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser()
    await flush(wrapper)
    await selectRow(wrapper, 0)
    usb.status = { sticks: [makeStick({ name: 'BETA', path: 'usb/BETA' })], ejected: [], rejected: [], job: null }
    await flush(wrapper)
    expect((wrapper.vm as any).stickName).toBe('BETA')
    expect((wrapper.vm as any).selected).toEqual([])
    expect(wrapper.text()).toContain('b.gcode')

    usb.status = { sticks: [], ejected: [], rejected: [], job: null }
    await flush(wrapper)
    expect((wrapper.vm as any).entries).toEqual([])
    expect((wrapper.vm as any).total).toBe(0)
    expect(tid(wrapper, 'usb-none').exists()).toBe(true)
  })

  it('on a phone viewport it takes the phone class and hides the Modified column', async () => {
    api.usbList.mockResolvedValue(page([fileEntry('a.gcode')]))
    const wrapper = mountBrowser({ mobile: true })
    await flush(wrapper)
    expect(wrapper.classes()).toContain('usb--phone')
    expect(wrapper.find('.usb__when').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Modified')
  })
})
