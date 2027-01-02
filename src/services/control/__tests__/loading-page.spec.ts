import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Vue, { nextTick } from 'vue'
import SetupLine from '@/components/muon-setup/SetupLine.vue'
import DeletionBanner from '@/components/account/DeletionBanner.vue'
import SecureAddressBanner from '@/components/layout/SecureAddressBanner.vue'
import BluetoothFallbackBanner from '@/components/layout/BluetoothFallbackBanner.vue'
import LinkOfferBanner from '@/components/layout/LinkOfferBanner.vue'
import RecoveryBanner from '@/components/layout/RecoveryBanner.vue'
import ConnectionBanner from '@/components/layout/ConnectionBanner.vue'
import UpdateBanner from '@/components/updates/UpdateBanner.vue'
import RegisterServiceWorker from '@/components/common/RegisterServiceWorker.vue'
import UploadProgress from '@/components/jobs/UploadProgress.vue'
import { showStop, stopHidden, watchLoadingPage } from '../loading-page'

vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))

const wrappers: Array<{ destroy: () => void }> = []
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.destroy()
  vi.restoreAllMocks()
})

async function loading (content = '') {
  const app = mount(Vue.extend({
    data: () => ({ printerFrame: true, blankedForLanguage: false }),
    created () {
      watchLoadingPage(this, () => ({ slug: 'oak', loading: true, setup: false }))
    },
    template: `<div>
      <header><button>Account</button></header>
      <nav><a href="/">Printers</a></nav>
      <main class="muon-main">
        <header class="app-page-header"><button>Menu</button><a href="/diagnostics">Charts</a></header>
        <div class="conn-screen__card"><button>Try again</button></div>
        <div class="printer-opening"><a href="/">Choose another printer</a></div>
        ${content}
      </main>
      <footer><a href="/licences">Licences</a></footer>
    </div>`
  }), { attachTo: document.body })
  wrappers.push(app)
  await nextTick()
  return { root: app.element, main: app.get('main').element }
}

// Render the real templates with a pending choice, without starting any connection or account work.
const banners = [
  { component: SetupLine, state: { shows: true, page: '/setup', words: 'Finish setup' } },
  { component: DeletionBanner, state: { busy: false, day: 'Monday', error: '', keep () {} } },
  { component: SecureAddressBanner, state: { origin: 'https://oak.local', dismissed: false, go () {}, stay () {} } },
  { component: BluetoothFallbackBanner, state: { reason: '', remakingSheet: null, droppedSheet: null, lostSheet: { choices: [{ id: 'local', label: 'Local' }] } } },
  { component: LinkOfferBanner, state: { offered: true, linkDialog: false, linkIt () {}, notNow () {} } },
  { component: RecoveryBanner, state: { visible: true, isDanger: true, isSpinning: false, phase: 'held', text: 'Stopped', showViewerNote: false, showRestartButton: true, busy: false, buttonLabel: 'Restart', onRestart () {} } },
  { component: ConnectionBanner, state: { kind: 'offline', reporting: false, title: 'Offline', detail: '', trying: false, tryNow () {} } },
  { component: UpdateBanner, state: { to: '/updating', percent: null, text: 'Updating', stale: false } },
  { component: RegisterServiceWorker, state: { needRefresh: true, newVersion: true, place: null, updateServiceWorker () {} } },
  { component: UploadProgress, state: { uploads: [{ filepath: 'part', percent: 1 }], remaining () {} } }
]

describe('choices during a printer load', () => {
  for (const { component, state } of banners) {
    it(`reveals Stop with ${component.name}`, async () => {
      const { main } = await loading()
      expect(stopHidden.value).toBe(true)
      const { render, staticRenderFns } = (component as any).options
      const banner = mount({
        render, staticRenderFns, data: () => state
      }, {
        mocks: { $t: (key: string) => key, $filters: { getReadableFileSizeString: String } },
        stubs: {
          RouterLink: { template: '<a href="/"><slot /></a>' },
          AppBtn: { template: '<button><slot /></button>' },
          FrameIcon: true
        }
      })
      wrappers.push(banner)
      main.appendChild(banner.element)
      await Promise.resolve()
      expect(stopHidden.value).toBe(false)
    })
  }

  it('finds a choice already present on the first render', async () => {
    await loading('<button>Keep</button>')
    expect(stopHidden.value).toBe(false)
  })

  it('ignores ordinary page controls until a new component offers a choice, then disconnects', async () => {
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect')
    const { main } = await loading()
    const question = mount({ template: '<section><span role="button">Continue</span></section>' })
    wrappers.push(question)
    expect(stopHidden.value).toBe(true)
    expect(disconnect).not.toHaveBeenCalled()
    main.appendChild(question.element)
    await Promise.resolve()
    expect(stopHidden.value).toBe(false)
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('responds to a CSS class making a control visible', async () => {
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = '.waiting { display: none }'
    try {
      const { main } = await loading('<div class="waiting"><button>Go</button></div>')
      expect(stopHidden.value).toBe(true)
      main.lastElementChild!.classList.remove('waiting')
      await Promise.resolve()
      expect(stopHidden.value).toBe(false)
    } finally {
      style.remove()
    }
  })

  it('disconnects when the page becomes ready independently', async () => {
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect')
    await loading()
    showStop()
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('notices a dialog opening outside main', async () => {
    const { root } = await loading()
    const dialog = root.appendChild(document.createElement('div'))
    dialog.className = 'v-dialog__content'
    await Promise.resolve()
    expect(stopHidden.value).toBe(true)
    dialog.classList.add('v-dialog__content--active')
    await Promise.resolve()
    expect(stopHidden.value).toBe(false)
  })

  it('notices a menu opening outside main, and no hint', async () => {
    const { root } = await loading()
    const box = root.appendChild(document.createElement('div'))
    box.className = 'v-tooltip__content menuable__content__active'
    await Promise.resolve()
    expect(stopHidden.value).toBe(true)
    box.className = 'v-menu__content menuable__content__active'
    await Promise.resolve()
    expect(stopHidden.value).toBe(false)
  })

  it.each([
    ['<section hidden><button>Go</button></section>', 'hidden'],
    ['<input disabled>', 'disabled'],
    ['<div inert><a href="/">Go</a></div>', 'inert'],
    ['<div style="display:none"><button>Go</button></div>', 'style'],
    ['<div style="visibility:hidden"><button>Go</button></div>', 'style'],
    ['<input type="hidden">', 'type'],
    ['<button aria-disabled="true">Go</button>', 'aria-disabled']
  ])('waits until %s can be pressed', async (html, attribute) => {
    const { main } = await loading(html)
    expect(stopHidden.value).toBe(true)
    main.lastElementChild!.removeAttribute(attribute)
    await Promise.resolve()
    expect(stopHidden.value).toBe(false)
  })
})
