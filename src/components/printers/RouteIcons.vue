<template>
  <span
    v-if="model.offline"
    class="route-icons route-icons--offline"
    :class="{ 'route-icons--empty': hideOfflineLabel }"
    :data-tid="`route-icons-${printerKey}`"
  >{{ hideOfflineLabel ? '' : 'Offline' }}</span>
  <span
    v-else
    class="route-icons"
    :data-tid="`route-icons-${printerKey}`"
  >
    <span
      v-for="icon in icons"
      :key="icon.key"
      class="route-tooltip-anchor"
      @pointerleave="leaveTooltip($event, icon.key)"
    >
      <button
        type="button"
        class="route-ic"
        :class="{ 'route-ic--in-use': icon.state === 'in-use' }"
        :data-tid="`route-icon-${icon.key}`"
        :data-state="icon.state"
        :aria-label="`${icon.name}, ${icon.word}`"
        :aria-describedby="openTooltip === icon.key ? tooltipId : undefined"
        @pointerenter="hoverTooltip($event, icon.key)"
        @pointerdown="prepareTooltip($event, icon.key)"
        @pointercancel="cancelTouchTooltip"
        @focus="focusTooltip(icon.key)"
        @blur="blurTooltip(icon.key)"
        @click.stop="tapTooltip($event, icon.key); $emit('connect', icon.key)"
        @keydown.esc="escapeTooltip"
      >
        <frame-icon :name="icon.glyph" />
      </button>
      <span
        v-if="openTooltip === icon.key"
        :id="tooltipId"
        class="route-tooltip v-tooltip__content"
        role="tooltip"
      >
        <strong>{{ icon.name }} · {{ icon.word }}</strong>
        {{ icon.description }}
      </span>
    </span>
  </span>
</template>

<script lang="ts">
import { Component, Mixins, Prop, Vue } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import type { ConnectionFacts } from '@/services/muon-cloud/connection-facts'
import { CONNECTION_COPY, connectionKind, ROUTE_NAMES, routeIcons } from '@/services/printers-page/route-icons'

const TOOLTIP_HOVER_DELAY_MS = 400 // SPEC 21.5

let nextTooltipId = 0

@Component
export class RouteTooltip extends Vue {
  readonly tooltipId = `printer-route-tooltip-${++nextTooltipId}`
  openTooltip: string | null = null
  private hoverTimer: ReturnType<typeof setTimeout> | null = null
  private hoverTarget: string | null = null
  private focusTarget: string | null = null
  private touchTarget: string | null = null

  beforeDestroy () {
    this.cancelHover()
  }

  private cancelHover () {
    if (this.hoverTimer !== null) clearTimeout(this.hoverTimer)
    this.hoverTimer = null
  }

  hoverTooltip (event: PointerEvent, key: string) {
    if (event.pointerType === 'touch') return
    this.cancelHover()
    this.hoverTarget = key
    this.hoverTimer = setTimeout(() => {
      this.openTooltip = key
      this.hoverTimer = null
    }, TOOLTIP_HOVER_DELAY_MS)
  }

  leaveTooltip (event: PointerEvent, key: string) {
    if (event.pointerType === 'touch' || this.hoverTarget !== key) return
    this.cancelHover()
    this.hoverTarget = null
    if (this.openTooltip === key && this.focusTarget !== key) this.openTooltip = this.focusTarget
  }

  prepareTooltip (event: PointerEvent, key: string) {
    this.touchTarget = event.pointerType === 'touch' ? key : null
  }

  cancelTouchTooltip () {
    this.touchTarget = null
  }

  focusTooltip (key: string) {
    if (this.touchTarget === key) return
    this.cancelHover()
    this.focusTarget = key
    this.openTooltip = key
  }

  blurTooltip (key: string) {
    if (this.focusTarget === key) this.focusTarget = null
    if (this.openTooltip === key && this.hoverTarget !== key) this.openTooltip = null
  }

  tapTooltip (event: MouseEvent, key: string) {
    const fromTouch = 'pointerType' in event && event.pointerType === 'touch'
    if (!fromTouch && this.touchTarget !== key) return
    this.cancelTouchTooltip()
    this.openTooltip = this.openTooltip === key ? null : key
  }

  escapeTooltip (event: KeyboardEvent) {
    if (this.openTooltip === null && this.hoverTimer === null) return
    event.stopPropagation()
    this.cancelHover()
    this.openTooltip = null
  }
}

@Component({ components: { FrameIcon } })
export default class RouteIcons extends Mixins(RouteTooltip) {
  @Prop({ type: [Object, String], required: true })
  readonly facts!: ConnectionFacts | 'bluetooth-only'

  @Prop({ type: String, required: true })
  readonly printerKey!: string

  @Prop({ type: String, default: '' })
  readonly hotspotRoute!: string

  @Prop({ type: Boolean })
  readonly hideOfflineLabel!: boolean

  get model () {
    if (this.facts === 'bluetooth-only') return { offline: false, icons: [{ key: 'ble', state: 'available' } as const] }
    return routeIcons(this.facts)
  }

  get icons () {
    return this.model.icons.map(({ key, state }) => {
      const copy = CONNECTION_COPY[connectionKind(key, this.facts !== 'bluetooth-only' && this.facts.shared)]
      const hotspot = key === 'lan' && state === 'in-use' && this.hotspotRoute
      return {
        key,
        state,
        name: ROUTE_NAMES[key],
        word: state !== 'in-use' ? state : key === 'ble' ? 'connected' : 'in use',
        glyph: copy.icon,
        description: hotspot || copy.description
      }
    })
  }
}
</script>

<style lang="scss">
  .route-tooltip-anchor {
    position: relative;
    display: inline-flex;
  }

  html[data-m3d-style='glass'] .route-tooltip.v-tooltip__content {
    position: absolute;
    z-index: 1;
    inset-block-start: 100%;
    inset-inline-start: 0;
    box-sizing: border-box;
    width: 256px;
    max-width: calc(100vw - 32px);
    padding: 10px 12px !important;
    opacity: 1;
    pointer-events: auto;

    strong {
      display: block;
      font-weight: 600;
    }
  }

  html[data-m3d-style='glass'] .route-icons {
    // Place the tooltip under the whole row so it fits at the card's right edge.
    .route-tooltip-anchor {
      position: static;
    }

    .route-tooltip.v-tooltip__content {
      inset-inline-start: auto;
      inset-inline-end: 0;
    }
  }
</style>

<style lang="scss" scoped>
  .route-icons {
    position: relative;
    z-index: 2;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 8px 0 6px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface);
    color: var(--m3d-text);
    font-size: 11.5px;
    font-weight: 500;
  }

  .route-icons--offline,
  .route-ic {
    color: var(--m3d-text-muted);
  }

  .route-icons--empty {
    padding: 0;
  }

  .route-ic {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: var(--m3d-radius-pill);

    &:focus-visible {
      outline: 3px solid var(--m3d-focus-ring);
      outline-offset: 2px;
    }

    .frame-icon {
      width: 14px;
      height: 14px;
    }
  }

  .route-ic[data-state='unavailable'] {
    color: var(--m3d-text-subtle);
  }

  .route-ic--in-use {
    color: var(--m3d-accent);
  }
</style>
