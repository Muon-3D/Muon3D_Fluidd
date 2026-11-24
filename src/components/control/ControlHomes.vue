<template>
  <span
    class="homes"
    data-tid="move-homes"
  >
    <button
      type="button"
      class="homes__button"
      :disabled="busy"
      aria-label="Home all"
      title="Home all (G28)"
      data-tid="home-all"
      @click="home()"
    >
      <v-progress-circular
        v-if="homing()"
        indeterminate
        size="14"
        width="2"
      />
      <frame-icon
        v-else
        name="home"
        small
      />
    </button>
    <button
      type="button"
      class="homes__button"
      :disabled="busy || !!homeXYReason"
      aria-label="Home XY"
      :title="homeXYReason || 'Home X and Y (G28 X Y)'"
      data-tid="home-xy"
      @click="home('XY')"
    >
      <v-progress-circular
        v-if="homing('XY')"
        indeterminate
        size="14"
        width="2"
      />
      <frame-icon
        v-else
        name="home"
        small
      />
      XY
    </button>
    <button
      v-if="showZ"
      type="button"
      class="homes__button"
      :disabled="busy"
      aria-label="Home Z"
      title="Home Z (G28 Z)"
      data-tid="home-z"
      @click="home('Z')"
    >
      <v-progress-circular
        v-if="homing('Z')"
        indeterminate
        size="14"
        width="2"
      />
      <template v-else>Z</template>
    </button>
    <span
      v-if="homeXYReason"
      class="homes__reason"
      data-tid="home-xy-reason"
    >{{ homeXYReason }}</span>
  </span>
</template>

<script lang="ts">
import { Component, Mixins, Prop } from 'vue-property-decorator'
import ControlMixin from '@/mixins/control'

@Component({})
export default class ControlHomes extends Mixins(ControlMixin) {
  @Prop({ type: Boolean }) readonly showZ!: boolean
}
</script>

<style lang="scss" scoped>
.homes {
  display: inline-flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  min-width: 0;
  max-width: 100%;
  gap: 6px;
}

.homes__button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 34px;
  height: 34px;
  padding: 0 8px;
  border-radius: 12px;
  background: var(--m3d-surface-2);
  color: var(--m3d-text);
  font: 600 13px var(--m3d-font-mono);
  white-space: nowrap;

  &:hover:not(:disabled) { filter: brightness(1.15); }
  &:disabled { opacity: 0.45; cursor: default; }
}

.homes__reason {
  flex: 1 0 100%;
  color: var(--m3d-text-muted);
  font-size: 12px;
  text-align: right;
}
</style>
