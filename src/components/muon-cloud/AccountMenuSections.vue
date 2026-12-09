<template>
  <div
    class="ams"
    data-tid="account-menu-sections"
  >
    <div
      class="ams__row ams__row--theme"
      data-tid="menu-theme"
    >
      <span class="ams__label">Theme</span>
      <div
        class="ams__pill"
        role="radiogroup"
        aria-label="Theme"
      >
        <button
          v-for="(choice, index) in themeChoices"
          :key="choice.value"
          type="button"
          role="radio"
          class="ams__pill-btn"
          :class="{ 'ams__pill-btn--on': mode === choice.value }"
          :aria-checked="mode === choice.value ? 'true' : 'false'"
          :aria-label="choice.label"
          :title="choice.label"
          :tabindex="mode === choice.value ? 0 : -1"
          :data-tid="`menu-theme-${choice.value}`"
          @click="setMode(choice.value)"
          @keydown="onPillKey($event, index)"
        >
          <svg
            v-if="choice.value === 'light'"
            viewBox="0 0 24 24"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          ><circle
            cx="12"
            cy="12"
            r="4"
          /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
          <svg
            v-else-if="choice.value === 'dark'"
            viewBox="0 0 24 24"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          ><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
          <b
            v-else
            aria-hidden="true"
          >A</b>
        </button>
      </div>
    </div>
    <div
      v-if="showInert"
      class="ams__row ams__row--quiet"
      data-tid="menu-units"
    >
      <frame-icon
        name="thermometer"
        small
      />
      <span class="ams__label">Units</span>
      <span class="ams__value">{{ unitsLabel }}</span>
    </div>
    <div
      v-if="showInert"
      class="ams__row ams__row--quiet"
      data-tid="menu-language"
    >
      <frame-icon
        name="monitor"
        small
      />
      <span class="ams__label">Language</span>
      <span class="ams__value">{{ language }}</span>
    </div>

    <div
      v-if="printerRows.length"
      class="acct-menu__rule"
    />
    <span
      v-if="printerRows.length"
      class="acct-menu__caps"
    >Printers</span>
    <template v-for="row in printerRows">
      <router-link
        v-if="row.state === 'link'"
        :key="row.id"
        :to="row.to"
        class="acct-menu__item"
        role="menuitem"
        :data-tid="`menu-${row.id}`"
        @click.native="$emit('close')"
      >
        <frame-icon
          :name="row.icon"
          small
        />{{ row.label }}<span
          v-if="row.id === 'share' && waiting"
          class="acct-menu__badge"
          :aria-label="`${waiting} waiting`"
        >{{ waiting }}</span>
      </router-link>
      <span
        v-else
        :key="row.id"
        class="acct-menu__item ams__off"
        role="menuitem"
        aria-disabled="true"
        :data-tid="`menu-${row.id}`"
        :data-state="row.state"
      >
        <frame-icon
          :name="row.icon"
          small
        />{{ row.label }}<frame-icon
          v-if="row.state === 'locked'"
          name="lock"
          small
          class="acct-menu__out"
          data-tid="menu-lock"
        />
      </span>
    </template>

    <div class="acct-menu__rule" />
    <span class="acct-menu__caps">Apps</span>
    <a
      :href="libraryUrl"
      target="_blank"
      rel="noopener"
      class="acct-menu__item"
      role="menuitem"
      data-tid="menu-library"
      @click="$emit('close')"
    >
      <frame-icon
        name="library"
        small
      />Library<frame-icon
        name="external"
        small
        class="acct-menu__out"
      />
    </a>
    <span
      v-if="showInert"
      class="acct-menu__item ams__off"
      role="menuitem"
      aria-disabled="true"
      data-tid="menu-slicer"
    >
      <frame-icon
        name="slice"
        small
      />Slicer<span class="acct-menu__key">on each printer</span>
    </span>
    <div
      class="ams__app"
      @mouseenter="showQr"
      @mouseleave="qr = false"
      @focusin="showQr"
      @focusout="qr = false"
    >
      <a
        :href="appUrl"
        target="_blank"
        rel="noopener"
        class="acct-menu__item"
        role="menuitem"
        data-tid="menu-app"
        @click="$emit('close')"
      >
        <frame-icon
          name="phone"
          small
        />Muon app<span class="acct-menu__key">QR</span>
      </a>
      <div
        v-if="qr"
        class="ams__qr"
        :style="qrStyle"
        role="presentation"
        data-tid="menu-app-qr"
      >
        <qr-code
          :value="appUrl"
          :size="110"
        />
        Scan to get the Muon app
      </div>
    </div>

    <div class="acct-menu__rule" />
    <span class="acct-menu__caps">Help</span>
    <a
      :href="helpUrl"
      target="_blank"
      rel="noopener"
      class="acct-menu__item"
      role="menuitem"
      data-tid="menu-help"
      @click="$emit('close')"
    >
      <frame-icon
        name="help"
        small
      />Help centre<frame-icon
        name="external"
        small
        class="acct-menu__out"
      />
    </a>
    <span
      v-if="showInert"
      class="acct-menu__item ams__off"
      role="menuitem"
      aria-disabled="true"
      data-tid="menu-report"
    >
      <frame-icon
        name="alert"
        small
      />Send a report
    </span>
    <span
      v-if="showInert"
      class="acct-menu__item ams__off"
      role="menuitem"
      aria-disabled="true"
      data-tid="menu-whatsnew"
    >
      <frame-icon
        name="bolt"
        small
      />What's new
    </span>
    <button
      type="button"
      class="acct-menu__item"
      role="menuitem"
      data-tid="account-keys"
      @click="$emit('keys')"
    >
      <frame-icon
        name="keyboard"
        small
      />Keyboard shortcuts<span class="acct-menu__key">?</span>
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { Globals } from '@/globals'
import { LIBRARY_URL, MUON_APP_URL, appLinkFor } from '@/services/suite/products'
import { themeModeOf } from '@/services/settings/general'
import { INERT_ROWS_HIDDEN, THEME_CHOICES, UNITS_LABEL, languageLabel, printerRowStates, printerRowVisible } from '@/services/account/menu-model'
import type { ThemeMode } from '@/store/config/types'

/**
 * The shared middle of the account menu, signed out (frame 2.8) and signed in (frame 2.9):
 * Theme, Units, Language, then the Printers, Apps and Help groups. The header card, the
 * staff group and the sign-out rows belong to the menu itself.
 */
@Component({ components: { QrCode: () => import('@/components/ui/AppQrCode.vue') } })
export default class AccountMenuSections extends Vue {
  @Prop({ type: Boolean, default: false }) readonly signedIn!: boolean
  /** Requests waiting on the Share printers row (Account › Printers and access). */
  @Prop({ type: Number, default: 0 }) readonly waiting!: number
  /** Where Share printers goes when signed in, or null when that page is not built. */
  @Prop({ type: String, default: null }) readonly accessTo!: string | null

  qr = false
  /** The rows with no backend yet show only when INERT_ROWS_HIDDEN is off (KAN-9519). */
  showInert = !INERT_ROWS_HIDDEN
  qrStyle: Record<string, string> = {}
  themeChoices = THEME_CHOICES
  unitsLabel = UNITS_LABEL
  libraryUrl = LIBRARY_URL
  helpUrl = Globals.DOCS_ROOT

  get appUrl (): string {
    return typeof navigator === 'undefined' ? MUON_APP_URL : appLinkFor(navigator.userAgent)
  }

  get mode (): ThemeMode {
    return themeModeOf(this.$store.state.config.uiSettings.theme)
  }

  get language (): string {
    return languageLabel(this.$store.state.config?.uiSettings?.general?.locale)
  }

  get printerRows () {
    const state = printerRowStates(this.signedIn, !!this.accessTo)
    return ([
      { id: 'share' as const, label: 'Share printers', icon: 'userPlus', state: state.share, to: this.accessTo ?? '' },
      { id: 'remote' as const, label: 'Remote access', icon: 'cloud', state: state.remote, to: '' }
    ]).filter(row => printerRowVisible(row.id, row.state))
  }

  /** The menu scrolls, so the QR card is fixed beside the row; on a narrow screen it sits above the row instead. */
  showQr (event: Event) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const width = 150
    let top: number
    let left: number
    let transform: string
    if (box.left - 8 - width >= 8) {
      top = box.top + box.height / 2
      left = box.left - 8 - width
      transform = 'translateY(-50%)'
    } else {
      top = Math.max(8, box.top - 4)
      left = Math.min(Math.max(8, box.left + (box.width - width) / 2), window.innerWidth - width - 8)
      transform = 'translateY(-100%)'
    }
    // A filtered or transformed ancestor (the menu panel) makes `fixed` relative to itself, not the
    // viewport: draw once at 0,0, read where that lands, and take it off the viewport coordinates.
    this.qrStyle = { top: '0px', left: '0px' }
    this.qr = true
    this.$nextTick(() => {
      const card = this.$el.querySelector('.ams__qr') as HTMLElement | null
      if (!card) return
      const origin = card.getBoundingClientRect()
      this.qrStyle = { top: `${top - origin.top}px`, left: `${left - origin.left}px`, transform }
    })
  }

  /** Arrow keys move through the three choices; only the chosen one is a tab stop. */
  onPillKey (event: KeyboardEvent, index: number) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const next = (index + step + this.themeChoices.length) % this.themeChoices.length
    this.setMode(this.themeChoices[next].value)
    const buttons = (event.currentTarget as HTMLElement).parentElement!.querySelectorAll<HTMLElement>('[role="radio"]')
    this.$nextTick(() => buttons[next]?.focus())
  }

  setMode (mode: ThemeMode) {
    return this.$store.dispatch('config/setAppearance', { mode })
  }
}
</script>

<style lang="scss">
  .ams {
    display: flex;
    flex-direction: column;
  }

  .ams__row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 40px;
    padding: 0 12px;
    font-size: 14px;
    font-weight: 500;

    .frame-icon {
      color: var(--m3d-text-muted);
    }
  }

  .ams__label {
    flex: none;
  }

  .ams__value {
    margin-left: auto;
    color: var(--m3d-text-subtle);
    font-family: var(--m3d-font-mono);
    font-size: 11px;
  }

  .ams__pill {
    display: inline-flex;
    margin-left: auto;
    padding: 3px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
  }

  .ams__pill-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 28px;
    border-radius: 999px;
    color: var(--m3d-text-muted);
    font-size: 12px;

    &:focus-visible {
      outline: 2px solid var(--m3d-accent);
    }
  }

  .ams__pill-btn--on {
    background: var(--m3d-text);
    color: var(--m3d-surface);
  }

  /* Locked row: out-specify the global .acct-menu__item hover/focus rules. */
  .acct-menu__item.ams__off {
    cursor: default;
    opacity: 0.6;

    &:hover,
    &:focus,
    &:focus-visible,
    &:active {
      background: transparent;
      cursor: default;
    }
  }

  .ams__app {
    position: relative;
  }

  .ams__qr {
    position: fixed;
    z-index: 300;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    width: 150px;
    padding: 8px;
    border-radius: 12px;
    background: var(--m3d-surface);
    box-shadow: var(--m3d-shadow-float, 0 8px 24px rgb(0 0 0 / 45%)), 0 0 0 1px var(--m3d-border-strong);
    color: var(--m3d-text-muted);
    font-size: 12px;
    text-align: center;
  }
</style>
