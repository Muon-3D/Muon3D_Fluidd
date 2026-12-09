<template>
  <printer-connection-page
    :name="source ? source.name : 'this printer'"
    :facts="source ? source.facts : null"
    :shared-by="source ? source.sharedBy : undefined"
    :settings-to="settingsTo"
    @action="onAction"
    @prefer="onPrefer"
  />
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import PrinterConnectionPage from '@/components/connection/PrinterConnectionPage.vue'
import { connectionSourceFor, type ConnectionSource } from '@/components/connection/connection-source'
import type { ConnMode } from '@/components/connection/connection-rows'

/**
 * Settings › Printers › name › Connection (KAN-9362), at /<printer>/connection
 * like the other printer pages. A thin route view: it asks the connection
 * source for the printer's facts and hands them to the page.
 */
@Component({ components: { PrinterConnectionPage } })
export default class PrinterConnection extends Vue {
  get slug (): string {
    return String(this.$route.params.printer ?? '')
  }

  get source (): ConnectionSource | null {
    return connectionSourceFor(this.slug)
  }

  get settingsTo (): string {
    return `/${this.slug}/settings`
  }

  onAction ({ route, kind }: { route: 'lan' | 'cloud' | 'ble', kind: 'connect' | 'sign-in' | 'link' | 'pair' }) {
    this.source?.onAction?.(route, kind)
  }

  onPrefer (mode: ConnMode) {
    this.source?.onPrefer?.(mode)
  }
}
</script>
