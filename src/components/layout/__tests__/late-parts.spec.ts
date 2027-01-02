import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { mount } from '@vue/test-utils'
import Vue from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const SRC = path.resolve(__dirname, '../../..')
const flush = () => new Promise(resolve => setTimeout(resolve, 0))
const settings = (on = true) => ({ state: { config: { uiSettings: { general: { enableKeyboardShortcuts: on } } } } })

beforeEach(() => { vi.resetModules() })

describe('parts of the shell that come later (KAN-13770)', () => {
  it('hands on what was called before the part arrived, once and in order', async () => {
    const { EventBus } = await import('@/eventBus')
    const { calledFor } = await import('../late')
    const heard: unknown[][] = []
    let arrive!: (part: { default: typeof Vue }) => void
    const load = vi.fn(() => new Promise<{ default: typeof Vue }>(resolve => { arrive = resolve }))
    const Part = Vue.extend({
      created () {
        EventBus.bus.$on('late-one', (...args: unknown[]) => heard.push(['one', ...args]))
        EventBus.bus.$on('late-two', (...args: unknown[]) => heard.push(['two', ...args]))
      },
      render: h => h('i')
    })
    const wrapper = mount(calledFor(load, ['late-one', 'late-two']), { mocks: { $store: settings() } })
    expect(load).toHaveBeenCalledOnce()
    EventBus.bus.$emit('late-two', 'a', 1)
    EventBus.bus.$emit('late-one', 'b')
    expect(load).toHaveBeenCalledOnce()
    arrive({ default: Part })
    await flush()
    expect(wrapper.find('i').exists()).toBe(true)
    expect(heard).toEqual([['two', 'a', 1], ['one', 'b']])
    EventBus.bus.$emit('late-one', 'c')
    expect(heard).toHaveLength(3)
    EventBus.bus.$off('late-one')
    EventBus.bus.$off('late-two')
  })

  it('takes the key of a part that is still on its way, and asks again when fetching it failed', async () => {
    const { calledFor } = await import('../late')
    const load = vi.fn(async (): Promise<{ default: typeof Vue }> => { throw new Error('offline') })
    const wrapper = mount(calledFor(load, ['late-key'], { key: event => event.key === 'k' ? 'late-key' : null }), { mocks: { $store: settings() } })
    await flush()
    expect(load).toHaveBeenCalledOnce()
    const press = () => {
      const event = new KeyboardEvent('keydown', { key: 'k', cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(press()).toBe(true)
    expect(load).toHaveBeenCalledTimes(2)
    await flush()
    press()
    expect(load).toHaveBeenCalledTimes(3)
    wrapper.destroy()
    expect(press()).toBe(false)
  })

  it('a dialog with nothing to type into holds Enter and other keys until it is there, then lets them be (KAN-15204)', async () => {
    const { opened } = await import('../late')
    let arrive!: (part: { default: typeof Vue }) => void
    const Dialog = opened(() => new Promise<{ default: typeof Vue }>(resolve => { arrive = resolve }))
    const press = (key: string) => {
      const event = new KeyboardEvent('keydown', { key, cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    vi.useFakeTimers()
    try {
      const wrapper = mount({ render: h => h('div', [h(Dialog, { attrs: { value: true } })]) })
      expect(press('Enter')).toBe(true)
      expect(press('a')).toBe(true)
      arrive({ default: Vue.extend({ render: h => h('i') }) })
      // Arrived, and a part with no box is given half a second before the keys are let go.
      await vi.advanceTimersByTimeAsync(1000)
      expect(wrapper.find('i').exists()).toBe(true)
      expect(press('Enter')).toBe(false)
      wrapper.destroy()
    } finally { vi.useRealTimers() }
  })

  it('rows inside a menu that cannot be fetched are said and taken away, and asked for at the next opening (KAN-15204)', async () => {
    const { EventBus } = await import('@/eventBus')
    const { opened } = await import('../late')
    const said = vi.spyOn(EventBus, '$emit')
    const load = vi.fn(async (): Promise<{ default: typeof Vue }> => { throw new Error('offline') })
    const Rows = opened(load, { inline: true })
    const menu = mount({
      data: () => ({ rows: true }),
      render (h) {
        const self = this as unknown as { rows: boolean }
        return h('div', [h(Rows, { attrs: { value: self.rows }, on: { input: (value: boolean) => { self.rows = value } } })])
      }
    })
    await flush()
    expect(said).toHaveBeenCalledWith("Couldn't load this. Try again.", expect.anything())
    expect(menu.text()).toBe('')
    load.mockImplementationOnce(async () => ({ default: Vue.extend({ render: h => h('i') }) }))
    await menu.setData({ rows: true })
    await flush()
    expect(load).toHaveBeenCalledTimes(2)
    expect(menu.find('i').exists()).toBe(true)
    said.mockRestore()
    menu.destroy()
  })

  it('what was called for a part still on its way is given up by a stop press: nothing opens when it arrives (KAN-15204)', async () => {
    const { EventBus } = await import('@/eventBus')
    const { noteStopPressed } = await import('@/services/print-start/interrupt')
    const { calledFor } = await import('../late')
    const heard: string[] = []
    let arrive!: (part: { default: typeof Vue }) => void
    const load = () => new Promise<{ default: typeof Vue }>(resolve => { arrive = resolve })
    const Part = Vue.extend({
      created () { EventBus.bus.$on('late-stopped', () => heard.push('opened')) },
      render: h => h('i')
    })
    const wrapper = mount(calledFor(load, ['late-stopped']), { mocks: { $store: settings() } })
    EventBus.bus.$emit('late-stopped')
    noteStopPressed()
    await flush()
    arrive({ default: Part })
    await flush()
    expect(heard).toEqual([])
    // A press after the stop is heard as usual.
    EventBus.bus.$emit('late-stopped')
    expect(heard).toEqual(['opened'])
    EventBus.bus.$off('late-stopped')
    wrapper.destroy()
  })

  it('a dialog still on its way is closed by a stop press: it is not open when it arrives (KAN-15204)', async () => {
    const { noteStopPressed } = await import('@/services/print-start/interrupt')
    const { opened } = await import('../late')
    let arrive!: (part: { default: typeof Vue }) => void
    const Dialog = opened(() => new Promise<{ default: typeof Vue }>(resolve => { arrive = resolve }))
    const page = mount({
      data: () => ({ open: true }),
      render (h) {
        const self = this as unknown as { open: boolean }
        return h('div', [h(Dialog, { attrs: { value: self.open }, on: { input: (value: boolean) => { self.open = value } } })])
      }
    })
    noteStopPressed()
    await flush()
    expect((page.vm as unknown as { open: boolean }).open).toBe(false)
    arrive({
      default: Vue.extend({
        props: { value: Boolean },
        render (h) { return (this as unknown as { value: boolean }).value ? h('i') : h() }
      })
    })
    await flush()
    expect(page.find('i').exists()).toBe(false)
    page.destroy()
  })

  it('no late part keeps the name of its file in common, layout or ui: the auto-import would fetch it at once', () => {
    const found: string[] = []
    const look = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const at = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          if (entry.name !== '__tests__' && entry.name !== 'accounts') look(at)
        } else if (entry.name.endsWith('.vue')) {
          for (const [, name, file] of readFileSync(at, 'utf8').matchAll(/^\s+(\w+): (?:\w+\()?\(\) => import\('([^']+)'\)/gm)) {
            const target = file.startsWith('@/') ? path.join(SRC, file.slice(2)) : path.resolve(path.dirname(at), file)
            if (/components\/(?:common|layout|ui)\//.test(target.replace(/\\/g, '/')) && path.basename(target, '.vue') === name) found.push(`${path.relative(SRC, at).replace(/\\/g, '/')}: ${name}`)
          }
        }
      }
    }
    look(SRC)
    // The same for those that come by their name (late-parts.ts).
    const files = new Map([...readFileSync(path.join(SRC, 'components/layout/late-parts.ts'), 'utf8').matchAll(/as (\w+) \} from '([^']+)'/g)].map(([, name, file]) => [name, file]))
    expect(files.size).toBeGreaterThan(2)
    for (const [, name, part] of readFileSync(path.join(SRC, 'App.vue'), 'utf8').matchAll(/^\s+(\w+): (?:calledFor\()?part\('(\w+)'\)/gm)) {
      if (name === part && /components\/(?:common|layout|ui)\//.test(files.get(part)!)) found.push(`App.vue: ${name}`)
    }
    // In the first file on purpose, whatever their registration says: the banners about the connection, and a dialog that
    // is there for every question anyway.
    expect(found.sort()).toEqual([
      'App.vue: BluetoothFallbackBanner',
      'App.vue: LinkOfferBanner',
      'App.vue: SecureAddressBanner',
      'components/printers/HomeCard.vue: M3Dialog'
    ])
  })
})
