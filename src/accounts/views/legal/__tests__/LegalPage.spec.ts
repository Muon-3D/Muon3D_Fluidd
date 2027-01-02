import { mount, RouterLinkStub, type Wrapper } from '@vue/test-utils'
import type { ComponentOptions } from 'vue'
import type Vue from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LegalPage, { dateText } from '../LegalPage.vue'
import { LEGAL_DOC_IDS, loadLegalDoc } from '../content'
import { libraryPromise } from '@/services/library/promise'

function page (doc: string, query: Record<string, string> = {}) {
  return mount(LegalPage as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { params: { doc }, query, hash: '' }, $router: { push: vi.fn(() => Promise.resolve()) } },
    stubs: { 'router-link': RouterLinkStub, NotFound: { template: '<div data-tid="not-found">Page not found</div>' } }
  })
}

afterEach(() => { vi.useRealTimers() })

/** The document's chunk loads on its own tick: wait for the article. */
const loaded = (w: Wrapper<Vue>) => vi.waitFor(() => expect(w.find('.legal__article').exists()).toBe(true))

describe('the legal documents', () => {
  it.each(LEGAL_DOC_IDS.filter(id => id !== 'library'))('%s is a draft with a date, a version and sections that have ids and text', async (id) => {
    const doc = await loadLegalDoc(id)
    expect(doc.draft).toBe(true)
    expect(doc.updated).toBe('2026-11-30')
    expect(doc.version).toBe('1.2')
    expect(doc.sections.length).toBeGreaterThan(0)
    const ids = doc.sections.map(s => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const s of doc.sections) {
      expect(s.id).toMatch(/^[a-z0-9-]+$/)
      expect(s.paragraphs.length).toBeGreaterThan(0)
      expect(JSON.stringify(s)).not.toMatch(/<[a-z]/i)
    }
  })

  it('privacy has the storyboard summary and eight sections', async () => {
    const doc = await loadLegalDoc('privacy')
    expect(doc.sections.map(s => s.heading)).toEqual([
      '1. Who we are', '2. What we collect', '3. How we use it', '4. Your printers',
      '5. Who we share it with', '6. How long we keep it', '7. Your rights', '8. Contact us'
    ])
    expect(doc.summary).toContain('We don’t sell your data.')
  })

  it('cookies name the two real cookies', async () => {
    const doc = await loadLegalDoc('cookies')
    const list = doc.sections.flatMap(s => s.list ?? []).join(' ')
    expect(list).toContain('__Host-muon3d_session')
    expect(list).toContain('__Host-muon3d_known')
  })

  it('library has, word for word, the texts that Control asks people to agree to', async () => {
    const doc = await loadLegalDoc('library')
    expect(doc.draft).toBe(false)
    for (const [index, version] of ['2026-10-13', '2026-09-26'].entries()) {
      expect(doc.sections[index].list).toEqual(libraryPromise(version)!.lines)
    }
    // The link beside those words in Control leads here.
    expect(libraryPromise('2026-10-13')!.url).toBe('https://accounts.muon3d.com/legal/library')
  })

  it('writes the date as 30 November 2026', () => {
    expect(dateText('2026-11-30')).toBe('30 November 2026')
  })
})

describe('LegalPage', () => {
  it('shows the privacy notice with its contents, the date and version, and the draft notice', async () => {
    const w = page('privacy')
    await loaded(w)
    expect(w.find('h1').text()).toBe('Privacy notice')
    expect(w.find('[data-tid="legal-updated"]').text()).toBe('Last updated 30 November 2026 · version 1.2')
    expect(w.text()).toContain('Draft. This text is being reviewed and may change.')
    expect(w.text()).toContain('In short:')
    const nav = w.find('nav[aria-label="Legal pages"]')
    expect(nav.text()).toContain('Terms of service')
    expect(nav.text()).toContain('On this page')
    expect(w.findAll('[data-tid="legal-section"]')).toHaveLength(8)
    expect(w.find('[data-tid="legal-section"] h2').attributes()).not.toHaveProperty('id')
    expect(w.find('#who-we-are').exists()).toBe(true)
    w.destroy()
  })

  it('marks the current document in the nav', async () => {
    const w = page('terms')
    await loaded(w)
    const current = w.findAll('.legal__link').wrappers.filter(l => l.attributes('aria-current') === 'page')
    expect(current).toHaveLength(1)
    expect(current[0].text()).toBe('Terms of service')
    w.destroy()
  })

  it('says Page not found for a document that does not exist', async () => {
    const w = page('imprint')
    expect(w.find('[data-tid="not-found"]').exists()).toBe(true)
    expect(w.find('[data-tid="legal-page"]').exists()).toBe(false)
    w.destroy()
  })

  it('shows Back to sign up only when opened from sign-up, and falls back to /signup if the tab stays open', async () => {
    const without = page('privacy')
    await loaded(without)
    expect(without.find('[data-tid="legal-back"]').exists()).toBe(false)
    without.destroy()

    vi.useFakeTimers()
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    const w = page('terms', { from: 'signup' })
    await vi.waitFor(() => expect(w.find('[data-tid="legal-back"]').exists()).toBe(true))
    await w.find('[data-tid="legal-back"]').trigger('click')
    expect(close).toHaveBeenCalled()
    vi.advanceTimersByTime(300)
    expect((w.vm as unknown as { $router: { push: ReturnType<typeof vi.fn> } }).$router.push).toHaveBeenCalledWith('/signup')
    w.destroy()
  })

  it('has the phone table of contents as a disclosure', async () => {
    const w = page('cookies')
    await loaded(w)
    const toggle = w.find('[data-tid="legal-toc-toggle"]')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    w.destroy()
  })
})
