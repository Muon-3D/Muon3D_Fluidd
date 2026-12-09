<template>
  <div
    class="bt-unavailable"
    role="dialog"
    aria-labelledby="bt-unavailable-title"
    data-tid="bluetooth-unavailable-notice"
    @keydown.esc.stop="$emit('close')"
  >
    <div class="bt-unavailable__head">
      <span
        class="bt-unavailable__mark"
        aria-hidden="true"
      >
        <frame-icon name="bluetooth" />
      </span>
      <h3
        id="bt-unavailable-title"
        class="bt-unavailable__title"
      >
        Bluetooth isn't available in this browser
      </h3>
    </div>
    <p class="bt-unavailable__body">
      Use Chrome or Edge on a computer or Android, or the Muon3D app on iPhone.
    </p>
    <div class="bt-unavailable__actions">
      <button
        type="button"
        class="bt-unavailable__get"
        data-tid="bluetooth-unavailable-get-app"
        @click="$emit('get-app')"
      >
        Get the app
      </button>
      <button
        type="button"
        class="bt-unavailable__close"
        data-tid="bluetooth-unavailable-close"
        @click="$emit('close')"
      >
        Close
      </button>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'

/**
 * "Bluetooth isn't available in this browser" (2.19'): one line, Get the app
 * and Close. Shown when the browser has no Web Bluetooth (Safari, iPhone).
 * Emits `get-app` and `close`; where it sits is the caller's to say.
 */
@Component({ components: { FrameIcon } })
export default class BluetoothUnavailableNotice extends Vue {}
</script>

<style lang="scss" scoped>
.bt-unavailable {
  box-sizing: border-box;
  width: 340px;
  max-width: 100%;
  padding: 14px;
  border-radius: var(--m3d-radius-float);
  background: var(--m3d-surface);
  box-shadow: var(--m3d-shadow-float);
  color: var(--m3d-text);

  &__head {
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }

  &__mark {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border-radius: var(--m3d-radius-sm);
    background: var(--m3d-fill);
    color: var(--m3d-text-muted);

    .frame-icon {
      width: 18px;
      height: 18px;
    }
  }

  &__title {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    line-height: 1.3;
  }

  &__body {
    margin: 10px 0 12px;
    color: var(--m3d-text-muted);
    font-size: 12.5px;
    line-height: 1.4;
  }

  &__actions {
    display: flex;
    gap: 8px;

    button {
      flex: 1;
      height: 34px;
      border-radius: var(--m3d-radius-pill);
      font-size: 13px;
      font-weight: 600;

      &:focus-visible {
        outline: 3px solid var(--m3d-focus-ring);
        outline-offset: 2px;
      }
    }
  }

  &__get {
    background: var(--m3d-accent);
    color: var(--m3d-bg);
  }

  &__close {
    background: var(--m3d-fill);
    color: var(--m3d-text);
  }
}
</style>
