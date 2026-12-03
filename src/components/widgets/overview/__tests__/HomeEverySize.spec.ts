import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PositionTile from '../tiles/PositionTile.vue'
import JogTile from '../tiles/JogTile.vue'
import { resetSocket, sent, tileMount, tileStore } from './fixture'

vi.mock('@/api/socketActions', async () => ({ SocketActions: (await import('./fixture')).socket }))

afterEach(() => resetSocket())

const SIZES = ['S', 'M', 'L'] as const

const open = async (C: any, size: string) => {
  const w = mount(C, tileMount(tileStore(), { propsData: { size } }))
  const door = w.find('[data-tid="tile-door"]')
  if (door.exists()) await door.trigger('click')
  return w
}

describe.each(SIZES)('Home on the Overview tiles, size %s', size => {
  it('Jog has no home buttons', async () => {
    const w = await open(JogTile, size)
    expect(w.findAll('button[aria-label^="Home"], button[data-jog="home"]')).toHaveLength(0)
    expect(sent()).toEqual([])
    w.destroy()
  })

  it('Position has one icon-only Home all and one Home XY that send their G28 commands', async () => {
    const w = await open(PositionTile, size)
    const buttons = w.findAll('button[aria-label="Home all"]')
    expect(buttons).toHaveLength(1)
    expect(buttons.at(0).text()).toBe('')
    await buttons.at(0).trigger('click')
    expect(sent()).toEqual(['G28'])
    const xy = w.findAll('button[aria-label="Home XY"]')
    expect(xy).toHaveLength(1)
    expect(xy.at(0).text()).toBe('XY')
    await xy.at(0).trigger('click')
    expect(sent()).toEqual(['G28', 'G28 X Y'])
    w.destroy()
  })
})
