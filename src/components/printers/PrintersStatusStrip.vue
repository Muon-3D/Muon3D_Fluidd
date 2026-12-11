<template>
  <div
    v-if="items.length"
    class="pstrip"
    role="group"
    aria-label="Filter printers by status"
    data-tid="printers-strip"
  >
    <button
      v-for="item in items"
      :key="item.id"
      type="button"
      class="pstrip__item"
      :class="[
        `pstrip__item--${item.tone}`,
        { 'pstrip__item--active': value === item.id }
      ]"
      :aria-pressed="value === item.id ? 'true' : 'false'"
      :data-tid="`strip-${item.id}`"
      @click="onSelect(item.id)"
    >
      <span
        v-if="item.tone !== 'all'"
        class="pstrip__dot"
        aria-hidden="true"
      />
      <span>{{ item.label }}</span>
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { GridFilter, StripItem } from '@/services/printers-page/grid'

/**
 * Status chips above the printer grid (storyboard 2.1): a 48 px band,
 * e.g. "All · 3", "1 printing · done 15:47", "1 idle", "1 offline".
 * Each chip filters the grid by state; All is the default, and clicking
 * the active chip returns to All.
 */
@Component({})
export default class PrintersStatusStrip extends Vue {
  @Prop({ type: Array, required: true })
  readonly items!: StripItem[]

  @Prop({ type: String, default: 'all' })
  readonly value!: GridFilter

  onSelect (id: GridFilter) {
    const next: GridFilter = id !== 'all' && this.value === id ? 'all' : id
    this.$emit('input', next)
  }
}
</script>

<style lang="scss" scoped>
  // Storyboard 2.1 .cstrip: 48 px tall (14 + 30 + 4), 8 px gaps, chips 30 px.
  // The page container already gives the 24 px side margin, so no side padding here.
  // One row that scrolls sideways on a phone rather than wrapping.
  .pstrip {
    box-sizing: border-box;
    display: flex;
    flex-wrap: nowrap;
    align-items: flex-start;
    gap: 8px;
    height: 48px;
    padding: 14px 0 4px;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;

    &::-webkit-scrollbar { display: none; }
  }

  .pstrip__item {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 7px;
    height: 30px;
    padding: 0 12px;
    border: 0;
    border-radius: 999px;
    background: var(--m3d-fill, var(--m3d-surface-2));
    color: var(--m3d-text);
    font-size: 13px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color var(--m3d-motion-fast, 160ms) var(--m3d-ease-standard, ease),
      color var(--m3d-motion-fast, 160ms) var(--m3d-ease-standard, ease);

    &:hover {
      background: var(--m3d-fill-strong, var(--m3d-hover));
    }

    &:focus-visible {
      outline: 2px solid var(--m3d-accent);
      outline-offset: 2px;
    }
  }

  // Selected (storyboard 2.1's All chip): same fill, weight 600 only.
  .pstrip__item--active {
    font-weight: 600;
  }

  .pstrip__dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--m3d-text-muted);
    flex: none;
  }

  .pstrip__item--run .pstrip__dot { background: var(--m3d-accent); }
  .pstrip__item--ok .pstrip__dot { background: var(--m3d-success); }
  .pstrip__item--off .pstrip__dot { background: var(--m3d-text-subtle); }

  @media (prefers-reduced-motion: reduce) {
    .pstrip__item {
      transition: none;
    }
  }

  .m3d-reduced-motion .pstrip__item {
    transition: none;
  }
</style>
