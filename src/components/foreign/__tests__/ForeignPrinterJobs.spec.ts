import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLocalVue, mount } from '@vue/test-utils'
import VueRouter from 'vue-router'
import { foreignRegistry, foreignSlug } from '@/services/foreign-printers/registry'

const adapter = vi.hoisted(() => ({
  listFiles: vi.fn(async () => [{ path: 'sd/cube.gcode', name: 'cube.gcode' }]),
  printFile: vi.fn(async () => {}),
  upload: vi.fn(async () => {})
}))

vi.mock('@/services/foreign-printers/live', () => ({
  connectAll: async () => {},
  adapterFor: () => adapter
}))

const { default: ForeignPrinterJobs } = await import('../ForeignPrinterJobs.vue')

const record = {
  id: 'first',
  name: 'Bench Octo',
  kind: 'octoprint' as const,
  host: '192.168.1.20',
  via: 'direct' as const,
  formFactor: 'bed-slinger' as const,
  credentialsRef: null,
  addedAt: 0
}

afterEach(() => {
  foreignRegistry.records.splice(0)
  vi.clearAllMocks()
})

async function open (confirm: (...args: any[]) => Promise<boolean>) {
  foreignRegistry.records.push(record)
  const localVue = createLocalVue()
  localVue.use(VueRouter)
  const router = new VueRouter({ mode: 'abstract', routes: [{ path: '/:printer/jobs', component: ForeignPrinterJobs }] })
  await router.push(`/${foreignSlug(record)}/jobs`)
  const wrapper = mount(ForeignPrinterJobs, { localVue, router, mocks: { $confirm: confirm } })
  await new Promise(resolve => setTimeout(resolve, 0))
  return wrapper
}

describe('foreign print starts show the pre-print checklist first', () => {
  it('Print asks the checklist with an unknown material, and sends only after Start', async () => {
    let answer: (v: boolean) => void = () => {}
    const confirm = vi.fn(() => new Promise<boolean>(resolve => { answer = resolve }))
    const wrapper = await open(confirm)
    await wrapper.find('button').trigger('click')
    expect(confirm).toHaveBeenCalledWith('', expect.objectContaining({
      buttonTrueText: 'Start print',
      preprint: { printer: 'Bench Octo', file: 'cube.gcode', estimate: null, wants: null, loaded: { loaded: true, name: null, colour: null } }
    }))
    expect(adapter.printFile).not.toHaveBeenCalled()
    answer(true)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(adapter.printFile).toHaveBeenCalledWith('sd/cube.gcode')
    wrapper.destroy()
  })

  it('Cancel on a Print sends nothing', async () => {
    const wrapper = await open(vi.fn(async () => false))
    await wrapper.find('button').trigger('click')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(adapter.printFile).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('Upload and print asks first: Start uploads and prints, Cancel uploads nothing', async () => {
    const confirm = vi.fn(async () => false)
    const wrapper = await open(confirm)
    const input = wrapper.find('input[type="file"]')
    const file = new File(['G1'], 'part.gcode')
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    await input.trigger('change')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(confirm).toHaveBeenCalledWith('', expect.objectContaining({ preprint: expect.objectContaining({ file: 'part.gcode', wants: null }) }))
    expect(adapter.upload).not.toHaveBeenCalled()

    confirm.mockResolvedValueOnce(true as never)
    await input.trigger('change')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(adapter.upload).toHaveBeenCalledWith(file, 'part.gcode', true)
    wrapper.destroy()
  })
})
