<template>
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
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import { themeModeOf } from '@/services/settings/general'
import { THEME_CHOICES } from '@/services/account/menu-model'
import type { ThemeMode } from '@/store/config/types'

/**
 * The Theme row of the account menu: Light, Dark and Auto. Shared by the menu's sections and a
 * printer's own page, so the pill behaves the same in both (the menu stays open, KAN-9887).
 */
@Component
export default class AccountMenuTheme extends Vue {
  themeChoices = THEME_CHOICES

  get mode (): ThemeMode {
    return themeModeOf(this.$store.state.config.uiSettings.theme)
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
