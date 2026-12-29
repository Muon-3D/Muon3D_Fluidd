import { describe, expect, it } from 'vitest'
import Vue from 'vue'
import VueRouter from 'vue-router'
import Vuetify from 'vuetify'
import { mount } from '@vue/test-utils'
import AppRailLink from '../AppRailLink.vue'

Vue.use(Vuetify)
Vue.use(VueRouter)

// KAN-14840: an entry can start as a link out of Control and become a page inside it (or the other way round).
describe('AppRailLink', () => {
  const show = (href?: string) => {
    const host = document.createElement('div')
    document.body.append(host)
    const wrapper = mount({
      components: { AppRailLink },
      data: () => ({ href }),
      template: '<nav><app-rail-link to="/m1/design" :href="href" icon="design" label="Design" /></nav>'
    }, { attachTo: host, vuetify: new Vuetify(), router: new VueRouter({ mode: 'history' }), stubs: { FrameIcon: true } })
    return { wrapper, links: () => [...document.querySelectorAll<HTMLAnchorElement>('nav a')] }
  }

  it.each([
    ['outside to inside', 'https://design.example/', undefined, '/m1/design', null],
    ['inside to outside', undefined, 'https://design.example/', 'https://design.example/', '_blank']
  ])('stays in the menu when it changes from %s', async (_name, before, after, address, target) => {
    const { wrapper, links } = show(before)
    await Vue.nextTick()
    expect(links()).toHaveLength(1)
    await wrapper.setData({ href: after })
    await Vue.nextTick()
    expect(links()).toHaveLength(1)
    expect(links()[0].getAttribute('href')).toBe(address)
    expect(links()[0].getAttribute('target')).toBe(target)
    wrapper.destroy()
    expect(links()).toHaveLength(0)
  })
})
