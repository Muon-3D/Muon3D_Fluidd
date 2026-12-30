import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, shallowMount } from '@vue/test-utils'
import PrintCards from '../PrintCards.vue'
import PrintersHeader from '../../PrintersHeader.vue'
import Printers from '@/views/Printers.vue'
import view from '@/views/Printers.vue?raw'
import { isOffline } from '../../../../../vite.config.startup'

const draw = () => shallowMount(PrintCards, { propsData: { page: {} }, mocks: { $vuetify: { theme: { dark: true } } } })

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
})

describe('the cards at the top of All printers', () => {
  it('Discover, Design, Slice, Library, no Store, each a plain link that opens in a new tab', () => {
    const links = draw().findAll('a').wrappers
    expect(links.map(a => a.find('.print-card__name').text())).toEqual(['Discover', 'Design', 'Slice', 'Library'])
    expect(links.map(a => a.find('small').text())).toEqual(['Find a model', 'Draw a part', 'Prepare a print', 'Your files and projects'])
    expect(links.map(a => a.attributes('href'))).toEqual([
      'https://library.muon3d.com/discover', 'https://design.muon3d.com/', 'https://slicer.muon3d.com/', 'https://library.muon3d.com/'
    ])
    for (const a of links) {
      expect(a.attributes('target')).toBe('_blank')
      expect(a.attributes('rel')).toBe('noopener')
      expect(a.attributes('aria-label')).toContain('opens in a new tab')
      expect(a.find('canvas').attributes('aria-hidden')).toBe('true')
    }
  })

  it('stand above the page\'s heading, only where Control has its account', () => {
    const template = view.split('<script')[0]
    expect(template).toMatch(/<print-cards\s+v-if="v3"/)
    expect(template.indexOf('<print-cards')).toBeLessThan(template.indexOf('<printers-header'))
  })

  it('the header has the button to shrink them and to bring them back', async () => {
    const full = mount(PrintersHeader, { propsData: { links: 'full' } })
    const button = full.find('[data-tid="links-size"]')
    expect(button.attributes('aria-label')).toBe('Shrink links')
    expect(button.attributes('aria-expanded')).toBe('true')
    await button.trigger('click')
    expect(full.emitted('toggle-links')).toHaveLength(1)
    const small = mount(PrintersHeader, { propsData: { links: 'small' } })
    expect(small.find('[data-tid="links-size"]').attributes('aria-label')).toBe('Expand links')
    expect(mount(PrintersHeader).find('[data-tid="links-size"]').exists()).toBe(false)
  })

  it('a zoom that changes the width chooses nothing again; a turn of the phone does, once it is not zoomed', () => {
    const { methods } = (Printers as unknown as { options: { methods: Record<string, (this: object) => void> } }).options
    const page = { pageWidth: 390, lowPage: false }
    const now = (width: number, height: number, scale: number) => {
      vi.stubGlobal('innerWidth', width)
      vi.stubGlobal('innerHeight', height)
      vi.stubGlobal('visualViewport', { scale })
      methods.onPageResize.call(page)
    }
    now(260, 560, 1.5)
    expect(page).toEqual({ pageWidth: 390, lowPage: false })
    now(844, 390, 1.5)
    expect(page).toEqual({ pageWidth: 390, lowPage: false })
    now(844, 390, 1)
    expect(page).toEqual({ pageWidth: 844, lowPage: true })
    // Safari may leave a little after zooming back: that is not zoomed.
    now(390, 844, 1.0003)
    expect(page).toEqual({ pageWidth: 390, lowPage: false })
  })

  it('shrunk stays shrunk at the next visit', () => {
    const { methods } = (Printers as unknown as { options: { methods: Record<string, (this: object, small: boolean) => void> } }).options
    const page = { linksSmall: false }
    methods.setLinksSmall.call(page, true)
    expect(page.linksSmall).toBe(true)
    expect(localStorage.getItem('muon3d.printers.links')).toBe('small')
    methods.setLinksSmall.call(page, false)
    expect(localStorage.getItem('muon3d.printers.links')).toBe('full')
    expect(view).toContain("return localStorage.getItem(LINKS_KEY) === 'small'")
  })

  it('their pictures are not fetched by the service worker ahead of being shown', () => {
    expect(isOffline('assets/print-cards-stage-abc123.js')).toBe(false)
    expect(isOffline('assets/print-cards-atlas-abc123.png')).toBe(false)
    expect(isOffline('assets/Printers-abc123.js')).toBe(true)
  })
})
