import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import Vue from 'vue'
import SetupFrame from '../SetupFrame.vue'
import words from '@/locales/setup-stage/en.yaml'

const t = (key: string, params?: { spelled: string }) =>
  String(key.split('.').reduce((node: any, part) => node[part], words)).replace('{spelled}', params?.spelled ?? '')

function show () {
  return mount(SetupFrame, {
    attachTo: document.body,
    propsData: { view: 'find' },
    mocks: { $t: t },
    slots: {
      title: '<span>1</span>',
      body: '<input>',
      main: '<button>2</button>',
      quiet: '<button>3</button>',
      links: '<a href="#">4</a>'
    }
  })
}
let frame: ReturnType<typeof show>
afterEach(() => frame.destroy())

it('orders close, body, main, quiet and links with native focus', () => {
  frame = show()
  const elements = Array.from(frame.element.querySelectorAll<HTMLElement>('button, input, a, [tabindex]'))
    .filter(el => el.tabIndex >= 0)
  expect(elements.map(el => el.getAttribute('aria-label') || el.textContent)).toEqual(['Close set-up', '', '2', '3', '4'])
  for (const el of elements) {
    el.focus()
    expect(document.activeElement).toBe(el)
  }
  expect(frame.find('main').attributes('aria-live')).toBe('polite')
  expect(frame.find('[role=progressbar]').attributes('aria-label')).toBe('Find')
})

it('focuses the heading even when different screens share a view', async () => {
  frame = show()
  for (const screen of ['start', 'btoff']) {
    await frame.setProps({ screen })
    await Vue.nextTick()
    expect(document.activeElement).toBe(frame.find('h1').element)
  }
})

it('submits from a field, preserves native button activation and closes on Escape', async () => {
  frame = show()
  const main = vi.fn()
  frame.find('.setup-primary button').element.addEventListener('click', main)
  await frame.find('input').trigger('keydown', { key: 'Enter' })
  await frame.find('header button').trigger('keydown', { key: 'Enter' })
  expect(main).toHaveBeenCalledTimes(1)
  await frame.find('input').trigger('keydown', { key: 'Escape' })
  expect(frame.emitted('close')).toHaveLength(1)
})

it('spells zero once for readers and renders both copies with matching delays', () => {
  frame = mount(SetupFrame, {
    propsData: { view: 'code', characters: '0WZKVFJ9' }, mocks: { $t: t }
  })
  const group = frame.find('main [role=group]')
  expect(group.attributes('aria-label')).toBe('Characters: zero W Z K V F J 9')
  expect(group.findAll('[aria-hidden=true]')).toHaveLength(2)
  const cells = (selector: string) => frame.findAll(selector + ' .characters span').wrappers.map(cell => [cell.text(), cell.attributes('style')])
  expect(cells('main')).toHaveLength(8)
  expect(cells('.display')).toEqual(cells('main'))
})
