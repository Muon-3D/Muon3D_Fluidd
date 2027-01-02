<template>
  <section
    id="developer"
    class="devm"
    data-tid="developer-mode"
  >
    <div
      class="devm__card"
      data-tid="developer-mode-card"
    >
      <header class="devm__head">
        <div class="devm__titles">
          <h2>Developer mode</h2>
          <p
            :class="{ 'devm__state--on': state.enabled === true }"
            data-tid="developer-mode-state"
          >
            {{ stateLine }}
          </p>
        </div>
        <toggle-switch
          v-if="mayAsk && state.enabled !== null"
          :value="!!state.enabled"
          label="Developer mode"
          :disabled="state.enabled === null || busy"
          data-tid="developer-mode-switch"
          @input="toggle"
        />
      </header>

      <template v-if="state.enabled !== null">
        <p
          class="devm__text"
          data-tid="developer-mode-what"
        >
          {{ whatLine }}
        </p>

        <div
          v-if="sshAddress"
          class="devm__ssh"
          data-tid="developer-mode-ssh"
        >
          <div class="devm__ssh-text">
            <span>SSH address</span>
            <code data-tid="developer-mode-ssh-address">{{ sshAddress }}</code>
          </div>
          <button
            type="button"
            class="cbtn cbtn--primary"
            data-tid="developer-mode-ssh-copy"
            @click="copySsh"
          >
            {{ copied ? 'Copied' : 'Copy' }}
          </button>
        </div>

        <p
          v-if="!adminBuild"
          class="devm__warranty"
          data-tid="developer-mode-warranty"
        >
          <frame-icon
            name="alert"
            small
          />
          <span>{{ warrantyLine }}</span>
        </p>

        <p
          v-if="mayAsk"
          class="devm__text"
          data-tid="developer-mode-off-how"
        >
          {{ offLine }}
        </p>
        <p
          v-else-if="notAsking"
          class="devm__note"
          data-tid="developer-mode-who"
        >
          {{ notAsking }}
        </p>

        <div
          v-if="state.enabled"
          class="devm__actions"
          data-tid="developer-mode-while-on"
        >
          <button
            type="button"
            class="cbtn devm__small"
            :disabled="busy"
            data-tid="developer-backup"
            @click="backupConfig"
          >
            Back up the configuration
          </button>
          <button
            type="button"
            class="cbtn devm__small"
            :disabled="busy"
            data-tid="developer-reset"
            @click="restoreDefaults"
          >
            Start again from the Muon3D defaults
          </button>
        </div>
      </template>
    </div>

    <v-dialog
      v-model="changeDialog"
      max-width="480"
      :persistent="awaiting"
    >
      <div
        class="devm__dialog"
        :data-tid="target ? 'developer-enable-dialog' : 'developer-disable-dialog'"
      >
        <h3>{{ target ? 'Turn on developer mode' : 'Turn off developer mode' }}</h3>
        <template v-if="target">
          <template v-if="firstRelease">
            <p data-tid="developer-terms">
              {{ waiverText || $t('app.general.dev_mode.modal-1') }}
            </p>
            <template v-if="!waiverText">
              <p>{{ $t('app.general.dev_mode.modal-2') }}</p>
              <p>{{ $t('app.general.dev_mode.modal-3') }}</p>
            </template>
            <label class="devm__accept">
              <input
                v-model="accepted"
                type="checkbox"
                :disabled="busy"
                data-tid="developer-accept"
              >
              <span>{{ $t('app.general.dev_mode.modal-checkbox-message') }}</span>
            </label>
          </template>
          <p v-else>
            Your copy of the configuration comes back, and the printer runs it.
          </p>
        </template>
        <template v-else>
          <p>{{ $t('app.general.dev_mode.disable-modal-1') }}</p>
          <p>{{ $t('app.general.dev_mode.disable-modal-2') }}</p>
        </template>
        <div
          v-if="awaiting"
          class="devm__press"
          data-tid="developer-press-knob"
        >
          <span class="devm__pulse" />
          <div>
            <b v-if="target && firstRelease">Sign the warranty release on the printer's screen to turn on developer mode for the first time.</b>
            <b v-else>Confirm on the printer's screen</b>
            <span v-if="consentInstruction">{{ consentInstruction }}</span>
            <span>{{ $t('app.general.dev_mode.consent-expires', { seconds: secondsRemaining }) }}</span>
          </div>
        </div>
        <p
          v-if="errorMessage"
          class="devm__error"
          data-tid="developer-error"
        >
          {{ errorMessage }}
        </p>
        <div class="devm__buttons">
          <button
            type="button"
            class="cbtn cbtn--ghost"
            :disabled="loading"
            @click="closeDialogs"
          >
            {{ $t('app.general.btn.cancel') }}
          </button>
          <button
            type="button"
            class="cbtn cbtn--primary"
            :disabled="loading || awaiting || (target && firstRelease && !accepted)"
            data-tid="developer-confirm"
            @click="confirmChange"
          >
            {{ target ? 'Turn on' : 'Turn off' }}
          </button>
        </div>
      </div>
    </v-dialog>
  </section>
</template>

<script lang="ts">
import { settingsPrinter } from '@/services/settings/printer'
import { Component, Vue } from 'vue-property-decorator'
import consola from 'consola'
import { useAuxApi } from '@/aux_api/useAuxApi'
import { devModeState, refreshDevMode } from '@/services/dev-mode/state'
import {
  requestChange,
  completeChange,
  readAnswer,
  watchState,
  confirmationRequired,
  whoMayAsk,
  whyNot,
  DevModeRefused,
  type DevModeAsking
} from '@/services/dev-mode/request'
import ToggleSwitch from '@/components/control/ToggleSwitch.vue'
import { PRODUCT_FULL } from '@/services/suite/product-name'

/** How often the browser asks whether the printer's screen has been answered. */
const CONSENT_POLL_MS = 1500
const DEFAULT_WAIT_SECONDS = 120
const TIMED_OUT = "Nobody confirmed on the printer's screen in time. Nothing changed."
const DECLINED = "It was declined on the printer's screen. Nothing changed."

/**
 * Settings › Developer mode: whether it's on, a way out, and whether turning
 * it on ends the warranty (release builds), and, on an admin build only, the
 * SSH address. With it on: back up the config or start again from the defaults.
 *
 * Both ways are done from here, over any route (KAN-3604, KAN-4772), through
 * Moonraker's request route (services/dev-mode/request). Only the FIRST
 * release of the warranty is signed on the printer's screen (Jack, 19 Nov):
 * Control reads the terms, takes the acceptance, then shows "Sign the warranty
 * release on the printer's screen" with a countdown, and shows nothing changed
 * until the printer says confirmed or a re-read of the state shows it. Every
 * later switch, on or off, is direct (admin builds always are). A 428 means the
 * release must be signed first and starts that wait. On an Open printer anyone
 * may ask; on a Protected one the switch is the owner's alone.
 */
@Component({ components: { ToggleSwitch } })
export default class DeveloperModeSettings extends Vue {
  api = useAuxApi().devMode
  state = devModeState

  /** Who may ask, as the printer said; null until it has. */
  asking: DevModeAsking | null = null
  askingError = ''
  changeDialog = false
  /** What the open dialog is about: true turns it on, false turns it off. */
  target = false
  accepted = false
  loading = false
  /** The change waiting on the printer's screen. */
  pending: { challengeId: string, enabled: boolean, waiverVersion?: string } | null = null
  consentInstruction = ''
  secondsRemaining = 0
  awaiting = false
  errorMessage = ''
  /** The SSH address was just copied. */
  copied = false
  pollTimer: number | null = null
  countdownTimer: number | null = null
  /** Asks in a row the printer didn't answer. */
  pollFailures = 0
  /** A read of the printer's answer is on its way: a slow link must not stack another behind it. */
  reading = false

  mounted () {
    refreshDevMode()
    this.refreshAsking()
  }

  beforeDestroy () {
    this.stopWaiting()
  }

  get busy (): boolean {
    return this.loading || this.awaiting
  }

  get mayAsk (): boolean {
    return this.asking?.mayAsk === true
  }

  /** Why there is no switch, when there isn't one. */
  get notAsking (): string {
    if (this.state.enabled === null) return ''
    if (this.askingError) return this.askingError
    return whyNot(this.asking) ?? ''
  }

  get stateLine (): string {
    if (this.state.enabled === null) return 'Asking the printer…'
    return this.state.enabled ? 'On' : 'Off'
  }

  /**
   * An admin build: the printer says turning developer mode on needs no
   * warranty release (its guard is disarmed). Anything else, including an
   * answer that isn't there, counts as a release build, which fails closed:
   * the warranty line is shown and the SSH address is not.
   */
  get adminBuild (): boolean {
    return this.state.canManage === true && this.state.guardArmed === false && this.state.otpArmed !== true
  }

  /** What developer mode is and what it changes. */
  get whatLine (): string {
    if (this.state.enabled) {
      return 'The printer is running your copy of its configuration and macros. You can edit them and its files. The Muon3D defaults stay as they are beside your copy.'
    }
    return "Developer mode lets you change this printer's own configuration and macros, and edit its files. The Muon3D defaults stay as they are beside your copy."
  }

  /** Release builds only: the warranty. */
  get warrantyLine (): string {
    return this.state.enabled
      ? 'The warranty ended when you first turned this on.'
      : 'The first time you turn it on, the warranty ends, even if you turn it off again.'
  }

  get offLine (): string {
    return this.state.enabled
      ? 'Turn it off with the switch to go back to the Muon3D defaults. Your copy is kept for next time.'
      : 'Once it is on, you can turn it off any time with the switch. The printer then goes back to the Muon3D defaults, and your copy is kept.'
  }

  /**
   * The SSH address, on an admin build with developer mode on, and nowhere
   * else. Empty (so no row) unless the printer has said it is an admin build
   * AND given its own name.
   */
  get sshAddress (): string {
    if (!this.adminBuild || this.state.enabled !== true) return ''
    const host = ((this.$store?.state?.printer?.printer?.info?.hostname as string | undefined) ?? '').trim()
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(host)) return ''
    return `ssh root@${host}.local`
  }

  async copySsh () {
    try {
      await navigator.clipboard.writeText(this.sshAddress)
      this.copied = true
      window.setTimeout(() => { this.copied = false }, 1500)
    } catch (err) {
      consola.debug('Could not copy the SSH address:', err)
    }
  }

  /** The printer's own words for a failure, in preference to ours. */
  describe (err: unknown): string {
    const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
    if (typeof detail === 'string') return detail
    if (detail && typeof (detail as { message?: unknown }).message === 'string') return (detail as { message: string }).message
    const message = (err as { message?: unknown })?.message
    return typeof message === 'string' ? message : String(err)
  }

  /** An older MuonOS has developer mode, but not the owner-confirmation route. */
  missingOwnerConfirmation (err: unknown): boolean {
    const status = (err as { status?: unknown, response?: { status?: unknown } })?.status ??
      (err as { response?: { status?: unknown } })?.response?.status
    return status === 404 || status === 501
  }

  /** Asks the printer who may ask, and for the waiver turning on agrees to. Asks nothing of its screen. */
  async refreshAsking () {
    const { current } = settingsPrinter(this.$store)
    try {
      const asking = await whoMayAsk()
      if (!current()) return
      this.asking = asking
      this.askingError = ''
    } catch (err) {
      if (!current()) return
      consola.debug('Cannot ask this printer for a developer-mode change:', err)
      this.asking = null
      this.askingError = this.describe(err)
    }
  }

  toggle () {
    if (!this.mayAsk || this.busy || this.state.enabled === null) return
    this.errorMessage = ''
    this.accepted = false
    this.target = !this.state.enabled
    this.changeDialog = true
  }

  /** The first release of the warranty: the terms are read and accepted before asking. */
  get firstRelease (): boolean {
    return this.target && !this.state.everEnabled
  }

  /** The printer's own terms, when it sends them; Control's wording otherwise. */
  get waiverText (): string {
    return this.asking?.waiver?.text ?? ''
  }

  closeDialogs () {
    this.stopWaiting()
    this.changeDialog = false
    this.errorMessage = ''
  }

  stopWaiting () {
    if (this.pollTimer !== null) window.clearInterval(this.pollTimer)
    if (this.countdownTimer !== null) window.clearInterval(this.countdownTimer)
    this.pollTimer = null
    this.countdownTimer = null
    this.awaiting = false
    this.pending = null
  }

  confirmChange () {
    if (this.firstRelease && !this.accepted) return Promise.resolve()
    return this.ask(this.target)
  }

  /**
   * Puts the question (turn it off) on the printer's screen, then waits for
   * its answer.
   * Nothing changes until the person there confirms it and this browser
   * completes it; a request nobody answers just expires.
   */
  async ask (enabled: boolean) {
    const { current } = settingsPrinter(this.$store)
    this.errorMessage = ''
    this.loading = true
    let asked
    try {
      asked = await requestChange(enabled)
      if (!current()) return
    } catch (err) {
      if (!current()) return
      this.loading = false
      if (this.missingOwnerConfirmation(err)) {
        this.errorMessage = 'This printer software does not support owner confirmation yet. Developer mode was not changed.'
      } else {
        await this.refused(err)
      }
      return
    }
    if (asked.kind === 'applied') {
      // An older admin build that takes it alone: believe it only when the state reads as asked.
      await this.checkApplied(enabled, asked.enabled)
      this.loading = false
      return
    }
    this.loading = false
    if (asked.kind === 'waiting') {
      // 428: the printer wants its screen, and named no challenge. Watch the state.
      this.pending = { challengeId: '', enabled }
      this.consentInstruction = ''
      this.secondsRemaining = DEFAULT_WAIT_SECONDS
    } else {
      const challenge = asked.challenge
      this.pending = { challengeId: challenge.challengeId, enabled, waiverVersion: (challenge.waiver ?? this.asking?.waiver)?.version }
      this.consentInstruction = challenge.instruction
      this.secondsRemaining = Math.max(0, Math.round(challenge.expiresInSeconds))
    }
    this.awaiting = true
    this.pollFailures = 0
    this.countdownTimer = window.setInterval(() => {
      this.secondsRemaining = Math.max(0, this.secondsRemaining - 1)
      if (this.secondsRemaining === 0) {
        this.stopWaiting()
        this.errorMessage = TIMED_OUT
      }
    }, 1000)
    this.pollTimer = window.setInterval(() => { this.pollConsent().catch(() => undefined) }, CONSENT_POLL_MS)
  }

  /**
   * Asks whether the printer's screen was answered. Turned down there ends
   * the wait; a printer that stops answering is said so after a few tries
   * rather than waited on in silence.
   */
  async pollConsent () {
    const { current } = settingsPrinter(this.$store)
    const pending = this.pending
    if (!pending || this.loading || this.reading) return
    let answer
    this.reading = true
    try {
      answer = pending.challengeId
        ? await readAnswer(pending.challengeId, pending.enabled)
        : await watchState(pending.enabled)
      if (!current() || pending !== this.pending) return
      this.pollFailures = 0
    } catch (err) {
      if (!current()) return
      this.pollFailures++
      if (this.pollFailures >= 4) this.errorMessage = `The printer isn't saying whether its screen was answered: ${this.describe(err)}`
      return
    } finally {
      this.reading = false
    }
    if (answer.refused) {
      this.stopWaiting()
      this.errorMessage = DECLINED
      return
    }
    if (!answer.confirmed) return
    if (answer.applied) {
      // The printer made the change itself: it is done, and asking again would open a second request.
      this.stopWaiting()
      this.changeDialog = false
      await refreshDevMode()
      return
    }
    this.loading = true
    try {
      await completeChange({
        enabled: pending.enabled,
        challengeId: pending.challengeId,
        waiverVersion: pending.waiverVersion
      })
      this.stopWaiting()
      this.changeDialog = false
    } catch (err) {
      if (!current()) return
      // Not confirmed yet after all (428): keep waiting rather than saying anything went wrong.
      if (confirmationRequired(err)) {
        this.loading = false
        return
      }
      this.stopWaiting()
      await this.refused(err)
    } finally {
      this.loading = false
      if (current()) await refreshDevMode()
    }
  }

  /** The printer took the change at once: show it when its reply, or a re-read of the state, says so. */
  async checkApplied (enabled: boolean, replied: boolean) {
    const state = await refreshDevMode()
    if (replied === enabled || state === enabled) {
      this.changeDialog = false
    } else {
      this.errorMessage = "Couldn't confirm the printer made the change. Nothing changed."
    }
  }

  /** Says why the printer refused, and catches up with what it said. */
  async refused (err: unknown) {
    this.errorMessage = this.describe(err)
    if (!(err instanceof DevModeRefused)) return
    if (err.code === 'no_change') {
      await refreshDevMode()
      this.changeDialog = false
    } else if (err.code === 'owner_required' || err.code === 'owner_unknown') {
      await this.refreshAsking()
    } else if (err.code === 'panel_only') {
      // An older MuonOS that wants this change made at its own screen (KAN-1739).
      this.errorMessage = `This printer's software only takes this at its own screen: System, then Protection, then Developer mode. ${PRODUCT_FULL} can't do it for it yet.`
    }
  }

  async restoreDefaults () {
    const { current } = settingsPrinter(this.$store)
    const ok = await this.$confirm('Your copy of the configuration is backed up, then replaced with the Muon3D defaults, and Klipper restarts.', {
      title: 'Start again from the defaults?',
      buttonTrueText: 'Back up and replace',
      danger: true
    })
    if (!ok || !current()) return
    this.loading = true
    try {
      await this.api.refreshDevModeConfigDevModeRefreshPost()
    } catch (err) {
      if (!current()) return
      this.notify('Start again from the defaults', err)
    } finally {
      this.loading = false
    }
  }

  async backupConfig () {
    const { current } = settingsPrinter(this.$store)
    this.loading = true
    try {
      await this.api.manualBackupDevModeBackupPost()
      if (!current()) return
      this.$store.dispatch('notifications/pushNotification', { title: 'Config backed up', description: 'In the config folder, under backups.', type: 'success' })
    } catch (err) {
      if (!current()) return
      this.notify('Back up the config', err)
    } finally {
      this.loading = false
    }
  }

  notify (title: string, err: unknown) {
    this.$store.dispatch('notifications/pushNotification', { title, description: this.describe(err), type: 'error' })
  }
}
</script>

<style lang="scss" scoped>
  .devm {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 20px;
    border-radius: 22px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
  }

  .devm__card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    border-radius: 18px;
    background: var(--m3d-surface-2);
  }

  .devm__warranty {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 0;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--m3d-surface);
    color: var(--m3d-warning, #e8963c);
    font-size: 13px;
  }

  .devm__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .devm__titles {
    h2 {
      margin: 0;
      font-size: 17px;
      font-weight: 600;
    }

    p {
      margin: 2px 0 0;
      color: var(--m3d-text-muted);
      font-size: 13px;
    }
  }

  .devm__state--on {
    color: var(--m3d-success, #57c08a) !important;
  }

  .devm__head :deep(.toggle--on) {
    background: var(--m3d-success);
  }

  .devm__small {
    background: var(--m3d-fill);
    min-height: 0;
    padding: 7px 14px;
    font-size: 13px;
  }

  .devm__ssh {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    padding: 10px 10px 10px 14px;
    border-radius: 14px;
    background: var(--m3d-surface);
  }

  .devm__ssh-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;

    span {
      color: var(--m3d-text-muted);
      font-size: 12px;
    }

    code {
      overflow-wrap: anywhere;
      font-family: var(--m3d-font-mono, ui-monospace, monospace);
      font-size: 14px;
    }
  }

  .devm__ssh .cbtn {
    flex: none;
  }

  .devm__text,
  .devm__note {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 14px;
  }

  .devm__accept {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    font-size: 14px;
  }

  .devm__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .devm__dialog {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 22px;
    border-radius: 22px;
    background: var(--m3d-surface);
    color: var(--m3d-text);

    h3 {
      margin: 0;
      font-size: 18px;
    }

    p {
      margin: 0;
      color: var(--m3d-text-muted);
      font-size: 14px;
    }
  }

  .devm__press {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px;
    border-radius: 12px;
    background: var(--m3d-surface-2);

    div {
      display: flex;
      flex-direction: column;
    }

    span {
      color: var(--m3d-text-muted);
      font-size: 13px;
    }
  }

  .devm__pulse {
    flex: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--m3d-accent);
    animation: devm-pulse 1.2s ease-in-out infinite;
  }

  @keyframes devm-pulse {
    50% { box-shadow: 0 0 0 8px rgb(128 214 209 / 0%); opacity: 0.5; }
  }

  .devm__error {
    color: var(--m3d-danger) !important;
  }

  .devm__buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
