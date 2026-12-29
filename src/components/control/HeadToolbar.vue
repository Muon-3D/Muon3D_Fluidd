<template>
  <span
    class="po__tools"
    data-tid="position-title-actions"
  >
    <button
      v-command-press
      type="button"
      class="po__tb po__tb--xy"
      :disabled="!canHome || !!homeXYReason"
      aria-label="Home XY"
      :title="homeXYReason || 'Home XY'"
      data-tid="home-xy"
      @click="home('XY', pressFor($event))"
    >
      <v-progress-circular
        v-if="homing('XY')"
        indeterminate
        size="12"
        width="2"
      />
      <template v-else>
        <span
          class="po__xy"
          aria-hidden="true"
        >XY</span>
        <frame-icon
          name="home"
          small
        />
      </template>
    </button>
    <button
      v-command-press
      type="button"
      class="po__tb"
      :disabled="!canHome"
      aria-label="Home all"
      title="Home all"
      data-tid="home-all"
      @click="home('', pressFor($event))"
    >
      <v-progress-circular
        v-if="homing()"
        indeterminate
        size="12"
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
      class="po__tb"
      :disabled="!canHome"
      aria-label="Motors off"
      title="Turn the motors off (M84)"
      data-tid="motors-off"
      @click="motorsOff"
    >
      <frame-icon
        name="motorsOff"
        small
      />
    </button>
  </span>
</template>

<script lang="ts">
import { Component, Mixins } from 'vue-property-decorator'
import ControlMixin from '@/mixins/control'
import { homeXYDisabledReason } from '@/services/control/home-readiness'

/**
 * The three small title-bar buttons of the Position widget: Home XY, Home all
 * and Motors off. Position, Trackpad and Jog all use this one component, so
 * their title bars match (KAN-9253). The parent decides when to show it (not
 * while printing).
 */
@Component
export default class HeadToolbar extends Mixins(ControlMixin) {
  get canHome (): boolean { return this.controlReady && !this.busy }
  get homeXYReason (): string { return homeXYDisabledReason(this.$store.state.printer.printer) }
}
</script>

<style lang="scss">
.po__tools { display: inline-flex; align-items: center; gap: 4px; }
.po__tb { display: inline-flex; align-items: center; justify-content: center; gap: 3px; min-width: 26px; height: 26px; padding: 0 4px; border-radius: 9px; background: var(--m3d-fill); color: var(--m3d-text); line-height: 1; cursor: pointer; }
.po__tools .po__tb .frame-icon { display: inline-flex; align-items: center; justify-content: center; color: inherit; }
.po__tb:hover:not(:disabled) { filter: brightness(1.15); }
.po__tb:disabled { opacity: 0.45; cursor: default; }
.po__tb:focus-visible { outline: 2px solid var(--m3d-focus-ring, var(--m3d-accent)); outline-offset: 2px; }
.po__xy { color: var(--m3d-text); font-size: 11px; font-weight: 700; letter-spacing: 0.04em; line-height: 1; }
</style>
