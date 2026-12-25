<template>
  <div>
    <printer-connection-page
      :name="source ? source.name : 'this printer'"
      :facts="source ? source.facts : null"
      :shared-by="source ? source.sharedBy : undefined"
      :settings-to="settingsTo"
      @action="routeAction"
      @prefer="onPrefer"
    />
    <printer-route-problem
      v-if="routeProblem?.access"
      :problem="routeProblem"
      @sign-in="accountDialog = true"
    />
    <p
      v-else-if="notice || routeProblem"
      role="status"
    >
      {{ notice || routeProblem?.line }}
    </p>
    <cloud-account-dialog
      v-if="accountDialog"
      v-model="accountDialog"
      @signed-in="onSignedIn"
    />
    <link-printer-dialog
      v-if="linkDialog"
      v-model="linkDialog"
      :initial-printer-id="linkPrinterId"
      :expected-printer-id="linkExpectedId"
      :initial-host="linkHost"
    />
  </div>
</template>

<script lang="ts">
import { namesAnotherAccount } from '@/services/muon-cloud/just-unlinked'
import { settingsPrinter } from '@/services/settings/printer'
import { Component, Mixins, Watch } from 'vue-property-decorator'
import PrinterRouteProblem from '@/components/muon-cloud/PrinterRouteProblem.vue'
import PrinterEntriesMixin from '@/mixins/printer-entries'
import { connectedEndpointId } from '@/services/people-access/identity'
import { isActiveSlug } from '@/services/printer-pages'
import { activationState } from '@/services/muon-cloud/activate'
import { openUnderWay } from '@/services/muon-cloud/route-choice'
import { sessionGone } from '@/services/connection/view'
import { buildConnectionFacts } from '@/services/muon-cloud/connection-facts'
import CloudAccountDialog from '@/components/muon-cloud/CloudAccountDialog.vue'
import LinkPrinterDialog from '@/components/muon-cloud/LinkPrinterDialog.vue'
import PrinterConnectionPage from '@/components/connection/PrinterConnectionPage.vue'
import { connectionSourceFor, type ConnectionSource } from '@/components/connection/connection-source'
import type { ConnMode, ConnRoute, RowActionKind } from '@/components/connection/connection-rows'

/**
 * Settings › Printers › name › Connection (KAN-9362), at /<printer>/connection
 * like the other printer pages. A thin route view: it asks the connection
 * source for the printer's facts and hands them to the page.
 */
@Component({ components: { PrinterRouteProblem, PrinterConnectionPage, CloudAccountDialog, LinkPrinterDialog } })
export default class PrinterConnection extends Mixins(PrinterEntriesMixin) {
  get slug (): string {
    return String(this.$route.params.printer ?? '')
  }

  reportedId: string | null = null
  private readSeq = 0

  get printer () {
    return settingsPrinter(this.$store)
  }

  @Watch('slug')
  @Watch('printer')
  async readIdentity () {
    const { current } = this.printer
    const seq = ++this.readSeq
    this.reportedId = null
    if (!this.$store || !this.localLive || !isActiveSlug(this.slug)) return
    const id = await connectedEndpointId()
    if (current() && seq === this.readSeq) this.reportedId = id
  }

  mounted () {
    this.readIdentity()
  }

  get source (): ConnectionSource | null {
    const provided = connectionSourceFor(this.slug)
    if (provided || !this.$store || !isActiveSlug(this.slug)) return provided
    const { cloud, local, found } = this.directory
    const active = [...cloud, ...local, ...found].find(e => e.active)
    if (!active) return null
    if (active.active === 'local' && active.endpointId && this.reportedId && active.endpointId.toLowerCase() !== this.reportedId) return null
    const entry = active.active === 'local' && this.reportedId ? { ...active, endpointId: this.reportedId } : active
    const facts = buildConnectionFacts(entry, { signedIn: !!this.account, attempt: this.openingRoute ?? undefined })
    const identified = !!(entry.endpointId || entry.cloud?.id)
    return {
      name: entry.name,
      facts: {
        ...facts,
        sessionDown: sessionGone(this.$store.state.socket, !!this.$store.getters['auth/getAuthenticated']),
        underWay: !!this.busyKey || openUnderWay() || !!activationState.switching,
        linkedElsewhere: namesAnotherAccount(entry),
        canPair: identified,
        canPrefer: identified,
        bleScan: this.pairingCardKey === entry.key ? { state: 'pairing' } : facts.bleScan
      },
      onAction: (route, kind) => {
        if (kind === 'sign-in') this.accountDialog = true
        else this.onAction(entry, kind === 'link' ? 'link' : kind === 'pair' ? 'pair-ble-once' : `connect-${route}-once`)
      },
      onPrefer: mode => this.preferCardRoute(entry, mode)
    }
  }

  get settingsTo (): string {
    return `/${this.slug}/settings`
  }

  routeAction ({ route, kind }: { route: ConnRoute, kind: RowActionKind }) {
    this.source?.onAction?.(route, kind)
  }

  onPrefer (mode: ConnMode) {
    this.source?.onPrefer?.(mode)
  }
}
</script>
