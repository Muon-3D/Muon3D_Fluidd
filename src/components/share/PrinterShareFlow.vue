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
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { shareStepFor, signedInAsText } from '@/services/sharing/flow'

/**
 * Share from the printers list (storyboard 2.7, KAN-9484). The page calls
 * `start(entry)` when Share is chosen on a card or row. Signed in, the share
 * drawer opens straight away. Signed out, the account-needed sheet asks the page
 * to sign in (`sign-in`). Nothing is kept across the sign-in: once the account
 * is there a "Signed in as … Tap Share again" strip says so, and the person
 * chooses Share again. No stored choice, so nothing can open later by surprise.
 * All reading and writing goes through `services/sharing/api`, so a route the
 * console lacks is hidden, not an error.
 */
@Component({ components: { ShareSheet, AccountNeededSheet } })
export default class PrinterShareFlow extends Vue {
  @Prop({ type: Object, default: null }) readonly account!: { id: string, name?: string, email: string } | null

  needOpen = false
  sheetOpen = false
  pending: { name: string } | null = null
  /** Sign-in was started from the account-needed sheet on this page, and has not finished or been cancelled. */
  awaitingSignIn = false
  printerId = ''
  printerName = ''
  canManage = false
  toast = ''
  private timer: ReturnType<typeof setTimeout> | undefined

  get owner () { return this.account ? { name: this.account.name, email: this.account.email } : null }

  start (entry: DirectoryEntry) {
    const step = shareStepFor(entry, !!this.account)
    if (step.kind === 'account-needed') {
      this.pending = { name: step.name }
      this.needOpen = true
    } else if (step.kind === 'sheet') {
      this.printerId = step.printerId
      this.printerName = step.name
      this.canManage = step.canManage
      this.sheetOpen = true
    } else {
      this.say(`Link ${step.name} to your account first, then you can share it.`)
    }
  }

  signIn () {
    this.awaitingSignIn = true
    this.needOpen = false
    this.$emit('sign-in')
  }

  notNow () {
    this.pending = null
  }

  /** The sign-in dialog closed without an account. */
  cancelSignIn () {
    this.awaitingSignIn = false
  }

  say (text: string, ms = 4000) {
    this.toast = text
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { this.toast = '' }, ms)
  }

  @Watch('account')
  onAccount (now: { name?: string, email?: string } | null, before: unknown) {
    if (now && !before && this.awaitingSignIn) {
      this.awaitingSignIn = false
      this.say(`${signedInAsText(now)}. Tap Share again.`)
    } else if (!now) {
      this.awaitingSignIn = false
    }
  }

  /** The drawer and strip belong above the whole app, as Vuetify's own dialogs do: inside the page they sit under the top bar. */
  mounted () {
    const app = document.querySelector('[data-app]')
    if (app && this.$el.parentNode !== app) app.appendChild(this.$el)
  }

  beforeDestroy () {
    this.$el.parentNode?.removeChild(this.$el)
    clearTimeout(this.timer)
  }
}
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

  .pshare__toast { width: max-content; max-width: calc(100vw - 32px); }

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
