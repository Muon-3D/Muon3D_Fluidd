<template>
  <span
    class="number-actions"
    :class="{ 'number-actions--notice': !field.open }"
    :style="{ minHeight: kept ? kept + 'px' : undefined }"
    :data-axis="field.axis"
    data-tid="number-actions"
    @keydown.esc.stop.prevent="field.cancel()"
    @mousedown.prevent
    @click.stop
  >
    <span
      v-if="!field.open"
      class="number-actions__info"
      role="status"
    >{{ field.notice }}</span>
    <span
      v-else
      class="number-actions__info"
    >
      <!-- Leaving the field adds no line, its place is kept: nothing below may move away from under a press. -->
      <span
        v-if="field.invalid"
        :id="field.errorId"
        role="status"
      >{{ field.error }}</span>
      <template v-else>
        <strong
          :class="{ 'number-actions__kept': !field.pending }"
          role="status"
        >{{ field.unsent }}</strong>
        <span>{{ field.now }}</span>
      </template>
    </span>
    <button
      v-if="field.open"
      type="button"
      class="number-actions__send"
      data-tid="number-send"
      :aria-label="field.words.send"
      @click="press(true)"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
      ><path d="M5 12l4.5 4.5L19 7" /></svg>
    </button>
    <button
      v-if="field.pending"
      type="button"
      class="number-actions__discard"
      data-tid="number-discard"
      :aria-label="field.words.discard"
      @click="press(false)"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
      ><path d="M6 6l12 12M6 18L18 6" /></svg>
    </button>
  </span>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { dropNumberPress } from '@/services/control/number-press'
import type NumberField from './NumberField.vue'

@Component
export default class NumberActions extends Vue {
  @Prop(Object) readonly field!: NumberField

  /** How high it was as its number ended: the notice takes that room, so nothing below it moves. */
  kept = 0

  press (send: boolean) {
    const place = this.$el.getBoundingClientRect()
    if (send) this.field.commit()
    else this.field.cancel()
    if (!this.field.open) dropNumberPress(place)
  }

  mounted () { this.reveal() }

  @Watch('field.open')
  reveal () {
    // Before the page is drawn anew.
    this.kept = this.field.open ? 0 : (this.$el as HTMLElement).offsetHeight
    if (!this.field.open) return
    this.$nextTick(() => {
      const el = this.$el as HTMLElement
      const viewport = window.visualViewport
      if (viewport) el.style.scrollMarginBottom = Math.max(80, window.innerHeight - viewport.height - viewport.offsetTop + 8) + 'px'
      el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    })
  }
}
</script>

<style scoped lang="scss">
.number-actions {
  box-sizing: border-box; display: grid; grid-template-columns: minmax(0, 1fr) 44px 44px; align-items: center; column-gap: 4px;
  width: min(100%, 248px); margin: 10px 0 0 auto; padding: 4px 5px 4px 16px; scroll-margin-block: 72px 80px;
  border: 1px solid var(--m3d-border); border-radius: 28px;
  background: var(--m3d-glass-thick, var(--m3d-raised)); backdrop-filter: var(--m3d-glass-filter, blur(20px));
  box-shadow: var(--m3d-shadow-float); color: var(--m3d-text);
  font: 400 12px/17px var(--m3d-font-sans, sans-serif); text-align: left; white-space: normal; overflow-wrap: anywhere; cursor: default;

  &::before {
    content: ""; grid-area: 1 / 1 / 2 / -1; align-self: start; margin: -10px 0 0 var(--tip, 62%);
    width: 10px; height: 10px; background: inherit; border: solid var(--m3d-border); border-width: 1px 0 0 1px;
    transform: translateX(-50%) rotate(45deg);
  }
  &[data-axis="X"] { margin-left: 0; --tip: calc(100cqi / 6 - 18px); }
  &[data-axis="Y"] { margin-inline: auto; --tip: 48%; }
  &[data-axis="Z"] { --tip: calc(100% - 100cqi / 6 + 7px); }

  // As high as with its buttons: a number that ends by itself moves nothing below it.
  &--notice .number-actions__info { grid-column: 1 / -1; padding-right: 11px; text-align: center; }
  &--notice::before { align-self: center; width: 0; height: 44px; margin: 0; border: 0; transform: none; }
  &__info { display: flex; flex-direction: column; grid-area: 1 / 1; min-width: 0; }
  strong { color: var(--m3d-warning); font-weight: 650; }
  &__kept { visibility: hidden; }
  &__kept + span { transform: translateY(-50%); }

  button { display: inline-grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; touch-action: manipulation; }
  &__send { grid-area: 1 / 3; background: var(--m3d-accent); color: var(--m3d-on-accent, #102726); }
  &__discard { grid-area: 1 / 2; color: var(--m3d-text-muted); }
  svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
  &__discard svg { width: 17px; height: 17px; stroke-width: 2; }
}

@container tile (max-width: 200px) {
  .number-actions {
    padding-inline: 4px;
    &__info { grid-column: 1 / -1; justify-content: center; min-height: 46px; text-align: center; padding: 6px 2px; }
    button { grid-row: 2; }
    &--notice::before { grid-row: 2; }
  }
}
</style>
