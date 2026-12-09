import Vue from 'vue'
import '@/scss/muon3d.scss'
import ShareSheet from '@/components/share/ShareSheet.vue'
import AccountNeededSheet from '@/components/share/AccountNeededSheet.vue'
import LockedPrinterCard from '@/components/share/LockedPrinterCard.vue'

const q = new URLSearchParams(location.search)
document.documentElement.dataset.muonTheme = q.get('theme') === 'dark' ? 'dark' : 'light'
localStorage.setItem('muon.cloud.url', location.origin)
localStorage.setItem('muon.cloud.token', 'x')
const now = Math.floor(Date.now() / 1000)
const person = (id: string, name: string, role: string) => ({ id, printer_id: 'p1', email: `${name.split(' ')[0].toLowerCase()}@example.com`, name, role, ends_at: null, created_at: now })
const fixtures: Record<string, unknown> = {
  shares: { shares: [person('1', 'Alex Example', 'manager'), person('2', 'Sam Example', 'operator'), person('3', 'Priya Example', 'viewer'), person('4', 'Lee Example', 'operator')] },
  invites: { invites: [{ id: 'i1', printer_id: 'p1', email: 'workshop@example.com', role: 'operator', ends_at: null, created_at: now - 2 * 86400 }] },
  links: { links: [] }
}
window.fetch = (async (url: string) => new Response(JSON.stringify(fixtures[String(url).split('/').pop()!] ?? {}), { status: 200 })) as typeof fetch
const view = q.get('view') ?? 'share'
new Vue({
  render: h => view === 'share'
    ? h(ShareSheet, { props: { value: true, printerId: 'p1', printerName: 'Workshop M1', owner: { name: 'Jack E', email: 'jack@example.com' } } })
    : view === 'account'
      ? h(AccountNeededSheet, { props: { value: true, printerName: 'Workshop M1', route: 'Wi-Fi · this network' } })
      : h('div', { style: 'width:300px;padding:30px' }, [h(LockedPrinterCard, { props: { name: 'Studio M1', printerKey: 'x' } })])
}).$mount('#app')
