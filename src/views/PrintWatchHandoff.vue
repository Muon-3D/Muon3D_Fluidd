<template>
  <main
    class="print-watch-handoff"
    aria-label="Open printer in Control"
  >
    <p role="status">
      {{ message }}
    </p>
    <router-link
      v-if="validPrinter && !accountId"
      class="cbtn cbtn--primary"
      :to="{ name: 'Sign in', query: { returnTo: $route.fullPath } }"
    >
      Sign in to find this printer
    </router-link>
    <router-link
      v-else
      to="/"
      class="cbtn"
    >
      Printers
    </router-link>
  </main>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import { cloudState, refreshPrinters } from '@/services/muon-cloud/state'
import { knownPrinters } from '@/services/printer-pages'
import { findWatchTarget, readWatchLibrary, readWatchPrinter, watchControlPath } from '@/services/control/print-watch'

@Component
export default class PrintWatchHandoff extends Vue {
  message = 'Opening the printer…'
  private lookup = 0

  get accountId (): string | null { return cloudState.account?.id ?? null }
  get validPrinter (): string | null { return readWatchPrinter(this.$route.query.printer) }

  mounted () { this.open().catch(() => {}) }

  @Watch('accountId')
  @Watch('$route.fullPath')
  async open () {
    const lookup = ++this.lookup
    const id = this.validPrinter
    if (!id) {
      this.message = 'This print link does not name a valid printer.'
      return
    }
    const current = this.accountId
    this.message = 'Opening the printer…'
    if (current) await refreshPrinters()
    if (lookup !== this.lookup || current !== this.accountId) return
    const target = findWatchTarget(id, knownPrinters())
    const path = target && watchControlPath(target.slug, readWatchLibrary(this.$route.query))
    if (path) {
      await this.$router.replace(path).catch(() => {})
    } else {
      this.message = current ? 'This printer is unavailable to your account.' : 'Sign in to open this account printer.'
    }
  }

  beforeDestroy () { this.lookup++ }
}
</script>

<style scoped>
.print-watch-handoff {
  display: grid;
  justify-items: start;
  gap: var(--m3d-space-3);
  padding: var(--m3d-space-5);
}
</style>
