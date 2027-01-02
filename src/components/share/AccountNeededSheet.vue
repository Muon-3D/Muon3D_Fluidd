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
      data-tid="account-needed-panel"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      tabindex="-1"
    >
      <div
        class="sacct__band"
        aria-hidden="true"
        data-tid="account-needed-band"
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
          size="cut"
          clear
          data-tid="account-needed-still"
        />
        <div>
          <strong
            class="sacct__name"
            data-tid="account-needed-name"
          >{{ printerName }}</strong>
          <span
            v-if="route"
            class="sacct__route"
            data-tid="account-needed-route"
          ><frame-icon name="wifi" /> {{ route }}</span>
        </div>
      </div>
      <span
        class="sacct__eyebrow"
        data-tid="account-needed-eyebrow"
      >Share · Needs an account</span>
      <h2
        :id="titleId"
        class="sacct__title"
        data-tid="account-needed-title"
      >
        Sign in to share {{ printerName }}
      </h2>
      <ul class="sacct__list">
        <li data-tid="account-needed-why-cloud">
          <span class="sacct__icon"><frame-icon name="cloud" /></span>
          <span>
            <strong>Reach {{ printerName }} from anywhere</strong>
            <small>Watch the camera, pause a print and get alerts away from this network.</small>
          </span>
        </li>
        <li data-tid="account-needed-why-share">
          <span class="sacct__icon"><frame-icon name="user" /></span>
          <span>
            <strong>Share it with people you choose</strong>
            <small>Invite by email and pick what each person can do.</small>
          </span>
        </li>
      </ul>
      <p
        class="sacct__foot"
        data-tid="account-needed-foot"
      >
        Everything else in {{ product }} works without an account.
      </p>
      <div
        class="sacct__actions"
        data-tid="account-needed-actions"
      >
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
import { PRODUCT_FULL } from '@/services/suite/product-name'

let nextId = 0

/**
 * The account-needed sheet (storyboard 2.2, KAN-9366): Share chosen while
 * signed out. It decides nothing itself: `sign-in` and `create-account` say
 * what was chosen, so the page can send the person to the account pages;
 * `input` (false) is "Not now". Not yet opened from a menu: open it with `value`.
 */
@Component({ components: { FrameIcon, PrinterStill } })
export default class AccountNeededSheet extends Vue {
  readonly product = PRODUCT_FULL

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
    // The Escape that closes the sign-in dialog opened from this sheet must not also close the sheet it returns to.
    if ((event.target as Element | null)?.closest?.('.v-dialog__content')) return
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
  /* Storyboard 2.2: a 420 px sheet from the right edge, a 150 px scene band, the printer cut-out overlapping it. */
  .sacct { position: fixed; z-index: 300; inset: 0; }
  .sacct__scrim { position: absolute; inset: 0; background: var(--m3d-overlay); }

  .sacct__panel {
    position: absolute;
    top: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: min(420px, 100vw);
    height: 100%;
    padding: 0 28px 28px;
    overflow-y: auto;
    border-radius: 28px 0 0 28px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
  }

  .sacct__band {
    flex: none;
    height: 150px;
    margin: 0 -28px;
    background: linear-gradient(180deg, var(--m3d-accent-soft), transparent);
  }

  .sacct__close {
    position: absolute;
    top: 22px;
    right: 20px;
    z-index: 2;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
  }

  .sacct__who { position: relative; z-index: 1; display: flex; flex: none; align-items: flex-end; gap: 14px; margin-top: -70px; }
  .sacct__still { flex: none; width: 140px; height: 112px; }
  .sacct__name { display: block; margin-bottom: 6px; font-size: 16px; font-weight: 600; }
  .sacct__route { display: inline-flex; gap: 6px; align-items: center; color: var(--m3d-accent); font-size: 11.5px; font-weight: 500; }

  .sacct__eyebrow {
    flex: none;
    margin: 0;
    color: var(--m3d-text-muted);
    font: 500 12px/16px var(--m3d-font-mono);
    letter-spacing: 0.08em;
  }

  .sacct__title { margin: 0; padding-right: 40px; font: 600 19px/1.3 var(--m3d-font-title); }

  .sacct__list { display: flex; flex-direction: column; gap: 14px; margin: 0; padding: 2px 0; list-style: none; }
  .sacct__list li { display: flex; gap: 12px; align-items: flex-start; }
  .sacct__list strong { display: block; font-size: 14px; font-weight: 600; line-height: 19px; }
  .sacct__list small { display: block; color: var(--m3d-text-muted); font-size: 12.5px; line-height: 17px; }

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

  .sacct__icon svg { width: 18px; height: 18px; }

  .sacct__foot { margin: 0; color: var(--m3d-text-muted); font-size: 12.5px; line-height: 20px; }
  .sacct__actions { display: flex; flex-direction: column; gap: 10px; margin-top: auto; }

  .sacct__btn {
    height: 44px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface-2);
    color: inherit;
    font-size: 14px;
    font-weight: 600;
  }

  .sacct__btn--primary { background: var(--m3d-accent); color: var(--m3d-bg); }
  .sacct__btn--text { background: none; color: var(--m3d-accent); }
</style>
