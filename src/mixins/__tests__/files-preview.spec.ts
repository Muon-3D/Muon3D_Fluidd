import { afterEach, describe, expect, it, vi } from 'vitest'
import { MANAGED_API_URL, WT_API_URL } from '@/services/muon-cloud/origin'
import FilesMixin from '../files'
import { httpClientActions } from '@/api/httpClientActions'

const file = { filename: 'test.gcode', size: 1024, path: 'prints' }
const methods = (FilesMixin as any).options.methods
const subject = () => ({
  ...methods,
  $store: { state: { files: {}, gcodePreview: {} }, dispatch: vi.fn() }
})

describe('preview downloads', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('requests bytes and discards a replaced response even if it arrives last', async () => {
    const vm = subject()
    const get = vi.spyOn(httpClientActions, 'serverFilesGet').mockResolvedValue({ data: new ArrayBuffer(8) } as any)
    const first = vm.getGcode(file)
    const second = vm.getGcode(file)
    expect(get.mock.calls[0][1]?.signal?.aborted).toBe(true)
    expect(get.mock.calls[1][0]).toBe('gcodes/prints/test.gcode')
    expect(get.mock.calls[1][1]?.responseType).toBe('arraybuffer')
    expect(await first).toBeUndefined()
    expect((await second).data.byteLength).toBe(8)
  })

  it.each([MANAGED_API_URL, WT_API_URL])('receives a managed stream with progress and no second buffer', async apiUrl => {
    const vm = { ...subject(), apiUrl }
    const data = new Uint8Array([1, 2, 3])
    const get = vi.spyOn(httpClientActions, 'serverFilesGet').mockResolvedValue({ data: new Response(data).body } as any)
    const response = await vm.getGcode({ ...file, size: 3 })
    expect(get.mock.calls[0][1]).toMatchObject({ responseType: 'stream', onDownloadProgress: expect.any(Function) })
    expect(new Uint8Array(response.data)).toEqual(data)
    expect(vm.$store.dispatch).toHaveBeenCalledWith('files/updateFileDownload', expect.objectContaining({ loaded: 3, percent: 100 }))
  })

  it('ignores a late confirmation after leaving', async () => {
    const vm = { ...subject(), $confirm: vi.fn(async () => true), $t: () => '', $filters: { getReadableFileSizeString: () => '' } }
    const get = vi.spyOn(httpClientActions, 'serverFilesGet').mockResolvedValue({ data: new ArrayBuffer(8) } as any)
    const pending = vm.getGcode({ ...file, size: 150 * 1024 * 1024 })
    vm.cancelGcodeDownload()
    await pending
    expect(get).not.toHaveBeenCalled()
  })

  it('lets another picker supersede a pending download without a late abort cancelling the new one', async () => {
    const first = subject()
    const second = { ...subject(), $store: first.$store }
    const get = vi.spyOn(httpClientActions, 'serverFilesGet').mockResolvedValue({ data: new ArrayBuffer(8) } as any)
    const old = first.getGcode(file)
    const current = second.getGcode(file)
    expect(get.mock.calls[0][1]?.signal?.aborted).toBe(true)
    first.cancelGcodeDownload()
    expect(get.mock.calls[1][1]?.signal?.aborted).toBe(false)
    expect(await old).toBeUndefined()
    expect((await current).data.byteLength).toBe(8)
  })
})
