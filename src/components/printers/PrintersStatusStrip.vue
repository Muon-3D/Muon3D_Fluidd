<template>
  <div
    v-if="items.length"
    class="pstrip"
    role="group"
    aria-label="Filter printers by status"
    data-tid="printers-strip"
  >
    <template v-for="(item, index) in filters">
      <span
        v-if="index > 0"
        :key="`sep-${item.id}`"
        class="pstrip__sep"
        aria-hidden="true"
      >·</span>
      <button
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
        <span>{{ item.before }}<span class="pstrip__count">{{ item.count }}</span>{{ item.after }}</span>
      </button>
    </template>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { GridFilter, StripItem } from '@/services/printers-page/grid'

/**
 * One-line status strip above the printer grid (V3-SPEC §1.6):
 * e.g. "2 printing · 1 finishing in 14 min · 1 needs attention · 3 idle".
 * Each item filters the grid; clicking the active filter returns to All.
 */
@Component({})
export default class PrintersStatusStrip extends Vue {
  @Prop({ type: Array, required: true })
  readonly items!: StripItem[]

  @Prop({ type: String, default: 'all' })
  readonly value!: GridFilter

  get filters () {
    // The optional job filters can come and go without moving Offline.
    const items = [...this.items]
    const offline = items.findIndex(item => item.id === 'offline')
    if (offline > 2) items.splice(2, 0, ...items.splice(offline, 1))
    return items.map(item => {
      const count = String(item.count)
      const at = item.label.indexOf(count)
      return { ...item, before: item.label.slice(0, at), after: item.label.slice(at + count.length) }
    })
  }

  onSelect (id: GridFilter) {
    const next: GridFilter = id !== 'all' && this.value === id ? 'all' : id
    this.$emit('input', next)
  }
}
</script>

<style lang="scss" scoped>
  .pstrip {
    display: flex;
    align-items: center;
    gap: 6px;
    // One line, whatever the printers report: a second one would push them down under a finger (KAN-13648). What has no
    // room is a swipe away. The padding leaves room for the ring of a focused filter.
    min-width: 0;
    margin: -4px 0;
    padding: 4px;
    overflow-x: auto;
    scrollbar-width: none;

    &::-webkit-scrollbar { display: none; }
  }

  .pstrip__sep {
    color: var(--m3d-text-subtle);
    font-size: 13px;
    user-select: none;
  }

  .pstrip__item {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 7px;
    min-height: 30px;
    padding: 0 12px;
    border: 1px solid transparent;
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
      border-color var(--m3d-motion-fast, 160ms) var(--m3d-ease-standard, ease),
      color var(--m3d-motion-fast, 160ms) var(--m3d-ease-standard, ease);

    &:hover {
      background: var(--m3d-fill-strong, var(--m3d-hover));
    }

    &:focus-visible {
      outline: 2px solid var(--m3d-accent);
      outline-offset: 2px;
    }
  }

  .pstrip__count {
    display: inline-block;
    min-width: 3ch;
    text-align: center;
  }

  .pstrip__item--active {
    border-color: var(--m3d-accent);
    background: var(--m3d-accent-soft);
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
  .pstrip__item--warn .pstrip__dot { background: var(--m3d-warning); }
  .pstrip__item--err .pstrip__dot { background: var(--m3d-danger); }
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
