<template>
  <div
    class="design-view"
    data-tid="design-view"
  >
    <h1 class="d-sr-only">
      Design
    </h1>
    <div
      v-if="waitingForSignIn"
      class="design-view__notice"
      role="status"
      data-tid="design-sign-in"
    >
      <span>Sign in to open that item from your Library.</span>
      <button
        type="button"
        class="cbtn cbtn--primary"
        @click="accountDialog = true"
      >
        Sign in
      </button>
    </div>
    <p
      v-if="problem"
      class="design-view__notice"
      role="alert"
      data-tid="design-problem"
    >
      {{ problem }}
    </p>
    <iframe
      v-if="url && present !== 'absent'"
      v-show="present === 'present'"
      ref="frame"
      class="design-view__frame"
      title="Muon3D Design"
      allow="clipboard-write; fullscreen"
      referrerpolicy="no-referrer"
      :sandbox="sandbox"
    />
    <p
      v-else
      class="design-view__notice"
      data-tid="design-missing"
    >
      Muon3D Design isn't available here.
    </p>
    <cloud-account-dialog
      v-if="accountDialog"
      v-model="accountDialog"
    />
  </div>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import CloudAccountDialog from '@/components/muon-cloud/CloudAccountDialog.vue'
import { configuredDesignUrl, designPresence, probeDesign } from '@/services/design-bridge/designUrl'
import { startDesignHost } from '@/services/design-bridge/host'
import { readDesignOpen } from '@/services/design-bridge/intent'
import { createFluiddLibrary, showsPromiseWords, slicerLibraryStatus } from '@/services/slicer-bridge/library'
import { readLook } from '@/services/slicer-bridge/look'
import type { BridgeHost } from '@/services/slicer-bridge/vendor/printer-client/bridge/host'
import { libraryStatus, refreshLibrary, watchLibraryAccount } from '@/services/library/store'
import { LIBRARY_URL } from '@/services/suite/products'

/** How long Design may take to say hello before the person is told an item could not be handed over. */
const WELCOME_TRIES = 60
const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-downloads allow-modals allow-popups allow-popups-to-escape-sandbox'

/**
 * Muon3D Design in a frame (route /design). ?library=<id>&version=<n> opens
 * that item: once Design has said hello it is sent library.open, and the
 * address drops the query so a reload does not reopen it over later edits.
 */
@Component({ components: { CloudAccountDialog } })
export default class Design extends Vue {
  host: BridgeHost | null = null
  closed = false
  accountDialog = false
  problem = ''
  timer = 0

  get url (): URL | null {
    return configuredDesignUrl()
  }

  get present () {
    return designPresence.state
  }

  get sandbox (): string | undefined {
    const url = this.url
    return url && url.origin !== window.location.origin ? SANDBOX : undefined
  }

  get waitingForSignIn (): boolean {
    return !!this.$route.query.library && !libraryStatus().signedIn
  }

  async mounted () {
    watchLibraryAccount()
    refreshLibrary().catch(() => {})
    if (!await probeDesign(this.url) || this.closed) return
    await this.$nextTick()
    this.start()
  }

  start () {
    const url = this.url
    const frame = this.$refs.frame as HTMLIFrameElement | undefined
    if (!url || !frame || this.host) return
    const theme = this.$vuetify.theme.dark ? 'dark' : 'light'
    this.host = startDesignHost({
      frame,
      designUrl: url,
      theme,
      look: readLook((document.querySelector('.v-application') as HTMLElement | null) ?? document.documentElement, theme),
      library: createFluiddLibrary({ showsWords: () => showsPromiseWords(this.host?.clientFeatures), browse: () => { window.open(LIBRARY_URL, '_blank', 'noopener,noreferrer') } }),
      hostVersion: String(import.meta.env.VERSION ?? '')
    })
    this.$watch(() => JSON.stringify(libraryStatus()), () => {
      this.host?.libraryStatus(slicerLibraryStatus(showsPromiseWords(this.host.clientFeatures)))
      this.open()
    })
    this.$watch(() => this.$route.fullPath, () => this.open())
    this.waitForWelcome()
  }

  waitForWelcome (tries = WELCOME_TRIES) {
    if (this.closed || !this.host) return
    if (this.host.clientFeatures.length) {
      this.open()
      return
    }
    if (tries <= 0) {
      if (this.$route.query.library) this.problem = 'Design did not answer, so the item was not opened. Reload to try again.'
      return
    }
    this.timer = window.setTimeout(() => this.waitForWelcome(tries - 1), 250)
  }

  open () {
    const host = this.host
    if (!host?.connected || !host.clientFeatures.length || this.$route.query.library === undefined) return
    const intent = readDesignOpen(this.$route.query)
    if (!intent) {
      this.problem = 'That link does not name a Library item.'
    } else if (!host.clientFeatures.includes('library.source')) {
      this.problem = 'This Design can\'t open items from your Library yet.'
    } else {
      // Kept in the address until somebody is signed in.
      if (!libraryStatus().signedIn) return
      this.problem = ''
      host.libraryOpen(intent)
    }
    const query = { ...this.$route.query }
    delete query.library
    delete query.version
    this.$router.replace({ query }).catch(() => {})
  }

  beforeDestroy () {
    this.closed = true
    window.clearTimeout(this.timer)
    this.host?.close()
    this.host = null
  }
}
</script>

<style lang="scss" scoped>
  .design-view {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
  }

  .design-view__frame {
    flex: 1 1 auto;
    width: 100%;
    min-height: 0;
    border: 0;
  }

  .design-view__notice {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--m3d-space-2);
    margin: 0;
    padding: var(--m3d-space-3);
    color: var(--m3d-text-muted);
  }
</style>
