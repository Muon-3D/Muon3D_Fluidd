import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import CodeBoxes from '../../CodeBoxes.vue'
import LinkSentScreen from '../LinkSentScreen.vue'

let answer: () => Response

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    if (String(path).includes('/magic-link/code')) return answer()
    return new Response(JSON.stringify({ state: 'pending' }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function problem (status: number, code: string) {
  return () => new Response(JSON.stringify({ status, code, title: code, detail: code }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' }
  })
}

function mountScreen () {
  return mount(LinkSentScreen as unknown as ComponentOptions<Vue>, {
    propsData: { email: 'me@example.test', request: { requestId: 'req-1', pollProof: 'proof-1' } },
    stubs: ['ArtPanel']
  })
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

it('says a wrong code did not work, and lets the person try again', async () => {
  answer = problem(401, 'code_invalid')
  const w = mountScreen()
  w.findComponent(CodeBoxes).vm.$emit('complete', '111111')
  await flush()
  expect(w.text()).toContain("That code didn't work. Check it and try again.")
  expect(w.text()).not.toContain('has expired')
  w.destroy()
})

it('says a burned code cannot be used and offers a new one', async () => {
  answer = problem(401, 'magic_code_burned')
  const w = mountScreen()
  w.findComponent(CodeBoxes).vm.$emit('complete', '111111')
  await flush()
  expect(w.text()).toContain("That code can't be used any more. Send a new one.")
  w.destroy()
})

it('treats the one plain 401 as an expired request', async () => {
  answer = problem(401, 'console.auth.bad_credentials')
  const w = mountScreen()
  w.findComponent(CodeBoxes).vm.$emit('complete', '111111')
  await flush()
  expect(w.text()).toContain('This code has expired.')
  expect(w.text()).not.toContain("That code didn't work")
  w.destroy()
})
