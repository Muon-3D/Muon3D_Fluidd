<template>
  <div
    v-if="value"
    class="sacct"
    data-tid="account-needed-sheet"
  >
    <div
      class="sacct__scrim"
      @click="notNow"
    />
    <aside
      class="sacct__panel"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      tabindex="-1"
    >
      <div
        class="sacct__band"
        aria-hidden="true"
      />
      <button
        type="button"
        class="sacct__close"
        aria-label="Close"
        data-tid="account-needed-close"
        @click="notNow"
      >
        <frame-icon name="x" />
      </button>
      <div class="sacct__who">
        <printer-still
          class="sacct__still"
          size="row"
        />
        <div>
          <strong class="sacct__name">{{ printerName }}</strong>
          <span
            v-if="route"
            class="sacct__route"
            data-tid="account-needed-route"
          ><frame-icon name="wifi" /> {{ route }}</span>
        </div>
      </div>
      <span class="sacct__eyebrow">Share · Needs an account</span>
      <h2
        :id="titleId"
        class="sacct__title"
      >
        Sign in to share {{ printerName }}
      </h2>
      <ul class="sacct__list">
        <li>
          <span class="sacct__icon"><frame-icon name="cloud" /></span>
          <span>
            <strong>Reach {{ printerName }} from anywhere</strong>
            <small>Watch the camera, pause a print and get alerts away from this network.</small>
          </span>
        </li>
        <li>
          <span class="sacct__icon"><frame-icon name="user" /></span>
          <span>
            <strong>Share it with people you choose</strong>
            <small>Invite by email and pick what each person can do.</small>
          </span>
        </li>
      </ul>
      <p class="sacct__foot">
        Everything else in Control works without an account.
      </p>
      <div class="sacct__actions">
        <button
          ref="signIn"
          type="button"
          class="sacct__btn sacct__btn--primary"
          data-tid="account-needed-sign-in"
          @click="$emit('sign-in')"
        >
          Sign in
        </button>
        <button
          type="button"
          class="sacct__btn"
          data-tid="account-needed-create"
          @click="$emit('create-account')"
        >
          Create account
        </button>
        <button
          type="button"
          class="sacct__btn sacct__btn--text"
          data-tid="account-needed-not-now"
          @click="notNow"
        >
          Not now
        </button>
      </div>
    </aside>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import PrinterStill from '@/components/printers/PrinterStill.vue'

let nextId = 0

/**
 * The account-needed sheet (storyboard 2.2, KAN-9366): Share chosen while
 * signed out. It decides nothing itself: `sign-in` and `create-account` say
 * what was chosen, so the page can keep the share intent
 * (`services/sharing/intent`) and send the person to the account pages;
 * `input` (false) is "Not now". Not yet opened from a menu: open it with `value`.
 */
@Component({ components: { FrameIcon, PrinterStill } })
export default class AccountNeededSheet extends Vue {
  @Prop({ type: Boolean, default: false }) readonly value!: boolean
  @Prop({ type: String, required: true }) readonly printerName!: string
  /** "Wi-Fi · this network": how this browser reaches it now, when known. */
  @Prop({ type: String, default: '' }) readonly route!: string

  readonly titleId = `account-needed-${++nextId}`

  @Watch('value', { immediate: true })
  onOpen (open: boolean) {
    if (!open) {
      document.removeEventListener('keydown', this.onKey)
      return
    }
    // Escape works from anywhere while open, and focus goes to the main choice.
    document.addEventListener('keydown', this.onKey)
    this.$nextTick(() => (this.$refs.signIn as HTMLElement | undefined)?.focus())
  }

  onKey (event: KeyboardEvent) {
    if (event.key === 'Escape') this.notNow()
  }

  beforeDestroy () {
    document.removeEventListener('keydown', this.onKey)
  }

  notNow () {
    this.$emit('not-now')
    this.$emit('input', false)
  }
}
</script>

<style lang="scss" scoped>
  .sacct { position: fixed; z-index: 300; inset: 0; }
  .sacct__scrim { position: absolute; inset: 0; background: var(--m3d-overlay); }

  .sacct__panel {
    position: absolute;
    top: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    width: min(420px, 100vw);
    height: 100%;
    padding: 0 28px 28px;
    overflow-y: auto;
    border-radius: 28px 0 0 28px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
  }

  .sacct__band {
    height: 150px;
    margin: 0 -28px;
    background: linear-gradient(180deg, var(--m3d-accent-soft), transparent);
  }

  .sacct__close {
    position: absolute;
    top: 16px;
    right: 16px;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    background: none;
    color: inherit;
  }

  .sacct__who { display: flex; align-items: flex-end; gap: 14px; margin-top: -60px; }
  .sacct__still { width: 140px; flex: none; border-radius: var(--m3d-radius-md); background: var(--m3d-surface-2); }
  .sacct__name { display: block; font: 600 17px var(--m3d-font-title); }
  .sacct__route { display: inline-flex; gap: 6px; align-items: center; color: var(--m3d-accent); font-size: 13px; }
  .sacct__eyebrow { margin-top: 16px; color: var(--m3d-accent); font-size: 13px; }
  .sacct__title { margin: 6px 0 16px; font: 600 22px var(--m3d-font-title); }

  .sacct__list { margin: 0; padding: 0; list-style: none; }
  .sacct__list li { display: flex; gap: 14px; margin-bottom: 14px; }
  .sacct__list strong { display: block; font-size: 15px; }
  .sacct__list small { display: block; color: var(--m3d-text-muted); font-size: 13.5px; line-height: 1.4; }

  .sacct__icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: var(--m3d-accent-soft);
    color: var(--m3d-accent);
  }

  .sacct__foot { color: var(--m3d-text-muted); font-size: 13.5px; }
  .sacct__actions { display: flex; flex-direction: column; gap: 10px; margin-top: auto; }

  .sacct__btn {
    height: 48px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface-2);
    color: inherit;
    font-weight: 600;
  }

  .sacct__btn--primary { background: var(--m3d-accent); color: var(--m3d-bg); }
  .sacct__btn--text { background: none; color: var(--m3d-accent); }
</style>
