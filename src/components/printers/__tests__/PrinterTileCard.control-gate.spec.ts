import { describe, expect, it } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import PrinterTileCard from '../PrinterTileCard.vue'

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

it.each(['nearby', 'locked', 'error', 'new'])('KAN-14835: quick Start opens files when %s', async state => {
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
