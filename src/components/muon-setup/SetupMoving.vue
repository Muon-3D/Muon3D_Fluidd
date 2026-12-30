<template>
  <!-- Set-up never starts a calibration: the printer does, at its screen. Its stop is there, and on its normal page. -->
  <div
    class="setup-moving"
    role="alert"
    data-tid="setup-moving"
  >
    <p>{{ $t('app.muon.setup.moving.line') }}</p>
    <button
      v-if="canOpen"
      type="button"
      class="lib-btn lib-btn--pri"
      data-tid="setup-moving-open"
      @click="$emit('open')"
    >
      {{ $t('app.muon.setup.moving.open') }}
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'

@Component({})
export default class SetupMoving extends Vue {
  /** False where this page has no way to the printer's normal page. */
  @Prop({ type: Boolean })
  readonly canOpen?: boolean
}
</script>

<style lang="scss" scoped>
.setup-moving {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
  padding: 12px 16px;
  border: 1px solid var(--m3d-border);
  border-radius: var(--m3d-radius-md);
  background: var(--m3d-surface);
  color: var(--m3d-text);

  p { flex: 1 1 240px; margin: 0; }
}
</style>
