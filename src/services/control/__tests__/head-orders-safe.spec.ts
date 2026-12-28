import { afterEach, describe, expect, it, vi } from 'vitest'
import ControlMove from '@/components/control/ControlMove.vue'
import ControlMixin from '@/mixins/control'
import { onHeadOrder, tellHeadOrder, tellJog } from '../head-orders'
import { handMovePending, releaseHandMove } from '../safe-move'

/** Whoever draws the head may fail; what moves the printer must not notice. */
describe('an error in the drawing', () => {
  const stops: Array<() => void> = []
  const listen = (f: () => void) => { stops.push(onHeadOrder(f)) }
  const broken = () => { throw new Error('the picture is broken') }
  afterEach(() => {
    stops.splice(0).forEach(f => f())
    releaseHandMove()
    vi.restoreAllMocks()
  })
  const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {})

  it('goes no further than the listener that made it: the others are told, and nothing is thrown', () => {
    const said = quiet()
    const heard = vi.fn()
    listen(broken)
    listen(heard)
    expect(() => tellHeadOrder('halt')).not.toThrow()
    expect(heard).toHaveBeenCalledWith('halt')
    expect(said).toHaveBeenCalledTimes(1)
  })

  it('a line or a place that can’t be read is no reason either', () => {
    quiet()
    expect(() => tellJog('MUON_JOG X=1 SPEED=20', () => ({ here: undefined as never, offset: null }))).not.toThrow()
    expect(() => tellHeadOrder(() => { throw new Error('no place') })).not.toThrow()
  })

  it('never skips the wait for a hand move to land', () => {
    quiet()
    listen(broken)
    const methods = (ControlMixin as unknown as { options: { methods: Record<string, (...a: unknown[]) => unknown> } }).options.methods
    const vm = {
      position: [10, 20, 30],
      gcodeOffset: [0, 0, 0],
      xySpeed: 100,
      zSpeed: 10,
      panelTarget: 'one',
      printerState: 'ready',
      noGo: null,
      $store: { state: { printer: { printer: { gcode_move: { gcode_position: [10, 20, 30] } } } } },
      tellHeadWay: methods.tellHeadWay,
      travelMs: () => 500
    }
    expect(() => methods.markHandMove.call(vm, [60, 20, 30])).not.toThrow()
    expect(handMovePending([10, 20, 30], 'one')).toBe(true)
  })

  it('never keeps the order that ends a dragged movement from being sent', () => {
    quiet()
    listen(broken)
    const methods = (ControlMove as unknown as { options: { methods: Record<string, (...a: unknown[]) => unknown> } }).options.methods
    const sent: string[] = []
    const vm = {
      jogPrinter: 'one',
      panelTarget: 'one',
      position: [10, 20, 30],
      gcodeOffset: null,
      jogStarted: true,
      // Nothing is known of the printer here: working out what to tell fails as well.
      $store: { state: { socket: {} }, dispatch: vi.fn(), commit: vi.fn(), getters: {} },
      addConsoleEntry: (s: string) => { sent.push(s) },
      sendJog: methods.sendJog
    }
    expect(() => methods.stopJog.call(vm)).not.toThrow()
    // It came through to the end: the line is in the console, and the drag counts as ended.
    expect(sent).toEqual(['MUON_JOG STOP=1'])
    expect(vm.jogStarted).toBe(false)
  })
})
