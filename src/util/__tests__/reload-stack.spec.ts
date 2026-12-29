import { afterEach, expect, it } from 'vitest'
import { clearPlaceFor } from '../clear-place'

afterEach(() => { document.body.innerHTML = '' })

function element (parent: Element, tid: string, top: number, bottom: number) {
  const node = document.createElement('div')
  node.dataset.tid = tid
  node.getBoundingClientRect = () => ({ left: 10, right: 300, top, bottom, height: bottom - top } as DOMRect)
  parent.appendChild(node)
  return node
}

it('keeps Reload at the bottom above the keyboard with the stop already in the stack', () => {
  const stack = element(document.body, 'stack', 200, 420)
  stack.className = 'message-stack'
  element(stack, 'stop-notice', 200, 345)
  const reload = element(stack, 'needs-refresh', 355, 420)
  expect(clearPlaceFor(reload)).toBe(355)
})

it('moves Reload only as far up as the print controls need', () => {
  const stack = element(document.body, 'stack', 260, 480)
  stack.className = 'message-stack'
  const reload = element(stack, 'needs-refresh', 410, 480)
  element(document.body, 'job-pause', 424, 468)
  element(document.body, 'job-stop', 424, 468)
  expect(clearPlaceFor(reload)).toBe(346)
})
