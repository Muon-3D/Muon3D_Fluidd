<template>
  <div
    v-if="intent.open || (intent.centre && account)"
    data-tid="share-host"
  >
    <sharing-centre
      v-if="intent.centre && account"
      @manage="manage"
      @close="closeCentre"
    />
    <account-needed-sheet
      v-if="intent.open && !account"
      :value="!dialogMounted"
      :printer-name="printerName"
      @input="onNeededInput"
      @sign-in="ask('sign-in')"
      @create-account="ask('sign-up')"
    />
    <share-sheet
      v-else-if="intent.open && (target || namedPrinterUnavailable)"
      :key="target ? target.id : printerName"
      :value="true"
      :printer-id="target ? target.id : ''"
      :printer-name="printerName"
      :owner="target ? owner : null"
      @input="close"
    />
    <cloud-account-dialog
      v-if="dialogMounted"
      :value="dialog"
      :initial-mode="mode"
      @input="onDialogInput"
    />
  </div>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import AccountNeededSheet from './AccountNeededSheet.vue'
import ShareSheet from './ShareSheet.vue'
import CloudAccountDialog from '@/components/muon-cloud/CloudAccountDialog.vue'
import { cloudState } from '@/services/muon-cloud/state'
import type { CloudPrinter } from '@/services/muon-cloud/api'
import { closeShare, closeSharingCentre, openShare, printerFromQuery, shareIntent } from '@/services/share/share-intent'
import { entryAt } from '@/store/config/entry-at'
import type { InstanceConfig } from '@/store/config/types'
import { EventBus } from '@/eventBus'

/**
 * Share printers, as storyboard 2.2, 2.7 and 2.20 draw it (KAN-9365/9366): signed out it is the
 * account-needed sheet; signed in it is the share sheet for one printer you own. Signing in from the
 * first sheet lands back on the second (2.7, "return to intent"). Mounted once, in the shell.
 */
@Component({
  components: {
    AccountNeededSheet,
    ShareSheet,
    CloudAccountDialog,
    SharingCentre: () => import('./SharingCentre.vue')
  }
})
export default class ShareHost extends Vue {
  readonly intent = shareIntent
  /** The sign-in dialog is drawn closed first and then opened, so Vuetify's own open step moves focus into it (Escape then works). */
  dialogMounted = false
  dialog = false
  mode: 'sign-in' | 'sign-up' = 'sign-in'

  get account () { return cloudState.account }

  get owner (): { name?: string, email: string } | null {
    const a = this.account
    return a ? { name: a.name || undefined, email: a.email } : null
  }

  get instance (): InstanceConfig | undefined {
    const instances = (this.$store.getters['config/getInstances'] ?? []) as InstanceConfig[]
    return entryAt(instances, this.$store.state.config.apiUrl)
  }

  /** The printers you own (not the ones shared with you). */
  get owned (): CloudPrinter[] {
    return cloudState.printers.filter(p => !p.shared)
  }

  /** A specific Share request stays on that printer, even when it is unlinked. */
  get target (): CloudPrinter | null {
    const owned = this.owned
    const byId = (id?: string | null) => (id ? owned.find(p => p.id === id) : undefined)
    if (this.intent.printerId || this.intent.printerName) return byId(this.intent.printerId) ?? null
    return byId(this.instance?.endpointId) ?? byId(cloudState.activePrinterId) ?? owned[0] ?? null
  }

  get printerName (): string {
    return this.target?.name || this.intent.printerName || this.instance?.name || 'your printer'
  }

  get namedPrinterUnavailable (): boolean {
    return !!this.intent.printerName && !!cloudState.printersAsOf && !this.target
  }

  ask (mode: 'sign-in' | 'sign-up') {
    this.mode = mode
    this.dialogMounted = true
    this.$nextTick(() => { this.dialog = true })
  }

  onDialogInput (open: boolean) {
    this.dialog = open
    if (!open) this.dialogMounted = false
  }

  /** "Not now" or the X on the first sheet closes Share; the sign-in dialog taking over does not. */
  onNeededInput (open: boolean) {
    if (!open && !this.dialogMounted) this.close()
  }

  close () {
    closeShare()
  }

  closeCentre () {
    closeSharingCentre()
  }

  /** One printer's full sheet (levels, the link), from the centre. */
  manage (printer: CloudPrinter) {
    closeSharingCentre()
    openShare(printer.id, printer.name)
  }

  /** Signed out, or another account: the centre was the last one's. */
  @Watch('account.id')
  onAccountId () {
    closeSharingCentre()
  }

  @Watch('$route.query', { immediate: true })
  onQuery () {
    const query = this.$route?.query ?? {}
    if ('share' in query && !this.intent.open) openShare(printerFromQuery(query.share))
  }

  /** Signed in with no printer of your own: say so instead of drawing a sheet with nothing to share. */
  @Watch('intent.open', { immediate: true })
  @Watch('account')
  @Watch('owned')
  onNothing () {
    if (!this.intent.open || !this.account || this.target || this.intent.printerName) return
    // The list may still be loading right after sign-in: only a read that has landed counts.
    if (!cloudState.printersAsOf) return
    const text = this.intent.printerId ? 'This printer is unavailable to share.' : 'You have no printer of your own to share yet. Add one, then share it from here.'
    EventBus.bus.$emit('flashMessage', { text, type: 'primary', open: true, timeout: 8000 })
    this.close()
  }

  /** Closing drops the address's ask, so a reload doesn't open it again. */
  @Watch('intent.open')
  onOpen (open: boolean) {
    if (open || !this.$route || !('share' in this.$route.query)) return
    const rest = { ...this.$route.query }
    delete rest.share
    this.$router.replace({ path: this.$route.path, query: rest, hash: this.$route.hash }).catch(() => undefined)
  }
}
</script>
