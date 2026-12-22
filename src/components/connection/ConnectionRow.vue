<template>
  <div
    class="connection-row"
    :class="{
      'connection-row--auto': auto,
      'connection-row--off': !auto && r.unavailable,
      'connection-row--focused': !auto && r.focused,
      'connection-row--selected': selected && variant === 'menu'
    }"
    :data-tid="`connection-row-${auto ? 'auto' : r.route}`"
    role="group"
    :aria-label="auto ? a.label : r.label"
    @click="variant === 'menu' && prefer()"
  >
    <frame-icon
      v-if="!auto"
      :name="r.icon"
      class="connection-row__icon"
    />
    <div class="connection-row__text">
      <div class="connection-row__title">
        <span class="connection-row__name">{{ auto ? a.label : r.label }}</span>
        <span
          v-if="auto && a.badge"
          class="connection-badge-pill connection-badge-pill--recommended"
        >
          <span
            class="connection-badge-pill__dot"
            aria-hidden="true"
          />{{ a.badge }}
        </span>
        <span
          v-if="!auto"
          class="connection-badge-pill"
          :class="`connection-badge-pill--${r.badge.tone}`"
          :data-tid="`connection-badge-${r.route}`"
        >
          <span
            v-if="r.badge.spinner"
            class="connection-badge-pill__spinner"
            aria-hidden="true"
          />
          <frame-icon
            v-else-if="r.badge.pin"
            name="pin"
            class="connection-badge-pill__pin"
          />
          <span
            v-else
            class="connection-badge-pill__dot"
            aria-hidden="true"
          />{{ r.badge.text }}
        </span>
      </div>
      <div
        class="connection-row__line"
        :data-tid="`connection-line-${auto ? 'auto' : r.route}`"
      >
        {{ auto ? a.line : r.line }}
      </div>
    </div>
    <button
      v-if="!auto && r.action"
      type="button"
      class="connection-row__action"
      :class="{ 'connection-row__action--link': r.action.kind === 'sign-in' || r.action.kind === 'link' || r.action.kind === 'pair' }"
      :data-tid="`connection-action-${r.route}`"
      :aria-label="`${r.action.label} ${r.label}`"
      @click.stop="$emit('action', { route: r.route, kind: r.action.kind })"
    >
      {{ r.action.label }}
    </button>
    <button
      type="button"
      role="radio"
      class="connection-row__prefer"
      :class="{ 'connection-row__prefer--on': selected }"
      :data-tid="`connection-prefer-${auto ? 'auto' : r.route}`"
      :aria-checked="selected ? 'true' : 'false'"
      :aria-disabled="preferDisabled ? 'true' : undefined"
      :aria-label="auto ? 'Use Auto' : `Prefer ${r.label}`"
      :tabindex="preferDisabled ? -1 : 0"
      @click.stop="prefer"
    />
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import type { AutoRow, ConnMode, RouteRow } from './connection-rows'

/**
 * One line of the Connection list: a route (icon, name, badge, one line, its
 * action) or the Auto row above them. Takes a row and says what was pressed;
 * it knows nothing of the connection itself.
 */
@Component({ components: { FrameIcon } })
export default class ConnectionRow extends Vue {
  @Prop({ type: Object, default: null }) readonly route!: RouteRow | null
  @Prop({ type: Object, default: null }) readonly autoRow!: AutoRow | null
  /** The menu fills the row that is picked; the settings page does not. */
  @Prop({ type: String, default: 'menu' }) readonly variant!: 'menu' | 'page'

  /** The route row, for the template: only read where `auto` is false, when it is there. */
  get r (): RouteRow {
    return this.route as RouteRow
  }

  /** The Auto row, for the template: only read where `auto` is true, when it is there. */
  get a (): AutoRow {
    return this.autoRow as AutoRow
  }

  get auto (): boolean {
    return !!this.autoRow
  }

  get selected (): boolean {
    return this.autoRow ? this.autoRow.selected : !!this.route?.preferred
  }

  get preferDisabled (): boolean {
    return this.autoRow ? this.autoRow.canPrefer === false : !!this.route?.unavailable || this.route?.canPrefer === false
  }

  prefer () {
    if (this.preferDisabled || this.route?.focused) return
    const mode: ConnMode = this.autoRow ? 'auto' : (this.route as RouteRow).route
    this.$emit('prefer', mode)
  }
}
</script>

<style lang="scss" scoped>
.connection-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 6px 10px;
  border-radius: var(--m3d-radius-sm);
  color: var(--m3d-text);

  &--auto {
    padding-block: 8px;
  }

  &--selected {
    background: var(--m3d-fill-2);
  }

  &--focused {
    outline: 1px solid var(--m3d-accent);
    outline-offset: -1px;
  }

  &--off {
    .connection-row__name,
    .connection-row__line,
    .connection-row__icon {
      opacity: 0.55;
    }
  }

  &__icon {
    flex: none;
    width: 15px;
    height: 15px;
    color: var(--m3d-text-muted);
  }

  &__text {
    flex: 1;
    min-width: 0;
  }

  &__title {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }

  &__name {
    font-size: 13px;
    font-weight: 600;
  }

  &__line {
    margin-top: 1px;
    color: var(--m3d-text-muted);
    font-size: 12px;
    line-height: 1.35;
  }

  &__action {
    flex: none;
    height: 28px;
    padding: 0 12px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-fill);
    color: var(--m3d-text);
    font-size: 12.5px;
    font-weight: 600;

    &:hover {
      background: var(--m3d-fill-strong);
    }

    &--link {
      padding: 0 4px;
      background: none;
      color: var(--m3d-accent);

      &:hover {
        background: none;
        text-decoration: underline;
      }
    }

    &:focus-visible {
      outline: 3px solid var(--m3d-focus-ring);
      outline-offset: 2px;
    }
  }

  &__prefer {
    flex: none;
    width: 18px;
    height: 18px;
    border: 1.5px solid var(--m3d-text-muted);
    border-radius: 50%;

    &--on {
      border-color: var(--m3d-accent);
      background: radial-gradient(circle, var(--m3d-accent) 0 4px, transparent 4.5px);
    }

    &[aria-disabled='true'] {
      opacity: 0.4;
      cursor: default;
    }

    &:focus-visible {
      outline: 3px solid var(--m3d-focus-ring);
      outline-offset: 2px;
    }
  }
}

.connection-badge-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 18px;
  padding: 0 7px 0 6px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-fill);
  color: var(--m3d-text-muted);
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;

  &__dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentcolor;
  }

  &__pin {
    width: 11px;
    height: 11px;
  }

  &__spinner {
    width: 9px;
    height: 9px;
    border: 1.5px solid currentcolor;
    border-top-color: transparent;
    border-radius: 50%;
    animation: connection-spin 0.9s linear infinite;
  }

  &--active {
    background: color-mix(in srgb, var(--m3d-success) 16%, transparent);
    color: var(--m3d-success);
  }

  &--standby,
  &--connecting,
  &--pairing,
  &--connected,
  &--held,
  &--recommended {
    background: var(--m3d-accent-soft);
    color: var(--m3d-accent);
  }

  &--reconnecting {
    background: color-mix(in srgb, var(--m3d-warning) 16%, transparent);
    color: var(--m3d-warning);
  }

  &--unavailable {
    color: var(--m3d-text-subtle);
  }
}

@keyframes connection-spin {
  to { transform: rotate(360deg); }
}

@media (prefers-reduced-motion: reduce) {
  .connection-badge-pill__spinner {
    animation: none;
  }
}

.m3d-reduced-motion .connection-badge-pill__spinner {
  animation: none;
}
</style>
