<template>
  <div
    class="privacy"
    data-tid="privacy-page"
  >
    <p class="privacy__crumb">
      Settings <span aria-hidden="true">›</span>
    </p>
    <h1 class="privacy__title">
      Privacy
    </h1>

    <section class="privacy__card privacy__card--auto">
      <div class="privacy__row">
        <div class="privacy__text">
          <span
            id="privacy-auto-label"
            class="privacy__label"
          >Send automatic crash reports</span>
          <span
            id="privacy-auto-sub"
            class="privacy__sub"
          >When something breaks, Control sends what broke, the Control version, your browser and operating system, and whether this is the stable or beta channel. Nothing that identifies you.</span>
        </div>
        <toggle-switch
          :value="auto"
          aria-labelledby="privacy-auto-label"
          aria-describedby="privacy-auto-sub"
          data-tid="privacy-auto-reports"
          @input="onToggle"
        />
      </div>

      <button
        type="button"
        class="privacy__disclosure"
        :aria-expanded="open ? 'true' : 'false'"
        aria-controls="privacy-whats-sent-panel"
        data-tid="privacy-whats-sent"
        @click="open = !open"
      >
        <span>What’s sent</span>
        <frame-icon
          name="chevronDown"
          class="privacy__chevron"
          :class="{ 'privacy__chevron--open': open }"
        />
      </button>
      <div
        v-show="open"
        id="privacy-whats-sent-panel"
        class="privacy__panel"
        data-tid="privacy-whats-sent-panel"
      >
        <div>
          <h2 class="privacy__heading">
            <frame-icon
              name="check"
              class="privacy__sent-icon"
            />Sent
          </h2>
          <ul class="privacy__list">
            <li>The error, and where in Control it happened</li>
            <li>Control version, browser, operating system and release channel</li>
            <li>The time, to the minute</li>
          </ul>
        </div>
        <div>
          <h2 class="privacy__heading">
            <frame-icon
              name="x"
              class="privacy__never-icon"
            />Never sent
          </h2>
          <ul class="privacy__list privacy__list--muted">
            <li>Your account ID or email</li>
            <li>File names or G-code</li>
            <li>Your IP address is not stored with the report</li>
          </ul>
        </div>
      </div>
    </section>
    <p
      class="privacy__status"
      role="status"
      data-tid="privacy-status"
    >
      {{ status }}
    </p>

    <section class="privacy__card">
      <div class="privacy__row">
        <div class="privacy__text">
          <span class="privacy__label">Send a report yourself</span>
          <span class="privacy__sub">From the recovery banner, or here. You see the list first and can add printer logs and a note.</span>
        </div>
        <button
          type="button"
          class="cbtn cbtn--sm"
          data-tid="privacy-send-report"
          @click="sendReport"
        >
          Send a report
        </button>
      </div>
    </section>

    <p class="privacy__foot">
      Reports are kept for the period in the
      <a
        href="https://accounts.muon3d.com/legal/privacy"
        target="_blank"
        rel="noopener"
        aria-label="MUON3D privacy notice, opens in a new tab"
      >MUON3D privacy notice</a>. Turning this off does not affect your printers or prints.
    </p>
  </div>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import ToggleSwitch from '@/components/control/ToggleSwitch.vue'
import { EventBus } from '@/eventBus'
import { autoReportsDefault, setAutoReports, storedAutoReports } from '@/services/reports/privacy'

/**
 * Settings › Privacy (11.4, route `/settings/privacy`, VITE_CONTROL_REPORTS): the switch for automatic crash reports,
 * what is and is not sent, and a way to send a report by hand. A page of its own: there is no settings rail to link
 * to, so no dead controls.
 */
@Component({ components: { ToggleSwitch } })
export default class PrivacySettings extends Vue {
  /** The person's own choice, once made. Until then the switch shows the default for the connected printer. */
  choice: boolean | null = storedAutoReports()

  get auto (): boolean {
    return this.choice ?? autoReportsDefault()
  }

  open = true
  status = ''
  private statusTimer: ReturnType<typeof setTimeout> | null = null

  beforeDestroy () {
    if (this.statusTimer) clearTimeout(this.statusTimer)
  }

  onToggle (on: boolean) {
    this.choice = on
    setAutoReports(on)
    this.status = `Automatic crash reports are ${on ? 'on' : 'off'}.`
    if (this.statusTimer) clearTimeout(this.statusTimer)
    this.statusTimer = setTimeout(() => { this.status = '' }, 3000)
  }

  sendReport () {
    EventBus.bus.$emit('send-report', { source: 'menu' })
  }
}
</script>

<style lang="scss" scoped>
.privacy {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 860px;
  padding: 20px 24px 32px;
  color: var(--m3d-text);

  &__crumb {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  &__title {
    margin: -8px 0 0;
    font-size: 28px;
    font-weight: 700;
    line-height: 1.1;
    letter-spacing: -0.015em;
  }

  &__card {
    padding: 18px 20px 10px;
    border-radius: 22px;
    background: var(--m3d-surface);
  }

  &__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 60px;
    padding-bottom: 8px;
  }

  &__text {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
  }

  &__label {
    font-size: 15px;
    font-weight: 600;
  }

  &__sub {
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  &__disclosure {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    min-height: 44px;
    padding: 0;
    border: 0;
    border-top: 0.5px solid var(--m3d-border);
    background: none;
    color: var(--m3d-text);
    font-size: 14px;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }

  &__chevron {
    width: 16px;
    height: 16px;
    transition: transform var(--m3d-motion-fast) var(--m3d-ease-standard);

    &--open {
      transform: rotate(180deg);
    }
  }

  &__panel {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
    padding: 6px 0 12px;
  }

  &__heading {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 0 6px;
    font-size: 13px;
    font-weight: 600;
  }

  &__sent-icon {
    width: 16px;
    height: 16px;
    color: var(--m3d-success);
  }

  &__never-icon {
    width: 16px;
    height: 16px;
    color: var(--m3d-text-muted);
  }

  &__list {
    margin: 0;
    padding-left: 18px;
    color: var(--m3d-text);
    font-size: 13px;
    line-height: 1.5;

    &--muted {
      color: var(--m3d-text-muted);
    }
  }

  // Under the first card, but only as tall as its text: nothing when empty, so the page does not jump.
  &__status {
    min-height: 0;
    margin: -8px 0 0;
    color: var(--m3d-text-muted);
    font-size: 13px;

    &:empty {
      display: none;
    }
  }

  &__foot {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 12px;

    a {
      color: inherit;
      text-decoration: underline;
    }
  }
}

@media (max-width: 599px) {
  .privacy {
    padding: 8px 8px 24px;

    &__panel {
      grid-template-columns: 1fr;
    }
  }
}

html.m3d-reduced-motion .privacy__chevron {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .privacy__chevron {
    transition: none;
  }
}
</style>
