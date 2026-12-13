import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UsbPrinterPicker from '../UsbPrinterPicker.vue'

const socket = vi.hoisted(() => ({ serverFilesGetDirectory: vi.fn() }))
vi.mock('@/api/socketActions', () => ({ SocketActions: socket }))

const dirEntry = (name: string) => ({ type: 'directory', name, dirname: name, modified: 1, size: 0 })
const fileEntry = (name: string, size = 100) => ({ type: 'file', name, filename: name, modified: 1, size })

type Directories = Record<string, unknown[] | undefined>

function mountPicker ({ value = true, stickName = 'SANDISK', directories = {}, mobile = false }: {
  value?: boolean,
  stickName?: string,
  directories?: Directories,
  mobile?: boolean
} = {}) {
  return mount(UsbPrinterPicker, {
    propsData: { value, stickName },
    mocks: {
      $vuetify: { breakpoint: { mobile } },
      $store: {
        getters: {
          'files/getDirectory': (dir: string) => directories[dir]
        }
      }
    },
    stubs: {
      'v-dialog': { props: ['value'], template: '<div v-if="value" class="dialog"><slot /></div>' },
      'frame-icon': true
    }
  })
}

const tid = (wrapper: ReturnType<typeof mountPicker>, id: string) => wrapper.find(`[data-tid="${id}"]`)
const rows = (wrapper: ReturnType<typeof mountPicker>) => wrapper.findAll('.upick__row')

describe('UsbPrinterPicker', () => {
  beforeEach(() => { socket.serverFilesGetDirectory.mockClear() })
  afterEach(() => { vi.restoreAllMocks() })

  it('while closed, fetches nothing and shows nothing', () => {
    const wrapper = mountPicker({ value: false, directories: { gcodes: [fileEntry('a.gcode')] } })
    expect(socket.serverFilesGetDirectory).not.toHaveBeenCalled()
    expect(tid(wrapper, 'usb-picker').exists()).toBe(false)
    wrapper.destroy()
  })

  it('opening fetches the printer root (gcodes/), names the stick, and resets any earlier choice', async () => {
    const directories: Directories = { gcodes: [fileEntry('a.gcode')] }
    const wrapper = mountPicker({ directories })
    expect(socket.serverFilesGetDirectory).toHaveBeenCalledWith('gcodes', 'gcodes')
    expect(wrapper.text()).toContain('Copy from the printer to SANDISK')
    ;(wrapper.vm as any).picked = ['a.gcode']
    ;(wrapper.vm as any).everything = true

    socket.serverFilesGetDirectory.mockClear()
    await (wrapper as any).setProps({ value: false })
    await (wrapper as any).setProps({ value: true })
    expect((wrapper.vm as any).picked).toEqual([])
    expect((wrapper.vm as any).everything).toBe(false)
    expect(socket.serverFilesGetDirectory).toHaveBeenCalledWith('gcodes', 'gcodes')
    expect(tid(wrapper, 'usb-picker-next').text()).toBe('Copy 0 selected')
    wrapper.destroy()
  })

  it('lists folders first, then G-code files only: the .. row and models/text are left out', () => {
    const wrapper = mountPicker({
      directories: {
        gcodes: [
          dirEntry('..'),
          fileEntry('model.stl'),
          fileEntry('b.gcode', 2000),
          dirEntry('parts'),
          fileEntry('notes.txt'),
          fileEntry('a.gcode', 100),
          fileEntry('part.bgcode', 300)
        ]
      }
    })
    expect(rows(wrapper).wrappers.map((r: any) => r.find('.upick__name').text())).toEqual(['parts', 'b.gcode', 'a.gcode', 'part.bgcode'])
    expect(wrapper.text()).not.toContain('model.stl')
    expect(wrapper.text()).not.toContain('notes.txt')
    expect(rows(wrapper).at(1).text()).toContain('2 KB')
    wrapper.destroy()
  })

  it('says Loading… until the printer folder has arrived, then the empty-root words when it has none', () => {
    const loading = mountPicker({ directories: {} })
    expect(loading.text()).toContain('Loading…')
    expect(tid(loading, 'usb-picker-empty').exists()).toBe(false)
    loading.destroy()

    const empty = mountPicker({ directories: { gcodes: [] } })
    expect(tid(empty, 'usb-picker-empty').text()).toBe('There is no G-code on the printer yet.')
    empty.destroy()
  })

  it('ticking rows enables Copy with their count, and choosing emits them then closes', async () => {
    const wrapper = mountPicker({ directories: { gcodes: [fileEntry('a.gcode'), fileEntry('b.gcode')] } })
    const next = tid(wrapper, 'usb-picker-next')
    expect(next.text()).toBe('Copy 0 selected')
    expect((next.element as HTMLButtonElement).disabled).toBe(true)

    await rows(wrapper).at(0).find('input[type="checkbox"]').setChecked(true)
    await rows(wrapper).at(1).find('input[type="checkbox"]').setChecked(true)
    expect(tid(wrapper, 'usb-picker-next').text()).toBe('Copy 2 selected')
    expect((tid(wrapper, 'usb-picker-next').element as HTMLButtonElement).disabled).toBe(false)

    await tid(wrapper, 'usb-picker-next').trigger('click')
    expect(wrapper.emitted('choose')).toEqual([[['a.gcode', 'b.gcode']]])
    expect(wrapper.emitted('input')).toEqual([[false]])
    wrapper.destroy()
  })

  it('unticking a row removes it from the choice again', async () => {
    const wrapper = mountPicker({ directories: { gcodes: [fileEntry('a.gcode')] } })
    await rows(wrapper).at(0).find('input[type="checkbox"]').setChecked(true)
    expect((wrapper.vm as any).picked).toEqual(['a.gcode'])
    await rows(wrapper).at(0).find('input[type="checkbox"]').setChecked(false)
    expect((wrapper.vm as any).picked).toEqual([])
    expect((tid(wrapper, 'usb-picker-next').element as HTMLButtonElement).disabled).toBe(true)
    wrapper.destroy()
  })

  it('"Everything on the printer" overrides the ticks: rows and folder-openers disabled, Copy everything emits [\'/\']', async () => {
    const wrapper = mountPicker({ directories: { gcodes: [dirEntry('parts'), fileEntry('a.gcode')] } })
    await rows(wrapper).at(1).find('input[type="checkbox"]').setChecked(true)
    await tid(wrapper, 'usb-picker-all').setChecked(true)

    const next = tid(wrapper, 'usb-picker-next')
    expect(next.text()).toBe('Copy everything')
    expect((next.element as HTMLButtonElement).disabled).toBe(false)
    const rowInputs = rows(wrapper).wrappers.map((r: any) => r.find('input[type="checkbox"]'))
    for (const input of rowInputs) {
      expect((input.element as HTMLInputElement).disabled).toBe(true)
      expect((input.element as HTMLInputElement).checked).toBe(true)
    }
    expect((wrapper.find('.upick__open').element as HTMLButtonElement).disabled).toBe(true)
    expect(wrapper.find('.upick__list').classes()).toContain('upick__list--off')

    await next.trigger('click')
    expect(wrapper.emitted('choose')).toEqual([[['/']]])
    expect(wrapper.emitted('input')).toEqual([[false]])
    wrapper.destroy()
  })

  it('opening a folder fetches it under gcodes/, prefixes its rows, and the crumbs lead back', async () => {
    const directories: Directories = {
      gcodes: [dirEntry('parts'), fileEntry('root.gcode')],
      'gcodes/parts': [fileEntry('nested.gcode'), dirEntry('small')]
    }
    const wrapper = mountPicker({ directories })
    await wrapper.find('.upick__open').trigger('click')
    expect(socket.serverFilesGetDirectory).toHaveBeenLastCalledWith('gcodes', 'gcodes/parts')
    expect((wrapper.vm as any).path).toBe('parts')
    expect(rows(wrapper).wrappers.map((r: any) => r.find('.upick__name').text())).toEqual(['small', 'nested.gcode'])

    const crumbs = wrapper.findAll('[data-tid="usb-picker-crumb"]')
    expect(crumbs.wrappers.map((c: any) => c.text())).toEqual(['gcodes', 'parts'])
    expect((crumbs.at(1).element as HTMLButtonElement).disabled).toBe(true)

    await rows(wrapper).at(1).find('input[type="checkbox"]').setChecked(true)
    await tid(wrapper, 'usb-picker-next').trigger('click')
    expect(wrapper.emitted('choose')).toEqual([[['parts/nested.gcode']]])
    wrapper.destroy()
  })

  it('crumbs for a nested folder and the root crumb both navigate, fetching each folder', async () => {
    const wrapper = mountPicker({ directories: { gcodes: [] } })
    ;(wrapper.vm as any).open('parts/small')
    await (wrapper.vm as any).$nextTick()
    expect(socket.serverFilesGetDirectory).toHaveBeenLastCalledWith('gcodes', 'gcodes/parts/small')
    const crumbs = wrapper.findAll('[data-tid="usb-picker-crumb"]')
    expect(crumbs.wrappers.map((c: any) => c.text())).toEqual(['gcodes', 'parts', 'small'])
    expect((crumbs.at(2).element as HTMLButtonElement).disabled).toBe(true)
    expect((crumbs.at(1).element as HTMLButtonElement).disabled).toBe(false)

    await crumbs.at(1).trigger('click')
    expect((wrapper.vm as any).path).toBe('parts')
    expect(socket.serverFilesGetDirectory).toHaveBeenLastCalledWith('gcodes', 'gcodes/parts')

    const again = wrapper.findAll('[data-tid="usb-picker-crumb"]')
    await again.at(0).trigger('click')
    expect((wrapper.vm as any).path).toBe('')
    expect(socket.serverFilesGetDirectory).toHaveBeenLastCalledWith('gcodes', 'gcodes')
    wrapper.destroy()
  })

  it('an empty subfolder says so in its own words', async () => {
    const wrapper = mountPicker({
      directories: {
        gcodes: [dirEntry('parts')],
        'gcodes/parts': []
      }
    })
    await wrapper.find('.upick__open').trigger('click')
    expect(tid(wrapper, 'usb-picker-empty').text()).toBe('This folder is empty.')
    wrapper.destroy()
  })

  it('Cancel and the ✕ close without choosing', async () => {
    const wrapper = mountPicker({ directories: { gcodes: [fileEntry('a.gcode')] } })
    await rows(wrapper).at(0).find('input[type="checkbox"]').setChecked(true)
    const buttons = wrapper.findAll('button')
    const cancel = buttons.wrappers.find((b: any) => b.text() === 'Cancel')!
    await cancel.trigger('click')
    expect(wrapper.emitted('choose')).toBeUndefined()
    expect(wrapper.emitted('input')).toEqual([[false]])

    await wrapper.find('.upick__x').trigger('click')
    expect(wrapper.emitted('input')).toEqual([[false], [false]])
    expect(wrapper.emitted('choose')).toBeUndefined()
    wrapper.destroy()
  })

  it('names the default stick when none is passed', () => {
    const wrapper = mount(UsbPrinterPicker, {
      propsData: { value: true },
      mocks: {
        $vuetify: { breakpoint: { mobile: false } },
        $store: { getters: { 'files/getDirectory': () => [] } }
      },
      stubs: {
        'v-dialog': { props: ['value'], template: '<div v-if="value"><slot /></div>' },
        'frame-icon': true
      }
    })
    expect(wrapper.text()).toContain('Copy from the printer to the USB stick')
    wrapper.destroy()
  })
})
