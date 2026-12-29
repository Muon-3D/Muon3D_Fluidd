import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import AccountPlanSummary from '@/components/account/AccountPlanSummary.vue'
import PrinterFitList from '@/components/library/PrinterFitList.vue'
import { accountApi } from '@/services/account/api'

vi.mock('@/services/account/api', () => ({ accountApi: { plan: vi.fn() } }))
vi.mock('@/services/account/state', () => ({ describe: () => 'failed' }))

// Use the compiled sheets on real markup, including conditional classes.
const sass = createRequire(import.meta.url)('sass')
const style = document.createElement('style')
style.textContent = ['account', 'library'].map(sheet =>
  sass.renderSync({ data: readFileSync(join(__dirname, `../muon3d-${sheet}.scss`), 'utf8') }).css.toString()
).join('\n')

beforeEach(() => { document.head.appendChild(style) })
afterEach(() => { style.remove() })

it('styles the account summary and its failure message', async () => {
  vi.mocked(accountApi.plan).mockRejectedValueOnce(new Error('offline'))
  const wrapper = mount(AccountPlanSummary, { attachTo: document.body })
  try {
    const card = getComputedStyle(wrapper.element)
    expect(card.padding).toBe('16px 18px')
    expect(card.borderRadius).toBe('10px')
    await vi.waitFor(() => expect(wrapper.find('[role=alert]').exists()).toBe(true))
    expect(getComputedStyle(wrapper.get('[role=alert]').element).fontSize).toBe('13px')
  } finally { wrapper.destroy() }
})

it('styles queued and offline printer rows and the direct print button', () => {
  const rows = ['queue', 'offline', 'print'].map((action, id) => ({
    action, id, slug: String(id), tone: action === 'offline' ? 'off' : 'run', status: action
  }))
  const wrapper = mount(PrinterFitList, {
    attachTo: document.body,
    computed: { rows: () => rows },
    stubs: { PrinterThumb: true }
  })
  try {
    const css = (tid: string) => getComputedStyle(wrapper.get(`[data-tid="${tid}"]`).element)
    expect(css('library-fit-1').opacity).toBe('0.6')
    expect(css('library-fit-status').boxShadow).toContain('inset')
    expect(css('library-fit-print').height).toBe('30px')
  } finally { wrapper.destroy() }
})
