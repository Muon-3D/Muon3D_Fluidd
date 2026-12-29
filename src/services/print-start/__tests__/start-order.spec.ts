/**
 * What a press asks, in which order, and the one call it ends in, for a printer with no add-ons:
 * the command bar, and print again (Jobs, the file list, History, the ready dialog, the job tile).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpClientActions } from '@/api/httpClientActions'
import { SocketActions } from '@/api/socketActions'
import OverviewMixin from '@/mixins/overview'
import CommandBar from '@/components/layout/CommandBar.vue'
import { fresh } from './fresh'

const log = vi.hoisted(() => [] as string[])
vi.mock('@/services/jobs/preprint', async original => ({
  ...(await original() as object),
  preprintFor: vi.fn(async (_vm: unknown, file: string) => { log.push(`checklist for ${file}`); return { file } })
}))

const method = (component: unknown, name: string): ((...args: any[]) => any) =>
  (component as { options: { methods: Record<string, (...args: any[]) => any> } }).options.methods[name]
const store = () => ({ state: { config: { apiUrl: 'http://hazel.local', uiSettings: {} }, printer: { printer: {} } }, getters: {}, commit: vi.fn(), dispatch: vi.fn() })

function printer () {
  vi.spyOn(httpClientActions, 'get').mockImplementation((async (url: string) => {
    if (url.startsWith('/printer/')) log.push('read the printer')
    return fresh()
  }) as never)
  return vi.spyOn(SocketActions, 'printerPrintStart').mockImplementation((async (file: string) => { log.push(`start ${file}`) }) as never)
}

/** The person's answer on the print sheet. */
const sheet = (yes: boolean, during: () => void = () => {}) => vi.fn(async (_text: string, options: { preprint: { file: string } }) => {
  log.push(`ask ${options.preprint.file}`)
  during()
  return yes
})

afterEach(() => { vi.restoreAllMocks(); log.length = 0 })

describe('the command bar', () => {
  function bar (yes: boolean, during?: (ctx: any) => void, allowed = () => true) {
    const ctx: any = {
      open: true,
      $store: store(),
      printerPrinting: false,
      printerPaused: false,
      printerBusy: false,
      paletteTarget: () => 't',
      runPaletteCommand: vi.fn(() => { log.push('is it still allowed'); return allowed() }),
      go: vi.fn()
    }
    ctx.$confirm = sheet(yes, () => during?.(ctx))
    return ctx
  }
  const press = (ctx: unknown) => method(CommandBar, 'printJob').call(ctx, 'parts/a.gcode', 't')

  it('asks, checks, reads the printer, checks again, then starts that file', async () => {
    const start = printer()
    const ctx = bar(true)
    await press(ctx)
    expect(log).toEqual(['checklist for parts/a.gcode', 'ask parts/a.gcode', 'is it still allowed', 'read the printer', 'is it still allowed', 'start parts/a.gcode'])
    expect(start.mock.calls).toEqual([['parts/a.gcode']])
    expect(ctx.open).toBe(false)
    expect(ctx.go).toHaveBeenCalledTimes(1)
  })

  it('a no on the sheet sends nothing and reads nothing', async () => {
    const start = printer()
    await press(bar(false))
    expect(log).toEqual(['checklist for parts/a.gcode', 'ask parts/a.gcode'])
    expect(start).not.toHaveBeenCalled()
  })

  it('a print that began while the sheet was up sends nothing', async () => {
    const start = printer()
    await press(bar(true, ctx => { ctx.printerPrinting = true }))
    expect(start).not.toHaveBeenCalled()
  })

  it('a refusal by the palette\'s own gate sends nothing', async () => {
    const start = printer()
    await press(bar(true, undefined, () => false))
    expect(log).toEqual(['checklist for parts/a.gcode', 'ask parts/a.gcode', 'is it still allowed'])
    expect(start).not.toHaveBeenCalled()
  })
})

describe('print again', () => {
  function panel (yes: boolean, during?: (ctx: any) => void) {
    const ctx: any = {
      ready: true,
      busy: false,
      panelTarget: 'a',
      $store: store(),
      $route: { path: '/x' },
      $router: { push: vi.fn(async () => {}) },
      filmChoice: undefined
    }
    Object.defineProperty(ctx, 'controlReady', { get: () => { log.push('may it be controlled'); return ctx.ready } })
    ctx.$confirm = sheet(yes, () => during?.(ctx))
    return ctx
  }
  const press = (ctx: unknown) => method(OverviewMixin, 'printAgain').call(ctx, 'parts/a.gcode')

  it('checks before and after the checklist and the sheet, reads the printer, then starts that file', async () => {
    const start = printer()
    await press(panel(true))
    expect(log).toEqual([
      'may it be controlled',
      'checklist for parts/a.gcode',
      'may it be controlled',
      'ask parts/a.gcode',
      'may it be controlled',
      'read the printer',
      'may it be controlled',
      'start parts/a.gcode'
    ])
    expect(start.mock.calls).toEqual([['parts/a.gcode']])
  })

  it('a no on the sheet sends nothing and reads nothing', async () => {
    const start = printer()
    await press(panel(false))
    expect(log).not.toContain('read the printer')
    expect(start).not.toHaveBeenCalled()
  })

  it.each([
    ['control is lost', (ctx: any) => { ctx.ready = false }],
    ['the printer gets busy', (ctx: any) => { ctx.busy = true }],
    ['another printer is selected', (ctx: any) => { ctx.panelTarget = 'b' }]
  ])('sends nothing when %s while the sheet is up', async (_name, change) => {
    const start = printer()
    await press(panel(true, change))
    expect(log).not.toContain('read the printer')
    expect(start).not.toHaveBeenCalled()
  })

  it('asks nothing when Control may not print', async () => {
    const start = printer()
    const ctx = panel(true)
    ctx.ready = false
    await press(ctx)
    expect(log).toEqual(['may it be controlled'])
    expect(start).not.toHaveBeenCalled()
  })
})
