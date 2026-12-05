<template>
  <span
    class="route-tooltip-anchor connection-badge"
    @pointerleave="leaveTooltip($event, kind)"
  >
    <button
      type="button"
      class="connection-badge__button"
      :aria-describedby="openTooltip === kind ? tooltipId : undefined"
      @pointerenter="hoverTooltip($event, kind)"
      @pointerdown="prepareTooltip($event, kind)"
      @pointercancel="cancelTouchTooltip"
      @focus="focusTooltip(kind)"
      @blur="blurTooltip(kind)"
      @click.stop="tapTooltip($event, kind)"
      @keydown.esc="escapeTooltip"
    >
      <frame-icon :name="copy.icon" />
      {{ copy.label }}
    </button>
    <span
      v-if="openTooltip === kind"
      :id="tooltipId"
      class="route-tooltip v-tooltip__content"
      role="tooltip"
    >
      {{ copy.description }}
    </span>
  </span>
</template>

<script lang="ts">
import { Component, Mixins, Prop } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import { CONNECTION_COPY, type ConnectionKind } from '@/services/printers-page/route-icons'
import { RouteTooltip } from './RouteIcons.vue'

@Component({ components: { FrameIcon } })
export default class ConnectionBadge extends Mixins(RouteTooltip) {
  @Prop({ type: String, required: true })
  readonly kind!: ConnectionKind

  get copy () {
    return CONNECTION_COPY[this.kind]
  }
}
</script>

<style lang="scss" scoped>
  .connection-badge {
    z-index: 2;
  }

  .connection-badge__button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 9px 0 7px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface);
    color: var(--m3d-text);
    font-size: 11.5px;
    font-weight: 500;

    &:focus-visible {
      outline: 3px solid var(--m3d-focus-ring);
      outline-offset: 2px;
    }

    .frame-icon {
      width: 14px;
      height: 14px;
      color: var(--m3d-accent);
    }
  }
</style>
