import { afterEach, describe, expect, it, vi } from 'vitest'
import FileSystem from '../FileSystem.vue'
import { EventBus } from '@/eventBus'
import * as interrupt from '@/services/print-start/interrupt'
import { takeAsked } from '@/services/system/restart'
import { restStore, type RestIs } from './rest-store'

// The REAL way to the System page (lead.ts), not a stand-in: what was true at the press is what these tests are about.
const open = vi.hoisted(() => ({ slug: 'hazel-1234' as string | null }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => open.slug, printerHomePath: () => '/hazel-1234', printerPath: (s: string) => `/${s}` }))

const realOnStopPressed = interrupt.onStopPressed

afterEach(() => {
  open.slug = 'hazel-1234'
  takeAsked(() => true)
  vi.restoreAllMocks()
})

/** Counts the stop listeners taken and let go. */
function listeners () {
  const count = { taken: 0, letGo: 0 }
  vi.spyOn(interrupt, 'onStopPressed').mockImplementation(end => {
    count.taken++
    const off = realOnStopPressed(end)
    return () => { count.letGo++; off() }
  })
  return count
}

/** The Files tile with printer.cfg open, saving with `upload`, and a router that runs its guards as vue-router does. */
function files (upload: () => Promise<unknown>, is: Partial<RestIs> = {}) {
  const $store = restStore()
  Object.assign($store.is, is)
  const guards: ((to: { path: string }, from: unknown, next: (ok?: boolean) => void) => void)[] = []
  const currentRoute = { path: '/hazel-1234/files', params: {} }
  const push = vi.fn(async (path: string) => {
    let ok = true
    for (const guard of [...guards]) guard({ path }, currentRoute, value => { if (value === false) ok = false })
    if (ok) currentRoute.path = path
  })
  const $router = {
    push,
    currentRoute,
    beforeResolve: (guard: typeof guards[number]) => {
      guards.push(guard)
      return () => { const i = guards.indexOf(guard); if (i > -1) guards.splice(i, 1) }
    }
  }
  const ctx: any = {
    tile: false,
    visiblePath: '',
    currentRoot: 'config',
    fileEditorDialogState: { open: true, filename: 'printer.cfg', loading: false },
    uploadFile: vi.fn(upload),
    $router,
    $store,
    firmwareRestartKlippy: vi.fn(),
    serviceRestartMoonraker: vi.fn(),
    serviceRestartByName: vi.fn()
  }
  const save = () => (FileSystem as any).options.methods.handleSaveFileChanges.call(ctx, '[printer]\n', 'klipper')
  return { ctx, push, guards, save }
}

describe('the config editor\'s Save and restart: what was true at the press holds through the save (KAN-15328, M1)', () => {
  it('at rest, nothing meanwhile: saved, the editor closes, the restart goes out once with no System page; the listener is let go', async () => {
    const count = listeners()
    const { ctx, push, save } = files(async () => ({}))
    await save()
    expect(ctx.firmwareRestartKlippy).toHaveBeenCalledTimes(1)
    expect(push).not.toHaveBeenCalled()
    expect(takeAsked(() => true)).toBe(null)
    expect(ctx.fileEditorDialogState.open).toBe(false)
    expect(count).toEqual({ taken: 1, letGo: 1 })
  })

  it('Klipper ready at the press and shut down during the upload: the System page asks, nothing is sent', async () => {
    const at: { is?: RestIs } = {}
    const { ctx, push, save } = files(async () => { Object.assign(at.is!, { ready: false, klippy: 'shutdown' }) })
    at.is = ctx.$store.is
    await save()
    expect(ctx.firmwareRestartKlippy).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledWith('/hazel-1234/system')
  })

  it('Klipper shut down already at the press and still: the restart goes out once, with no System page', async () => {
    const { ctx, push, save } = files(async () => ({}), { ready: false, klippy: 'shutdown' })
    await save()
    expect(ctx.firmwareRestartKlippy).toHaveBeenCalledTimes(1)
    expect(push).not.toHaveBeenCalled()
  })

  it('a print that started during the upload: the System page asks about the boards; nothing is sent; the listener is let go', async () => {
    const count = listeners()
    const at: { is?: RestIs } = {}
    const { ctx, push, guards, save } = files(async () => { Object.assign(at.is!, { state: 'printing', job: 'printing' }) })
    at.is = ctx.$store.is
    await save()
    expect(ctx.firmwareRestartKlippy).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledWith('/hazel-1234/system')
    expect(ctx.fileEditorDialogState.open).toBe(false)
    expect(guards).toHaveLength(0)
    expect(count).toEqual({ taken: 1, letGo: 1 })
  })

  it('a stop pressed during the save: the file is saved, nothing is asked for, the editor stays open and the page stays; both are said', async () => {
    const count = listeners()
    const said = vi.spyOn(EventBus, '$emit').mockImplementation(() => {})
    const { ctx, push, save } = files(async () => { interrupt.noteStopPressed(); await Promise.resolve(); await Promise.resolve() })
    await save()
    expect(ctx.uploadFile).toHaveBeenCalledTimes(1)
    expect(push).not.toHaveBeenCalled()
    expect(takeAsked(() => true)).toBe(null)
    expect(ctx.fileEditorDialogState.open).toBe(true)
    expect(ctx.firmwareRestartKlippy).not.toHaveBeenCalled()
    expect(said).toHaveBeenCalledWith("Saved. Klipper wasn't restarted: Nothing was sent. The emergency stop was pressed.", { type: 'warning', timeout: 15000 })
    expect(count).toEqual({ taken: 1, letGo: 1 })
  })

  it('another printer opened during the save: its System page is not asked; the editor stays open; both are said', async () => {
    const said = vi.spyOn(EventBus, '$emit').mockImplementation(() => {})
    const { ctx, push, save } = files(async () => { open.slug = 'oak-5678' })
    await save()
    expect(push).not.toHaveBeenCalled()
    expect(ctx.firmwareRestartKlippy).not.toHaveBeenCalled()
    expect(takeAsked(() => true)).toBe(null)
    expect(ctx.fileEditorDialogState.open).toBe(true)
    expect(said).toHaveBeenCalledWith("Saved. Klipper wasn't restarted: Not sent. The selected printer or account changed. Try again.", { type: 'warning', timeout: 15000 })
  })

  it('the save fails: the failure is thrown as before, nothing is asked for, and the stop listener is let go', async () => {
    const count = listeners()
    const failure = new Error('Network Error')
    const { ctx, push, save } = files(async () => { throw failure })
    await expect(save()).rejects.toBe(failure)
    expect(push).not.toHaveBeenCalled()
    expect(ctx.firmwareRestartKlippy).not.toHaveBeenCalled()
    expect(ctx.fileEditorDialogState.open).toBe(true)
    expect(count).toEqual({ taken: 1, letGo: 1 })
  })
})
