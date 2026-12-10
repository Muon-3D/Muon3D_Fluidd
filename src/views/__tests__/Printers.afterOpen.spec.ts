import { describe, expect, it, vi } from 'vitest'
import Printers from '@/views/Printers.vue'

vi.mock('@/services/printer-pages', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/printer-pages')>()),
  printerHomePath: () => '/boxwood-367a'
}))

type Methods = {
  afterOpen: (this: unknown) => void
  openCardEntry: (this: unknown, entry: { key: string }, page?: 'jobs' | 'access') => Promise<unknown>
  pushCardPage: (this: unknown, page: 'jobs' | 'access') => void
}
const methods = (Printers as unknown as { options: { methods: Methods } }).options.methods

function view (openEntry: () => Promise<unknown>, extra: Record<string, unknown> = {}) {
  const push = vi.fn(() => Promise.resolve())
  const ctx: Record<string, unknown> = {
    cardJobsKey: null,
    cardJobsAsk: 0,
    cardJobsOpened: 0,
    openingKey: null,
    openEntry,
    $router: { push },
    $store: { getters: { 'server/componentSupport': () => true } },
    ...extra
  }
  ctx.pushCardPage = (page: 'jobs' | 'access') => methods.pushCardPage.call(ctx, page)
  return { push, ctx }
}

describe('Printers afterOpen and openCardEntry', () => {
  it('afterOpen goes to the printer home after a plain open', () => {
    const { ctx, push } = view(async () => true)
    methods.afterOpen.call(ctx)
    expect(push).toHaveBeenCalledWith('/boxwood-367a')
  })

  it('afterOpen leaves a Start print open to openCardEntry', () => {
    const { ctx, push } = view(async () => true, { cardJobsKey: 'ble:abc' })
    methods.afterOpen.call(ctx)
    expect(push).not.toHaveBeenCalled()
  })

  it('Start print goes to Jobs once the printer is open, whatever key the run used (Bluetooth)', async () => {
    const { ctx, push } = view(async () => true)
    await methods.openCardEntry.call(ctx, { key: 'local:boxwood' }, 'jobs')
    expect(push).toHaveBeenCalledWith('/boxwood-367a/jobs')
    expect(ctx.cardJobsKey).toBeNull()
  })

  it('does not go to Jobs when the open failed or a later card open was asked for', async () => {
    const failed = view(async () => false)
    await methods.openCardEntry.call(failed.ctx, { key: 'a' }, 'jobs')
    expect(failed.push).not.toHaveBeenCalled()
    const later = view(async () => { later.ctx.cardJobsAsk = (later.ctx.cardJobsAsk as number) + 1; return true })
    await methods.openCardEntry.call(later.ctx, { key: 'a' }, 'jobs')
    expect(later.push).not.toHaveBeenCalled()
  })

  it('tapping card A to Start a print and then card B never sends the person to the Jobs page of A', async () => {
    let finishA!: (v: boolean) => void
    const openEntry = vi.fn()
      .mockImplementationOnce(() => new Promise<boolean>(resolve => { finishA = resolve }))
      .mockImplementationOnce(async () => true)
    const { ctx, push } = view(openEntry)
    const a = methods.openCardEntry.call(ctx, { key: 'a' }, 'jobs')
    await methods.openCardEntry.call(ctx, { key: 'b' })
    finishA(true)
    await a
    expect(push).not.toHaveBeenCalled()
    expect(ctx.cardJobsKey).toBeNull()
  })

  it('Start print on a printer that is already open still goes to Jobs (the open answers through afterOpen and returns nothing)', async () => {
    const ctx: Record<string, unknown> = {}
    const { ctx: c, push } = view(async () => { methods.afterOpen.call(c) })
    Object.assign(ctx, c)
    await methods.openCardEntry.call(c, { key: 'local:boxwood' }, 'jobs')
    expect(push).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenCalledWith('/boxwood-367a/jobs')
  })

  it('the access panel follows only the latest card open', async () => {
    const ok = view(async () => true)
    await methods.openCardEntry.call(ok.ctx, { key: 'a' }, 'access')
    expect(ok.push).toHaveBeenCalledWith(expect.objectContaining({ hash: '#access' }))
    const overtaken = view(async () => { overtaken.ctx.cardJobsAsk = (overtaken.ctx.cardJobsAsk as number) + 1; return true })
    await methods.openCardEntry.call(overtaken.ctx, { key: 'a' }, 'access')
    expect(overtaken.push).not.toHaveBeenCalled()
  })
})
