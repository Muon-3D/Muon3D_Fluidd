import { describe, expect, it } from 'vitest'
import AppPageTitle from '../AppPageTitle.vue'
import RouteLiveMixin from '@/mixins/route-live'

const header = (AppPageTitle as unknown as { options: { computed: Record<string, { get: (this: unknown) => unknown }> } }).options.computed
const shownRoute = (RouteLiveMixin as unknown as { options: { methods: { shownRoute: unknown } } }).options.methods.shownRoute
const store = { state: { config: { apiUrl: 'http://192.168.1.20:7125' } } }

describe('the page header route tooltip follows the live connection (KAN-12955)', () => {
  it('says Connected locally with a live socket, and Not connected without one', () => {
    expect(header.subtitleRouteLabel.get.call({ shownRoute, socketConnected: true, $store: store })).toBe('Connected locally')
    expect(header.subtitleRouteLabel.get.call({ shownRoute, socketConnected: false, $store: store })).toBe('Not connected')
  })

  it('says Not connected on the page of a printer that is not the open one, whatever the last socket says', () => {
    const context = { shownRoute, socketConnected: true, $store: store, onOtherPrinter: true }
    expect(header.subtitleRouteLabel.get.call(context)).toBe('Not connected')
  })
})
