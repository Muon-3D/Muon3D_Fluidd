<template>
  <section class="psec">
    <div class="psec__head">
      <slot name="title">
        <h2
          class="psec__name"
          :class="{ 'psec__name--muted': muted }"
        >
          {{ title }}
        </h2>
      </slot>
      <span
        v-if="count != null"
        class="psec__count-wrap"
      >
        <span
          class="psec__dot"
          aria-hidden="true"
        >·</span>
        <span
          class="psec__count"
          data-tid="section-count"
        >{{ count }}</span>
      </span>
      <slot name="after" />
      <span
        class="psec__rule"
        aria-hidden="true"
      />
      <span
        v-if="note"
        class="psec__note"
      >{{ note }}</span>
      <slot name="actions" />
    </div>
    <slot />
  </section>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'

/** A section of the All printers page: a title, a muted count, an optional note on the right, then its content. */
@Component({})
export default class PrintersSection extends Vue {
  @Prop({ type: String, default: '' })
  readonly title!: string

  @Prop({ type: Number, default: null })
  readonly count!: number | null

  @Prop({ type: String, default: '' })
  readonly note!: string

  @Prop({ type: Boolean })
  readonly muted?: boolean
}
</script>

<style lang="scss" scoped>
  .psec {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    border-radius: 26px;
    transition: box-shadow var(--m3d-duration-fast) var(--m3d-ease);
  }

  .psec__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
  }

  // Storyboard bench heading (2.14/2.15c): 17px/600 in a 20px-high line.
  .psec__name {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    line-height: 20px;
    letter-spacing: -0.01em;
  }

  .psec__name--muted { color: var(--m3d-text-muted); }

  .psec__count-wrap {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--m3d-text-muted);
    font-size: 13px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }

  .psec__dot {
    color: var(--m3d-text-subtle);
  }

  .psec__count,
  .psec__note {
    color: var(--m3d-text-muted);
    font-variant-numeric: tabular-nums;
  }

  .psec__note { font-size: 13px; }

  // Plate-line rule extending across the bench heading (V3-SPEC §1.6).
  .psec__rule {
    flex: 1 1 24px;
    height: 1px;
    background: var(--m3d-accent-line, var(--m3d-border));
    opacity: 0.6;
  }

  @media (max-width: 699px) {
    .psec__name { font-size: 16px; }
    .psec__note { display: none; }
  }
</style>
