import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import HomeListRow from '../HomeListRow.vue'
import { homeCardActions } from '../HomeCard.vue'
import type { PrinterTile, TileState } from '@/services/printers-page/model'

function tile (state: TileState, over: Partial<PrinterTile> = {}): PrinterTile {
  return {
    key: 'local:a',
    entry: { key: 'local:a', section: 'local', name: 'Workshop M1', saved: [], active: null } as unknown as PrinterTile['entry'],
    name: 'Workshop M1',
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

const printingJob = { file: 'Cable clips.gcode', progress: 64, secondsLeft: 872, layer: null, layers: null, nozzle: 215, bed: 60 }

function mountRow (t: PrinterTile, extra: Record<string, unknown> = {}) {
  const model = homeCardActions.homeCardModel(t, false, true, false, false)
  return mount(HomeListRow, {
    propsData: { ...model, busy: false, canGroup: false, href: '/printer', ...extra },
    attachTo: document.body.appendChild(document.createElement('tbody')),
    stubs: { 'frame-icon': true, 'v-progress-circular': true, 'v-icon': true }
  })
}

describe('HomeListRow (frame 2.10)', () => {
  it('a printing row has the state, the job, a progress bar and the time left with the finish time', () => {
    const w = mountRow(tile('printing', { job: printingJob }))
    expect(w.find('.tone-pill').text()).toBe('Printing')
    expect(w.find('.hrow__job').text()).toBe('Cable clips.gcode')
    expect(w.find('.hrow__bar').attributes('aria-label')).toBe('64%')
    expect(w.find('[data-tid="timer-remaining"]').text()).toMatch(/^0:14:\d\d$/)
    expect(w.find('[data-tid="timer-pill"]').text()).toMatch(/done (\w{3} )?\d\d:\d\d$/)
    expect(w.find('[data-tid="timer-pill"]').text()).not.toContain('left')
  })

  it('an idle row says Ready, with dashes for progress and time left, and no buttons but ⋯', () => {
    const w = mountRow(tile('ready'))
    expect(w.find('.tone-pill').text()).toBe('Idle')
    expect(w.find('.hrow__job').text()).toBe('Ready')
    expect(w.find('.hrow__progress').text()).toBe('—')
    expect(w.find('.hrow__left').text()).toBe('–')
    expect(w.findAll('button').wrappers.filter(b => b.attributes('data-tid')?.includes('home-card-more')))
      .toHaveLength(1)
    expect(w.findAll('button').wrappers.map(b => b.text())).not.toContain('Pause')
    expect(w.findAll('button').wrappers.map(b => b.text())).not.toContain('Start')
  })

  it('the line under the name is the card row own route detail, with the same test hook', () => {
    const ready = mountRow(tile('ready', { detail: 'Connected locally' })).find('.tile__detail')
    expect(ready.text()).toBe('Ready · Connected locally')
    expect(ready.attributes('data-tid')).toBe('card-detail')
    expect(mountRow(tile('ready', { detail: '(by address, not encrypted)' })).find('.tile__detail').text())
      .toBe('Ready · (by address, not encrypted)')
    expect(mountRow(tile('printing', { label: '43%', job: printingJob })).find('.tile__detail').text()).toBe('Printing · 43%')
    expect(mountRow(tile('offline')).find('.tile__detail').text()).toBe('Last seen 2 h ago')
    expect(mountRow(tile('ready'), { busy: true }).find('.tile__detail').text()).toBe('Connecting…')
  })

  it('a printer shared with you says from whom, under its name', () => {
    const shared = mountRow(tile('ready', { sharedBy: 'Mara' })).find('[data-tid="shared-by"]')
    expect(shared.text()).toBe('from Mara')
    expect(mountRow(tile('ready')).find('[data-tid="shared-by"]').exists()).toBe(false)
  })

  it('an offline row says Offline and when it was last seen, and shows no time left', () => {
    const w = mountRow(tile('offline', { job: printingJob }))
    expect(w.find('.tone-pill').text()).toBe('Offline')
    expect(w.find('.hrow__job').text()).toBe('Last seen 2 h ago')
    expect(w.find('[data-tid="timer-pill"]').exists()).toBe(false)
    expect(w.find('.hrow__bar').exists()).toBe(false)
  })

  it('the Bench column names the place', () => {
    expect(mountRow(tile('ready')).find('.hrow__bench').text()).toBe('Workshop')
    expect(mountRow(tile('ready', { groupName: null })).find('.hrow__bench').text()).toBe('')
  })

  it('a click on the row, or on the name link, opens the printer; the ⋯ button does not', async () => {
    const w = mountRow(tile('ready'))
    await w.find('.hrow__job').trigger('click')
    await w.find('a').trigger('click')
    expect(w.emitted('action')).toEqual([[{ id: 'open' }], [{ id: 'open' }]])
    await w.find('.hrow__more button').trigger('click')
    expect(w.emitted('action')).toHaveLength(2)
  })

  it('a modified click on the link is left to the browser (a new tab)', async () => {
    const w = mountRow(tile('ready'))
    let defaultPrevented = true
    w.find('a').element.addEventListener('click', event => { defaultPrevented = event.defaultPrevented; event.preventDefault() })
    await w.find('a').trigger('click', { ctrlKey: true })
    expect(w.emitted('action')).toBeUndefined()
    expect(defaultPrevented).toBe(false)
  })

  it('the ⋯ button names the printer and tells assistive technology it opens a menu', () => {
    const button = mountRow(tile('ready')).find('.hrow__more button')
    expect(button.attributes('aria-label')).toBe('Options for Workshop M1')
    expect(button.attributes('aria-haspopup')).toBe('menu')
    expect(button.attributes('aria-expanded')).toBe('false')
  })

  it('the context-menu key on the link opens the menu', async () => {
    const w = mountRow(tile('ready'))
    await w.find('a').trigger('keydown', { key: 'ContextMenu' })
    expect(w.find('.hrow__more button').attributes('aria-expanded')).toBe('true')
    expect(w.classes()).toContain('hrow--menu')
  })

  it('the ⋯ menu offers the route choices of the printer menu and runs them like the card does', async () => {
    const model = homeCardActions.homeCardModel(tile('ready'), false, true, false, false)
    const menuContext = {
      ...model.menuContext,
      printerActions: [
        { id: 'connect-local', label: 'Connect locally', icon: 'wifi' },
        { id: 'connect-cloud', label: 'Connect through Muon3D', icon: 'cloud' },
        { id: 'connect-bluetooth', label: 'Connect over Bluetooth', icon: 'bt' }
      ]
    }
    const w = mountRow(tile('ready'), { menuContext })
    await w.setData({ menuOpen: true })
    const items = Array.from(document.querySelectorAll('[role="menuitem"]')).map(item => item.textContent?.trim())
    expect(items).toEqual(expect.arrayContaining(['Connect locally', 'Connect through Muon3D', 'Connect over Bluetooth']))
    ;(document.querySelector('[data-tid="card-menu-connect-cloud"]') as HTMLElement).click()
    expect(w.emitted('action')).toEqual([[{ id: 'connect-cloud' }]])
    w.destroy()
  })

  it('a printer the account cannot reach any more says No access', () => {
    const w = mountRow(tile('ready'), { noAccess: true })
    expect(w.find('.tone-pill').text()).toBe('No access')
    expect(w.find('.hrow__job').text()).toBe('Ask the owner to share it again.')
  })
})
