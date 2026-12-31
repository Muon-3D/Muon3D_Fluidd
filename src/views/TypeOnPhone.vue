<template>
  <div class="muon-type">
    <header class="muon-type__header">
      <span class="muon-wordmark">MUON3D</span>
    </header>

    <main class="muon-type__body">
      <setup-step-card
        :title="heading"
        data-tid="type-card"
      >
        <p
          v-if="blocked"
          class="muon-type__note"
          data-tid="type-blocked"
        >
          {{ blocked }}
        </p>

        <div
          v-else
          class="muon-type__form"
        >
          <label
            class="muon-type__label"
            :for="inputId"
          >{{ label }}</label>
          <div class="muon-type__row">
            <input
              :id="inputId"
              ref="input"
              v-model="text"
              class="muon-type__input"
              v-bind="field"
              :disabled="!open"
              :readonly="sending"
              enterkeyhint="send"
              data-tid="type-input"
              @input="onInput"
              @keydown.enter.prevent="!$event.isComposing && onSubmit()"
            >
            <wifi-eye
              v-if="isPassword"
              v-model="reveal"
              class="muon-type__eye"
              data-tid="type-eye"
            >
              {{ reveal ? $t('app.muon.type.hide') : $t('app.muon.type.show') }}
            </wifi-eye>
          </div>
          <small v-if="isPassword">{{ $t('app.wifi.key_hint') }}</small>
          <button
            type="button"
            class="muon-type__send"
            :disabled="!open || sending"
            data-tid="type-send"
            @click="onSubmit"
          >
            {{ $t('app.muon.type.send') }}
          </button>
        </div>

        <p
          class="muon-type__status"
          :class="{ 'is-error': statusIsError }"
          role="status"
          aria-live="polite"
          data-tid="type-status"
        >
          {{ status }}
        </p>
      </setup-step-card>
    </main>
  </div>
</template>

<script lang="ts">
import { clearOnLeave, keyInput, keyLabel } from '@/components/widgets/wifi/keyField'
import { Component, Vue } from 'vue-property-decorator'
import WifiEye from '@/components/widgets/wifi/WifiEye.vue'
import SetupStepCard from '@/components/muon-setup/SetupStepCard.vue'
import {
  STATE_POLL_MS,
  clampText,
  createSender,
  isHostedControl,
  NoRouteError,
  isOpenFor,
  readPrinterKeyboard,
  readTarget,
  type FailureKind,
  type KeyboardSender,
  type PanelKeyboard,
  type PrinterFetch,
  type SendResult,
  type TypeTarget
} from '@/services/panel-keyboard'
import { cloudRestored, connectPrinter } from '@/services/panel-keyboard/connect'

let uid = 0

/**
 * /type?p=<printer>&k=<keyboard>: the page the printer's QR opens (KAN-9320 b).
 * Standalone: no shell, no printer list, and on the printer's own origin no
 * sign-in. The text goes to the printer's open keyboard and nowhere else; it is
 * never logged, stored, or put in the address (services/panel-keyboard).
 */
@Component({
  components: { SetupStepCard, WifiEye },
  metaInfo () {
    return { title: this.$t('app.muon.type.page_title').toString() }
  }
})
export default class TypeOnPhone extends Vue {
  inputId = `muon-type-${++uid}`
  text = ''
  reveal = false
  sending = false
  target: TypeTarget | null = null
  keyboard: PanelKeyboard | null = null
  /** The printer has answered at least once, so "closed" means closed and not "not heard yet". */
  heard = false
  linkFailure: FailureKind | 'none' | 'signin' | 'not_in_list' = 'none'
  failure: FailureKind | null = null
  failureMinLen = 0
  sent = false

  private fetchPrinter: PrinterFetch | null = null
  private sender: KeyboardSender | null = null
  private timer: number | null = null
  private stopped = false
  private retryEdit = false

  get open (): boolean {
    return !!this.target && isOpenFor(this.keyboard, this.target.k)
  }

  get isPassword (): boolean {
    return this.open && this.keyboard?.kind === 'password'
  }

  get field () {
    return this.isPassword
      ? keyInput(this.reveal, this.label)
      : { type: 'text', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' } as const
  }

  get maxLen (): number {
    return this.open ? this.keyboard!.maxLen : 128
  }

  get heading (): string {
    return this.open && this.keyboard!.title ? this.keyboard!.title : this.$t('app.muon.type.title').toString()
  }

  get label (): string {
    if (this.isPassword) return keyLabel()
    return this.open && this.keyboard!.label ? this.keyboard!.label : this.$t('app.muon.type.field').toString()
  }

  /** Why there is nothing to type into at all (a bad link, or the printer cannot be reached). */
  get blocked (): string {
    if (!this.target) return this.$t('app.muon.type.bad_link').toString()
    if (this.linkFailure === 'signin') return this.$t('app.muon.type.sign_in').toString()
    if (this.linkFailure === 'not_in_list') return this.$t('app.muon.type.not_in_list').toString()
    if (this.linkFailure !== 'none') return this.$t('app.muon.type.unreachable').toString()
    return ''
  }

  get status (): string {
    if (this.blocked) return ''
    if (!this.heard) return this.$t('app.muon.type.connecting').toString()
    if (!this.open) return this.$t('app.muon.type.closed').toString()
    if (this.failure) return this.failureText(this.failure)
    if (this.sent) return this.$t('app.muon.type.sent').toString()
    return ''
  }

  get statusIsError (): boolean {
    return this.open && !!this.failure
  }

  failureText (kind: FailureKind): string {
    switch (kind) {
      case 'closed': return this.$t('app.muon.type.closed').toString()
      case 'forbidden': return this.$t('app.muon.type.forbidden').toString()
      case 'too_long': return this.$t('app.muon.type.too_long').toString()
      case 'invalid_text': return this.$t('app.muon.type.invalid_text').toString()
      case 'too_short': return this.$t('app.muon.type.too_short', { n: this.failureMinLen }).toString()
      case 'busy': return this.$t('app.muon.type.busy').toString()
      case 'unreachable': return this.$t('app.muon.type.unreachable').toString()
      default: return this.$t('app.muon.type.generic').toString()
    }
  }

  created () {
    this.target = readTarget(this.$route.query as Record<string, unknown>)
  }

  mounted () {
    clearOnLeave(this, () => {
      if (this.isPassword) this.onClosed()
    })
    document.addEventListener('visibilitychange', this.onVisibility)
    if (this.target) this.connect(this.target).catch(() => {})
  }

  beforeDestroy () {
    this.stopped = true
    document.removeEventListener('visibilitychange', this.onVisibility)
    this.stopPolling()
    this.sender?.cancel()
    // Nothing typed stays in memory once the page goes.
    this.text = ''
  }

  async connect (target: TypeTarget) {
    try {
      if (isHostedControl(window.location.hostname)) await cloudRestored()
      this.fetchPrinter = await connectPrinter(target.p)
    } catch (error) {
      // The error is about the route, never the text: it may be shown, but is not logged.
      const why = error instanceof NoRouteError ? error.why : null
      this.linkFailure = why === 'signed_out' ? 'signin' : why === 'not_in_list' ? 'not_in_list' : 'unreachable'
      return
    }
    if (this.stopped) return
    this.sender = createSender({
      k: target.k,
      fetchPrinter: this.fetchPrinter,
      onResult: (result, what) => this.onResult(result, what)
    })
    await this.poll()
    this.startPolling()
  }

  startPolling () {
    this.stopPolling()
    if (document.hidden || this.stopped) return
    this.timer = window.setInterval(() => { this.poll().catch(() => {}) }, STATE_POLL_MS)
  }

  stopPolling () {
    if (this.timer !== null) window.clearInterval(this.timer)
    this.timer = null
  }

  /** Nothing goes to the printer while the page is hidden. */
  onVisibility () {
    if (document.hidden) {
      this.stopPolling()
      this.sender?.cancel()
    } else {
      this.poll().catch(() => {})
      this.startPolling()
      // Anything typed while hidden was held back: send the field as it stands.
      if (this.open && this.text) this.sender?.setText(this.text)
    }
  }

  async poll () {
    if (!this.fetchPrinter || !this.target) return
    const read = await readPrinterKeyboard(this.fetchPrinter)
    if (this.stopped) return
    if (!read) {
      // Unreadable: keep what we know, say so only if we never heard.
      if (!this.heard) this.linkFailure = 'unreachable'
      return
    }
    this.linkFailure = 'none'
    this.heard = true
    const wasOpen = this.open
    const secret = this.isPassword
    this.keyboard = read.keyboard
    if (wasOpen && (!this.open || secret !== this.isPassword)) this.onClosed()
  }

  onClosed () {
    this.sender?.cancel()
    this.text = ''
    this.reveal = false
    this.retryEdit = false
    this.failure = null
    this.sent = false
  }

  onInput () {
    if (!this.open) return
    const clamped = clampText(this.text, this.maxLen)
    if (clamped !== this.text) this.text = clamped
    this.failure = null
    this.sent = false
    this.sender?.setText(this.text)
  }

  async onSubmit () {
    if (!this.open || !this.sender || this.sending) return
    this.sending = true
    this.failureMinLen = this.keyboard?.minLen ?? 0
    try {
      // Retry a refused edit before asking the panel to accept the field.
      if (this.retryEdit) this.sender.setText(this.text)
      await this.sender.submit()
    } finally {
      this.sending = false
    }
  }

  onResult (result: SendResult, what: 'text' | 'submit') {
    if (this.stopped) return
    this.failureMinLen = this.keyboard?.minLen ?? this.failureMinLen
    this.retryEdit = what === 'text' && !result.ok
    if (result.ok) {
      this.failure = null
      this.sent = what === 'submit'
      if (this.sent && this.isPassword) {
        this.text = ''
        this.reveal = false
      }
      return
    }
    this.sent = false
    this.failure = result.kind
    // The keyboard closed under us: the next state read says so; do not wait for it.
    if (result.kind === 'closed') this.poll().catch(() => {})
  }
}
</script>

<style lang="scss" scoped>
.muon-type {
  max-width: 560px;
  margin: 0 auto;
  padding: 24px 16px;
  min-height: 100vh;
  color: var(--m3d-text);
}

.muon-type__header {
  margin-bottom: 24px;
}

.muon-type__form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.muon-type__label {
  font-size: var(--m3d-text-sm);
  color: var(--m3d-text-muted);
}

.muon-type__row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.muon-type__input {
  flex: 1 1 200px;
  min-width: 0;
  min-height: 48px;
  padding: 0 12px;
  font-size: 16px; // 16px stops iOS zooming the page on focus
  color: inherit;
  background: transparent;
  border: 1px solid var(--m3d-border);
  border-radius: var(--m3d-radius-lg);

  &:disabled {
    opacity: 0.5;
  }
}

.muon-type__eye {
  min-height: 48px;
  padding: 0 12px;
  color: inherit;
  border: 1px solid var(--m3d-border);
  border-radius: var(--m3d-radius-lg);
}

.muon-type__send {
  min-height: 48px;
  font-weight: var(--m3d-weight-semibold, 600);
  color: #fff;
  background: var(--v-primary-base, #2563eb);
  border-radius: var(--m3d-radius-lg);

  &:disabled {
    opacity: 0.5;
  }
}

.muon-type__status {
  min-height: 1.5em;
  margin: 12px 0 0;
  font-size: var(--m3d-text-sm);
  color: var(--m3d-text-muted);

  &.is-error {
    color: var(--v-error-base, #d33);
  }
}

.muon-type__note {
  margin: 0;
}
</style>
