import { afterEach, describe, expect, it, vi } from 'vitest'
import { enableAutoDestroy, mount } from '@vue/test-utils'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import RouteIcons from '../RouteIcons.vue'
import ConnectionBadge from '../ConnectionBadge.vue'
import ConnectionLegend from '../ConnectionLegend.vue'
import type { ConnectionFacts } from '@/services/muon-cloud/connection-facts'

enableAutoDestroy(afterEach)

function routes (overrides: Partial<ConnectionFacts> = {}) {
  return mount(RouteIcons, {
    attachTo: document.body,
    propsData: {
      printerKey: 'workshop',
      facts: {
        active: null,
        signedIn: false,
        linkedMine: false,
        shared: false,
        onThisNetwork: false,
        relayReachable: false,
        relaySessionUp: false,
        bluetoothSupported: true,
        bluetoothPaired: false,
        bluetoothHeard: false,
        bleScan: { state: 'idle' },
        nearbyRssi: null,
        bluetoothCarrying: false,
        bluetoothParked: false,
        bluetoothLinkUp: false,
        attempt: null,
        drop: null,
        sessionMode: 'auto',
        defaultMode: 'auto',
        ...overrides
      }
    }
  })
}

const legendCopy = [
  ['Wi-Fi · this network', 'Direct on this network. Everything works: camera, uploads and every control.'],
  ['Bluetooth', 'Nearby over Bluetooth: status, Wi-Fi set-up and starting a stored job. No camera, no uploads.'],
  ['Cloud', 'Remote, through the MUON3D relay; needs sign-in. Everything works; the camera runs at a lower frame rate.'],
  ['Shared with you', 'Shared by its owner, through the cloud. What you can do depends on the role you were given.']
]

describe('RouteIcons', () => {
  afterEach(() => { vi.useRealTimers() })

  it('renders icons in fixed order', () => {
    const wrapper = routes({
      active: 'local',
      signedIn: true,
      linkedMine: true,
      relayReachable: true,
      onThisNetwork: true,
      bluetoothPaired: true,
      bluetoothHeard: true
    })
    expect(wrapper.attributes('data-tid')).toBe('route-icons-workshop')
    expect(wrapper.findAll('button').wrappers.map(button => button.attributes('aria-label')))
      .toEqual(['Local network, in use', 'Muon3D cloud, available', 'Bluetooth, available'])
  })

  it.each([
    ['bt', 'ble', { bluetoothPaired: true, bluetoothHeard: true }],
    ['shared', 'cloud', { signedIn: true, shared: true, relayReachable: true }],
    // A local connection wears the LAN glyph, not Wi-Fi (KAN-9221).
    ['lan', 'lan', { active: 'local', onThisNetwork: true }]
  ] as const)('renders the storyboard %s glyph in the route pill', (name, route, facts) => {
    const glyph = mount(FrameIcon, { propsData: { name } })
    expect(routes(facts).get(`[data-tid="route-icon-${route}"] svg`).element.innerHTML)
      .toBe(glyph.element.innerHTML)
  })

  it('tooltip text on focus', async () => {
    const wrapper = routes({ active: 'local', onThisNetwork: true })
    const button = wrapper.get('button')
    expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
    await button.trigger('focus')
    const tooltip = wrapper.get('[role="tooltip"]')
    expect(tooltip.get('strong').text()).toBe('Local network · in use')
    expect(tooltip.text()).toContain(legendCopy[0][1])
    expect(button.attributes('aria-describedby')).toBe(tooltip.attributes('id'))
    await button.trigger('keydown.esc')
    expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
  })

  it.each([
    [false, 'Muon3D cloud · available'],
    [true, 'Muon3D cloud · in use']
  ] as const)('21.5 cloud tooltip with relay in use=%s reads "%s"', async (relaySessionUp, tooltipText) => {
    const wrapper = routes({
      active: relaySessionUp ? 'cloud' : 'local',
      signedIn: true,
      linkedMine: true,
      relayReachable: true,
      relaySessionUp
    })
    await wrapper.get('[data-tid="route-icon-cloud"]').trigger('focus')
    expect(wrapper.get('[role="tooltip"] strong').text()).toBe(tooltipText)
  })

  it.each([
    ['lan', 'Local network · available'],
    ['cloud', 'Muon3D cloud · available']
  ] as const)('waits 400 ms on hover and toggles on touch for %s', async (route, tooltipText) => {
    vi.useFakeTimers()
    const wrapper = route === 'lan'
      ? routes({ onThisNetwork: true })
      : routes({ signedIn: true, linkedMine: true, relayReachable: true })
    const button = wrapper.get('button')
    await button.trigger('pointerenter', { pointerType: 'mouse' })
    await vi.advanceTimersByTimeAsync(400 - 1)
    expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(wrapper.get('[role="tooltip"] strong').text()).toBe(tooltipText)
    await wrapper.get('.route-tooltip-anchor').trigger('pointerleave', { pointerType: 'mouse' })
    await button.trigger('pointerdown', { pointerType: 'touch' })
    await button.trigger('focus')
    await button.trigger('click', { pointerType: 'touch' })
    expect(wrapper.find('[role="tooltip"]').exists()).toBe(true)
    await button.trigger('click', { pointerType: 'touch' })
    expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
  })

  it('opens the next tooltip with one tap when focus moves to another route', async () => {
    const wrapper = routes({ onThisNetwork: true, bluetoothPaired: true, bluetoothHeard: true })
    const wifi = wrapper.get('[data-tid="route-icon-lan"]')
    const bluetooth = wrapper.get('[data-tid="route-icon-ble"]')
    await wifi.trigger('pointerdown', { pointerType: 'touch' })
    await wifi.trigger('focus')
    await wifi.trigger('click', { pointerType: 'touch' })
    expect(wrapper.get('[role="tooltip"] strong').text()).toBe('Local network · available')

    await bluetooth.trigger('pointerdown', { pointerType: 'touch' })
    await bluetooth.trigger('focus')
    await bluetooth.trigger('click', { pointerType: 'touch' })
    expect(wrapper.get('[role="tooltip"] strong').text()).toBe('Bluetooth · available')
  })

  it('offline text', () => {
    const wrapper = routes()
    expect(wrapper.text()).toBe('Offline')
    expect(wrapper.element.children).toHaveLength(0)
  })

  it.each([
    ['carrying', { bluetoothCarrying: true }, 'connected', true],
    ['parked', { bluetoothParked: true, bluetoothLinkUp: true }, 'connected', true],
    ['heard', {}, 'available', false],
    ['disconnected', { bluetoothParked: true, bluetoothLinkUp: false }, 'available', false],
    ['dropped', { drop: { route: 'ble', secondsLeft: null } }, 'available', false]
  ] satisfies Array<[string, Partial<ConnectionFacts>, string, boolean]>)('Bluetooth state words when %s', async (_, overrides, word, inUse) => {
    const wrapper = routes({ bluetoothPaired: true, bluetoothHeard: true, ...overrides })
    const button = wrapper.get('button')
    expect(button.attributes('aria-label')).toBe(`Bluetooth, ${word}`)
    expect(button.classes('route-ic--in-use')).toBe(inUse)
    await button.trigger('focus')
    expect(wrapper.get('[role="tooltip"] strong').text()).toBe(`Bluetooth · ${word}`)
  })
})

describe('ConnectionLegend', () => {
  it.each(['bt', 'shared'] as const)('renders the storyboard %s glyph in the legend', name => {
    const glyph = mount(FrameIcon, { propsData: { name } })
    const wrapper = mount(ConnectionLegend, { propsData: { kinds: ['wifi', name] } })
    expect(wrapper.get('li:nth-child(2) svg').element.innerHTML).toBe(glyph.element.innerHTML)
  })

  it('legend lists only present kinds', () => {
    const wrapper = mount(ConnectionLegend, { propsData: { kinds: ['shared', 'wifi', 'shared'] } })
    expect(wrapper.findAll('li').wrappers.map(item => item.get('span').text()))
      .toEqual(['Wi-Fi · this network', 'Shared with you'])
    expect(mount(ConnectionLegend, { propsData: { kinds: ['wifi'] } }).find('ul').exists()).toBe(false)
  })

  it('legend item is icon plus label plus sentence, not a badge', () => {
    const wrapper = mount(ConnectionLegend, { propsData: { kinds: ['shared', 'bt', 'cloud', 'wifi'] } })
    expect(wrapper.findAll('li').wrappers.map(item => item.findAll('span').wrappers.map(span => span.text())))
      .toEqual(legendCopy)
    expect(wrapper.findAll('svg[aria-hidden="true"] path').length).toBeGreaterThanOrEqual(4)
    expect(wrapper.find('button, [role="tooltip"], [tabindex]').exists()).toBe(false)
    expect(wrapper.findComponent(ConnectionBadge).exists()).toBe(false)
  })
})

describe('ConnectionBadge', () => {
  it('renders the static kind with exact label and what-works copy', async () => {
    const wrapper = mount(ConnectionBadge, { attachTo: document.body, propsData: { kind: 'shared' } })
    expect(wrapper.get('button').text()).toBe(legendCopy[3][0])
    await wrapper.get('button').trigger('focus')
    expect(wrapper.get('[role="tooltip"]').text()).toContain(legendCopy[3][1])
  })
})
