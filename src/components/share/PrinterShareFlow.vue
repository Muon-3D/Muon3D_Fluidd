<template>
  <div class="pshare">
    <account-needed-sheet
      v-model="needOpen"
      :printer-name="pending ? pending.name : ''"
      @sign-in="signIn"
      @create-account="signIn"
      @not-now="notNow"
    />
    <share-sheet
      v-model="sheetOpen"
      :printer-id="printerId"
      :printer-name="printerName"
      :owner="owner"
      :can-manage="canManage"
    />
    <div
      class="pshare__toast"
      :class="{ 'pshare__toast--phone': $vuetify.breakpoint.xsOnly, 'pshare__toast--empty': !toast }"
      role="status"
      data-tid="share-toast"
    >
      {{ toast }}
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import ShareSheet from './ShareSheet.vue'
import AccountNeededSheet from './AccountNeededSheet.vue'
import type { Directory, DirectoryEntry } from '@/services/muon-cloud/directory'
import { clearShareIntent, peekShareIntent, saveShareIntent, takeShareIntent } from '@/services/sharing/intent'
import { entryForIntent, shareStepFor, signedInAsText, TOAST_MS } from '@/services/sharing/flow'

/**
 * Share from the printers list (storyboard 2.7, KAN-9484). The page calls
 * `start(entry)` when Share is chosen on a card or row. Signed out, the
 * account-needed sheet keeps the choice (`services/sharing/intent`) and asks the
 * page to sign in (`sign-in`); once the account is there, the share drawer
 * reopens on the same printer and a "Signed in as" strip says who. Signed in,
 * the drawer opens straight away. All reading and writing goes through
 * `services/sharing/api`, so a route the console lacks is hidden, not an error.
 */
@Component({ components: { ShareSheet, AccountNeededSheet } })
export default class PrinterShareFlow extends Vue {
  @Prop({ type: Object, default: null }) readonly account!: { id: string, name?: string, email: string } | null
  @Prop({ type: Object, required: true }) readonly directory!: Directory

  needOpen = false
  sheetOpen = false
  pending: { key: string, name: string } | null = null
  printerId = ''
  printerName = ''
  canManage = false
  toast = ''
  private timer: ReturnType<typeof setTimeout> | undefined
  private waiting: ReturnType<typeof setTimeout> | undefined

  get owner () { return this.account ? { name: this.account.name, email: this.account.email } : null }
  get entries (): DirectoryEntry[] { return [...this.directory.cloud, ...this.directory.local, ...this.directory.found] }

  start (entry: DirectoryEntry) {
    const step = shareStepFor(entry, !!this.account)
    if (step.kind === 'account-needed') {
      this.pending = { key: step.printerKey, name: step.name }
      this.needOpen = true
    } else if (step.kind === 'sheet') {
      this.open(step.printerId, step.name, step.canManage)
    } else {
      this.say(`Link ${step.name} to your account first, then you can share it.`, 4000)
    }
  }

  open (id: string, name: string, canManage: boolean) {
    this.printerId = id
    this.printerName = name
    this.canManage = canManage
    this.sheetOpen = true
  }

  signIn () {
    if (this.pending) saveShareIntent(this.pending.key, this.pending.name)
    this.needOpen = false
    this.$emit('sign-in')
  }

  notNow () {
    clearShareIntent()
    this.pending = null
  }

  say (text: string, ms: number = TOAST_MS) {
    this.toast = text
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { this.toast = '' }, ms)
  }

  /**
   * Back from sign-in: the account is here, so the kept choice is used once. The
   * account's printers load a moment after the account, so the choice waits for its
   * printer to appear; if it never does (it is not on this account) it gives up with
   * a plain note after a few seconds.
   */
  /** The kept choice is dropped for good: sign-in cancelled, or the account went away. */
  cancelIntent () {
    clearShareIntent()
    clearTimeout(this.waiting)
    this.waiting = undefined
    this.pending = null
  }

  @Watch('account', { immediate: true })
  onAccount (now: unknown, before?: unknown) {
    // Signed out while waiting: the next account on this browser must not inherit the choice.
    if (before && !now) this.cancelIntent()
    this.resume()
  }

  /** The printers load after the account; only a choice still waiting for its printer cares. */
  @Watch('entries')
  onEntries () {
    if (this.waiting) this.resume()
  }

  resume (giveUp = false) {
    if (!this.account || this.sheetOpen) return
    const intent = peekShareIntent()
    if (!intent) return
    const entry = entryForIntent(this.entries, intent.printerKey, intent.name)
    const step = entry ? shareStepFor(entry, true) : null
    if (step?.kind !== 'sheet' && !giveUp) {
      if (!this.waiting) this.waiting = setTimeout(() => { this.waiting = undefined; this.resume(true) }, GIVE_UP_MS)
      return
    }
    clearTimeout(this.waiting)
    this.waiting = undefined
    takeShareIntent()
    this.say(signedInAsText(this.account))
    if (step?.kind === 'sheet') this.open(step.printerId, step.name, step.canManage)
    else setTimeout(() => this.say(`Link ${intent.name} to your account first, then you can share it.`, 4000), TOAST_MS)
  }

  /** The drawer and strip belong above the whole app, as Vuetify's own dialogs do: inside the page they sit under the top bar. */
  mounted () {
    const app = document.querySelector('[data-app]')
    if (app && this.$el.parentNode !== app) app.appendChild(this.$el)
  }

  beforeDestroy () {
    this.$el.parentNode?.removeChild(this.$el)
    clearTimeout(this.timer)
    clearTimeout(this.waiting)
  }
}

const GIVE_UP_MS = 6000
</script>

<style lang="scss" scoped>
  .pshare__toast {
    position: fixed;
    z-index: 310;
    top: calc(var(--m3d-header-h, 64px) + 8px);
    left: 50%;
    padding: 8px 16px;
    transform: translateX(-50%);
    border-radius: var(--m3d-radius-md);
    background: var(--m3d-surface);
    color: var(--m3d-text);
    font-weight: 600;
    box-shadow: 0 6px 24px rgb(0 0 0 / 30%);
    animation: pshare-lift 1.2s ease-out;
  }

  .pshare__toast--phone { top: 64px; }

  /* Always in the page so a screen reader announces its text; nothing shows while it is empty. */
  .pshare__toast--empty {
    width: 1px;
    height: 1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    box-shadow: none;
    animation: none;
  }

  @keyframes pshare-lift {
    from { opacity: 0; transform: translate(-50%, 8px); }
    20% { opacity: 1; transform: translate(-50%, 0); }
  }

  .m3d-reduced-motion .pshare__toast { animation: none; }
</style>
