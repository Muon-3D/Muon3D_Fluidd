import { readFileSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NewKeyNote from '../NewKeyNote.vue'

vi.mock('@/store', () => ({ default: { state: { config: {} } } }))
// Its own specs cover the menu and the mark.
vi.mock('../TileActions.vue', () => ({ default: { name: 'TileActions', props: ['entry', 'name', 'actions'], template: '<i data-tid="older-menu" />' } }))
vi.mock('../StopMark.vue', () => ({ default: { name: 'StopMark', template: '<i />' } }))

const older = { key: 'local:old', endpointId: 'old', name: 'Maple · E5CA', detail: 'Not found on this network', saved: [] }
// The printer here may call itself anything: it is the saved one's name that is asked about.
const entry = { key: 'found:new', name: 'Your Maple!', older: [older], newKey: { from: 'old', to: 'new' }, saved: [] }

function show (over: object = {}, props: object = {}) {
  const printerEntries = { answerNewKey: vi.fn(async () => {}), actionsFor: () => [], onAction: vi.fn(), openEntry: vi.fn() }
  const outer = vi.fn()
  const w = mount({ components: { NewKeyNote }, props: ['entry', 'more'], methods: { outer }, template: '<div @click="outer"><new-key-note :entry="entry" v-bind="more" /></div>' } as never,
    { propsData: { entry: { ...entry, ...over }, more: props }, provide: { printerEntries } })
  return { w, outer, ...printerEntries }
}
/** `detail`: how many clicks, as the browser counts them. 0 is a key. */
async function click (w: ReturnType<typeof show>['w'], tid: string, detail: number) {
  w.get(`[data-tid="${tid}"]`).element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }))
  await w.vm.$nextTick()
}
/** With the mouse or a finger. */
async function press (w: ReturnType<typeof show>['w'], tid: string) {
  await w.get(`[data-tid="${tid}"]`).trigger('pointerdown')
  await click(w, tid, 1)
}

it('stands below the buttons of every card, so that none of them moves under a finger (KAN-13412)', () => {
  const source = (file: string) => readFileSync(`src/components/printers/${file}.vue`, 'utf8').split('<script')[0]
  const note = '<new-key-note'
  const now = source('PrintingNowCard')
  expect(now.indexOf(note)).toBeGreaterThan(now.lastIndexOf('<button'))
  const tile = source('PrinterTileCard')
  expect(tile.indexOf(note)).toBeGreaterThan(tile.indexOf('<tile-actions'))
  expect(tile.lastIndexOf(note)).toBeGreaterThan(tile.lastIndexOf('<button'))
  const list = source('HomeList')
  expect(list.indexOf(note)).toBeGreaterThan(list.indexOf('<home-list-row'))
  expect(source('HomeListRow')).not.toContain(note)
})

describe('the question on the card of a printer with a new key (KAN-13412)', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('says what may have happened, by the saved name, and tells the page what the person said without opening the card', async () => {
    const { w, answerNewKey, outer } = show()
    const text = w.text().replace(/\s+/g, ' ')
    const [one, two] = ["This looks like your saved printer Maple · E5CA. Either it was reset, or it's a different printer.", 'Did you reset or reinstall Maple · E5CA yourself?']
    expect(text).toContain(one)
    expect(text).toContain(two)
    expect(text).toContain("Yes puts this printer in the saved one's place. No keeps both.")
    expect(text).toContain('1 older entry')
    expect(text).not.toMatch(/\bkey\b|Your Maple/)
    expect(w.get('[role="group"]').attributes('aria-label')).toBe(`${one} ${two}`)
    expect(w.findAll('[role="group"] button').wrappers.map(b => b.text())).toEqual(['No, or not sure', 'Yes, same printer'])
    vi.advanceTimersByTime(2000)
    await press(w, 'new-key-yes')
    await vi.advanceTimersByTimeAsync(0)
    await press(w, 'new-key-no')
    expect(answerNewKey.mock.calls.map((c: unknown[]) => c[1])).toEqual([true, false])
    expect(outer).not.toHaveBeenCalled()
  })

  it('in a list only the question is asked, and it is still called by both sentences', () => {
    const { w } = show({}, { short: true })
    expect(w.text()).toContain('Did you reset Maple · E5CA yourself?')
    expect(w.text()).not.toContain('This looks like')
    expect(w.get('[role="group"]').attributes('aria-label')).toContain("or it's a different printer. Did you reset or reinstall")
  })

  it('takes no second answer while the saved printer is being asked', async () => {
    const { w, answerNewKey } = show()
    vi.advanceTimersByTime(2000)
    let done = () => {}
    answerNewKey.mockImplementationOnce(() => new Promise<void>(resolve => { done = resolve }))
    await press(w, 'new-key-yes')
    expect(w.get('[data-tid="new-key-no"]').attributes('disabled')).toBeDefined()
    expect(w.text()).toContain('Checking whether your saved Maple · E5CA still answers')
    done()
    await vi.advanceTimersByTimeAsync(0)
    expect(w.get('[data-tid="new-key-no"]').attributes('disabled')).toBeUndefined()
  })

  it('a press that was meant for something else is no answer; a key always is', async () => {
    const { w, answerNewKey } = show()
    // Just come up under the pointer.
    await press(w, 'new-key-yes')
    vi.advanceTimersByTime(2000)
    // Began elsewhere.
    await click(w, 'new-key-yes', 1)
    await w.get('[data-tid="new-key-no"]').trigger('pointerdown')
    await click(w, 'new-key-yes', 1)
    expect(answerNewKey).not.toHaveBeenCalled()
    await click(w, 'new-key-yes', 0)
    expect(answerNewKey).toHaveBeenCalledOnce()
  })

  it('the older entry can be opened, and has its own menu with its own stop', async () => {
    const { w, openEntry } = show({ newKey: undefined })
    expect(w.find('[data-tid="new-key-question"]').exists()).toBe(false)
    await w.get('[data-tid="new-key-older"]').trigger('click')
    expect(w.findComponent({ name: 'TileActions' }).props('entry')).toMatchObject({ key: 'local:old' })
    await w.get('[data-tid="older-entry-open"]').trigger('click')
    expect(openEntry.mock.calls[0][0]).toMatchObject({ key: 'local:old' })
    const plain = show({}, { plain: true })
    await plain.w.get('[data-tid="new-key-older"]').trigger('click')
    expect(plain.w.findComponent({ name: 'TileActions' }).exists()).toBe(false)
  })
})
