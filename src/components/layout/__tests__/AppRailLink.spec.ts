import { describe, expect, it } from 'vitest'
import Vue from 'vue'
import VueRouter from 'vue-router'
import Vuetify from 'vuetify/lib'
import AppRailLink from '../AppRailLink.vue'

Vue.use(Vuetify)
Vue.use(VueRouter)

describe('a rail link', () => {
  it('stays when it stops leading out of Control (Design, once it may be framed)', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const props = Vue.observable({ href: 'https://design.muon3d.com/' as string | undefined })
    const rail = new Vue({
      router: new VueRouter(),
      vuetify: new Vuetify(),
      render: h => h('nav', [h(AppRailLink, { props: { to: '/design', icon: 'design', label: 'Design', href: props.href } })])
    }).$mount(host)
    const links = () => [...rail.$el.querySelectorAll('a')].map(a => a.getAttribute('href'))
    expect(links()).toEqual(['https://design.muon3d.com/'])

    props.href = undefined
    await Vue.nextTick()
    expect(links()).toEqual(['#/design'])
    expect(rail.$el.querySelector('a')!.hasAttribute('target')).toBe(false)

    rail.$destroy()
    document.body.replaceChildren()
  })
})
