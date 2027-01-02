<template>
  <div>
    <div
      v-if="offered"
      class="link-offer"
      role="status"
      aria-live="polite"
      data-tid="link-offer"
    >
      <div class="link-offer__text">
        <strong>Link this printer to your account</strong>
        <span>Optional. You can reach it from anywhere you are signed in.</span>
      </div>
      <span class="link-offer__actions">
        <app-btn
          small
          color="primary"
          data-tid="link-offer-link"
          @click="linkIt"
        >
          Link
        </app-btn>
        <app-btn
          small
          text
          data-tid="link-offer-later"
          @click="notNow"
        >
          Not now
        </app-btn>
      </span>
    </div>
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
import { showStopWhen } from '@/services/control/loading-page'
import { Component, Mixins } from 'vue-property-decorator'
import PrinterEntriesMixin from '@/mixins/printer-entries'
import LinkPrinterDialog from '@/components/muon-cloud/LinkPrinterDialog.vue'
import { discoveryState } from '@/services/muon-cloud/discovery'
import type { DirectoryEntry, LinkedTo } from '@/services/muon-cloud/directory'
import { dismissLinkOffer, linkOfferDismissed, shouldOfferLink } from '@/services/muon-cloud/link-offer'

/**
 * After a local connect to a printer that is linked to no account, while signed in: one dismissible line offering
 * to link it (I-879). It never blocks the connection or the page.
 */
@Component({ components: { LinkPrinterDialog } })
export default class LinkOfferBanner extends Mixins(PrinterEntriesMixin) {
  created () {
    showStopWhen(() => this.offered || this.linkDialog)
  }

  /** Counts "Not now" presses, so the line re-reads the browser's stored choice. */
  dismissals = 0

  /** The printer Control is connected to locally now. */
  get live (): DirectoryEntry | undefined {
    return [...this.directory.local, ...this.directory.cloud].find(e => e.active === 'local')
  }

  get printerId (): string | null {
    return this.live?.endpointId ?? this.live?.cloud?.id ?? null
  }

  /** The printer's own word, else the service's list saying explicitly that no account has it. */
  get linkedTo (): LinkedTo {
    const e = this.live
    if (!e) return 'unknown'
    if (e.linkedTo !== 'unknown') return e.linkedTo
    const id = this.printerId?.toLowerCase()
    return discoveryState.cloud.some(c => c.printerId.toLowerCase() === id && c.linked === false) ? 'none' : 'unknown'
  }

  get offered (): boolean {
    // Read the counter so this getter re-runs after "Not now" (localStorage is not reactive).
    if (this.dismissals < 0) return false
    const e = this.live
    if (!e) return false
    return shouldOfferLink(
      { id: this.printerId, linkedTo: this.linkedTo, connectedLocally: true },
      { signedIn: !!this.account, dismissed: linkOfferDismissed(this.printerId) }
    )
  }

  linkIt () {
    if (this.live) this.link(this.live)
  }

  notNow () {
    if (this.printerId) dismissLinkOffer(this.printerId)
    this.dismissals++
  }
}
</script>

<style lang="scss" scoped>
  .link-offer {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 0 0 16px;
    padding: 10px 16px;
    border-radius: 16px;
    color: var(--m3d-text);
    background: var(--m3d-surface);
  }

  .link-offer__text {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    gap: 2px 10px;
    min-width: 0;
    font-size: 14px;

    span {
      color: var(--m3d-text-muted);
    }
  }

  .link-offer__actions {
    display: flex;
    flex: none;
    gap: 8px;
  }
</style>
