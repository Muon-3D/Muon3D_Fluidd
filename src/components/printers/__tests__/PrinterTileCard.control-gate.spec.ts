import { describe, expect, it } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import PrinterTileCard from '../PrinterTileCard.vue'
import TileActions from '../TileActions.vue'

// The flag-off tile card's Pause/Resume follows the card menu's allow-list (KAN-9770): operator and owner only, hidden otherwise (KAN-10019).
const tileFor = (state: string, cloud: unknown) => ({
  key: 'cloud:hazel', name: 'Hazel', state, label: state, detail: '', entry: cloud === undefined ? {} : { cloud }
}) as never

const mount = (state: string, cloud: unknown) => shallowMount(PrinterTileCard, {
  propsData: { tile: tileFor(state, cloud), variant: 'card' },
  stubs: { 'v-menu': true, 'v-list': true, 'v-list-item': true, 'v-list-item-title': true },
  // The app always has i18n; the tile of a printer not set up yet names its one button through it.
  mocks: { $t: (key: string) => key }
})

const primary = (w: ReturnType<typeof mount>) => w.find('[data-tid="card-action-primary"]')

describe('the flag-off tile card Pause/Resume is an allow-list (KAN-10019)', () => {
  for (const [state, label] of [['printing', 'Pause'], ['paused', 'Resume']] as const) {
    it.each([['operator'], ['owner']])(`shows ${label} to a %s`, (role) => {
      const w = mount(state, { id: 'hazel', role })
      expect(primary(w).exists()).toBe(true)
      expect(primary(w).text()).toBe(label)
    })

    it.each([
      ['viewer', 'viewer'], ['absent', undefined], ['null', null], ['empty', ''], ['unknown', 'random'], ['wrong case', 'Operator']
    ] as const)(`hides ${label} (not disabled) from a role that is %s`, (_n, role) => {
      const w = mount(state, { id: 'hazel', role })
      expect(primary(w).exists()).toBe(false)
      expect(w.find('[data-tid="card-action-open"]').exists()).toBe(true)
    })
  }

  it('keeps Start for a viewer: the gate only covers Pause and Resume', () => {
    const w = mount('ready', { id: 'hazel', role: 'viewer' })
    expect(primary(w).text()).toBe('Start')
  })

  it.each([['printing', 'Pause'], ['paused', 'Resume']] as const)('leaves a non-cloud (LAN) entry alone: %s stays', (state, label) => {
    const w = mount(state, undefined)
    expect(primary(w).text()).toBe(label)
  })
})

// KAN-14835: quick Start opens a list of files.
it.each(['connecting', 'reconnecting', 'here', 'unconfirmed', 'offline', 'unreachable'])('KAN-14835: no Start action when %s', state => {
  expect(primary(mount(state, undefined)).exists()).toBe(false)
})

it('KAN-14835: no quick Start for an aged idle reading', async () => {
  const card = mount('ready', undefined)
  await card.setProps({ tile: { name: 'M1', state: 'ready', stale: true, entry: {} } })
  expect(primary(card).exists()).toBe(false)
})

// A printer not set up yet offers Set up, not Start (KAN-14952, ruled by h-cos).
it.each(['nearby', 'locked', 'error'])('KAN-14835: quick Start opens files when %s', async state => {
  const card = mount(state, undefined)
  await primary(card).trigger('click')
  expect(card.emitted('quick-action')).toEqual([['start']])
})

it('KAN-14835: quick Start remains for a current answer without print stats', async () => {
  const card = mount('ready', undefined)
  await card.setProps({ tile: { name: 'M1', state: 'ready', startBlocked: true, entry: {} } })
  await primary(card).trigger('click')
  expect(card.emitted('quick-action')).toEqual([['start']])
})

it('KAN-14835: quick Resume stays disabled for the last pause', async () => {
  const card = mount('paused', undefined)
  await card.setProps({ tile: { name: 'M1', state: 'paused', stale: true, entry: {} } })
  expect(primary(card).attributes('disabled')).toBeDefined()
  expect(primary(card).text()).toContain('once the printer answers')
})

it('KAN-14952: a printer not set up offers Set up as its one main button, with no quick Start and its menu', async () => {
  const card = mount('new', undefined)
  const entry = { section: 'local' }
  await card.setProps({ tile: { name: 'M1', state: 'new', entry } })
  const buttons = card.findAll('[data-tid="card-quick-actions"] button')
  expect(buttons).toHaveLength(1)
  expect(buttons.at(0).attributes('data-tid')).toBe('card-set-up')
  expect(primary(card).exists()).toBe(false)
  // The menu holds the stop, as on every tile.
  expect(card.findComponent(TileActions).props('entry')).toEqual(entry)
  await buttons.at(0).trigger('click')
  expect(card.emitted('open')).toHaveLength(1)
})
