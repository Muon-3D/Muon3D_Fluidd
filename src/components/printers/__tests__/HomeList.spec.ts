import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import HomeList from '../HomeList.vue'
import { homeCardActions } from '../HomeCard.vue'
import type { PrinterTile, TileState } from '@/services/printers-page/model'

function tile (key: string, name: string, state: TileState, over: Partial<PrinterTile> = {}): PrinterTile {
  return {
    key,
    entry: { key, section: 'local', name, saved: [], active: null } as unknown as PrinterTile['entry'],
    name,
    suffix: null,
    state,
    tone: state === 'printing' ? 'run' : state === 'ready' ? 'ok' : 'off',
    label: state,
    detail: state === 'offline' ? 'Last seen 2 h ago' : '',
    remote: false,
    job: null,
    groupName: 'Workshop',
    ...over
  }
}

const printing = tile('local:a', 'Workshop M1', 'printing', {
  job: { file: 'Cable clips.gcode', progress: 64, secondsLeft: 872, layer: null, layers: null, nozzle: 215, bed: 60 }
})
const idle = tile('local:b', 'Bench M1', 'ready')
const offline = tile('local:c', 'Classroom M1', 'offline', { groupName: 'Classroom' })

function mountList (signedIn = false) {
  const tiles = [printing, idle, offline]
  return mount(HomeList, {
    propsData: {
      tiles,
      showSignIn: !signedIn,
      cardPropsFor: (t: PrinterTile) => ({
        ...homeCardActions.homeCardModel(t, signedIn, true, false, false),
        busy: false,
        canGroup: false,
        href: `/${t.key}`,
        menuContext: homeCardActions.homeCardModel(t, signedIn, true, false, false).menuContext
      })
    },
    stubs: { 'frame-icon': true, 'v-progress-circular': true, 'v-icon': true }
  })
}

describe('the home list (frame 2.10)', () => {
  it('has the storyboard columns, in order', () => {
    const w = mountList()
    expect(w.findAll('th').wrappers.map(th => th.text()).slice(0, 8)).toEqual([
      'Printer', 'State', 'Job', 'Progress', 'Time left', 'Connection', 'Nozzle · plate', 'Bench'
    ])
  })

  it('draws one row per printer, the offline one in its own place among them, with no sections', () => {
    const w = mountList()
    expect(w.findAll('tbody tr').wrappers.map(r => r.attributes('data-tid'))).toEqual([
      'printer-tile-local:a', 'printer-tile-local:b', 'printer-tile-local:c'
    ])
    expect(w.find('[data-tid="printer-tile-local:c"]').text()).toContain('Offline')
    expect(w.find('[data-tid="printer-tile-local:c"]').text()).toContain('Classroom')
    expect(w.find('h2').exists()).toBe(false)
  })

  it('says state, job and the time left while printing; nothing for an idle printer', () => {
    const w = mountList()
    const row = w.find('[data-tid="printer-tile-local:a"]')
    expect(row.find('.tone-pill').text()).toBe('Printing')
    expect(row.text()).toContain('Cable clips.gcode')
    expect(row.find('[data-tid="timer-remaining"]').text()).toMatch(/^0:14:\d\d$/)
    expect(w.find('[data-tid="printer-tile-local:b"]').find('[data-tid="timer-pill"]').exists()).toBe(false)
  })

  it('opens the printer from the name link, and from a click on the row', async () => {
    const w = mountList()
    const row = w.find('[data-tid="printer-tile-local:b"]')
    expect(row.find('a').attributes('href')).toBe('/local:b')
    await row.find('a').trigger('click')
    await row.find('.hrow__job').trigger('click')
    expect(w.findAllComponents({ name: 'HomeListRow' }).at(1).emitted('action')).toEqual([[{ id: 'open' }], [{ id: 'open' }]])
    expect(w.emitted('card-action')).toHaveLength(2)
  })

  it('offers Sign in under the table only when signed out', () => {
    expect(mountList(false).find('[data-tid="home-list-sign-in"]').text()).toContain('Printers on other networks appear when you sign in')
    expect(mountList(true).find('[data-tid="home-list-sign-in"]').exists()).toBe(false)
  })
})
