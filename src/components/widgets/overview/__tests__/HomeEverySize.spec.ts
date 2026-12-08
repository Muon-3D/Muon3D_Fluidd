import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PositionTile from '../tiles/PositionTile.vue'
import JogTile from '../tiles/JogTile.vue'
import { resetSocket, sent, tileMount, tileStore } from './fixture'

vi.mock('@/api/socketActions', async () => ({ SocketActions: (await import('./fixture')).socket }))

afterEach(() => resetSocket())

const SIZES = ['S', 'M', 'L'] as const
const isHomeAll = (b: any) => b.attributes('data-jog') === 'home' || /^Home all$/.test(b.text().trim())

const open = async (C: any, size: string) => {
  const w = mount(C, tileMount(tileStore(), { propsData: { size } }))
  const door = w.find('[data-tid="tile-door"]')
  if (door.exists()) await door.trigger('click')
  return w
}

// KAN-6008 / I-866 / KAN-9180: Position carries Home XY, Home, Motors off as title-bar icons at every size, with no per-axis Home; Jog carries none.
describe.each(SIZES)('Home on the Overview tiles, size %s', size => {
  it('JogTile: has no Home all, and no X-Y-only home', async () => {
    const w = await open(JogTile, size)
    expect(w.findAll('button').wrappers.filter(isHomeAll)).toHaveLength(0)
    expect(w.findAll('button').wrappers.some(b => /Home X ?Y/i.test(b.text()))).toBe(false)
    expect(sent()).toEqual([])
    w.destroy()
  })

  it('PositionTile: has Home XY, Home, Motors off in order and no per-axis home', async () => {
    const w = await open(PositionTile, size)
    expect(w.findAll('.ot__head button').wrappers.map(b => b.attributes('aria-label'))).toEqual(['Home XY', 'Home all', 'Motors off'])
    for (const axis of ['x', 'y', 'z']) expect(w.find(`[data-tid="home-${axis}"]`).exists()).toBe(false)
    expect(sent()).toEqual([])
    w.destroy()
  })
})
