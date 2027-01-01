<template>
  <span
    class="number-actions"
    data-tid="number-actions"
    popover="manual"
    @mousedown.prevent
    @click.stop
  >
    <span class="number-actions__info">
      <strong
        v-if="pending"
        aria-hidden="true"
      >{{ words.pending }}</strong>
      <span>{{ now }}</span>
      <span
        v-if="error"
        :id="errorId"
        role="status"
      >{{ error }}</span>
    </span>
    <button
      type="button"
      class="number-actions__send"
      data-tid="number-send"
      :aria-label="words.send"
      @click="send"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
      ><path d="M5 12l4.5 4.5L19 7" /></svg>
    </button>
    <button
      v-if="pending"
      type="button"
      class="number-actions__discard"
      data-tid="number-discard"
      :aria-label="words.discard"
      @click="$emit('discard')"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
      ><path d="M6 6l12 12M6 18L18 6" /></svg>
    </button>
  </span>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { dropPressAt } from '@/services/control/second-press'

@Component
export default class NumberActions extends Vue {
  @Prop(Boolean) readonly pending!: boolean
  @Prop(String) readonly now!: string
  @Prop(Object) readonly words!: Record<string, string>
  @Prop(String) readonly error!: string
  @Prop(String) readonly errorId!: string

  observer?: ResizeObserver

  send (event: MouseEvent) {
    // A second tap can land on the control that was under the tick.
    if (event.detail) dropPressAt((event.currentTarget as HTMLElement).getBoundingClientRect())
    this.$emit('send')
  }

  onKey (event: Event) {
    if (event instanceof KeyboardEvent && event.key === 'Escape' && event.target === document.body) this.$emit('discard')
  }

  // Keep the buttons in tab order beside the input, outside tile clipping.
  mounted () {
    const bubble = this.$el as HTMLElement
    if (bubble.isConnected) bubble.showPopover?.()
    this.reveal()
    this.listen('addEventListener')
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(this.place)
      this.observer.observe(bubble)
      this.observer.observe(this.anchor)
    }
  }

  beforeDestroy () {
    this.listen('removeEventListener')
    this.observer?.disconnect()
  }

  listen (method: 'addEventListener' | 'removeEventListener') {
    window[method]('keydown', this.onKey)
    window[method]('scroll', this.place, true)
    window[method]('resize', this.reveal)
    window.visualViewport?.[method]('scroll', this.place)
    window.visualViewport?.[method]('resize', this.reveal)
  }

  get anchor () {
    return this.$el.closest<HTMLElement>('.po__axis, .heat__stepper') ?? this.$el.closest<HTMLElement>('.numfield')!
  }

  // Make room when the keyboard appears, without fighting manual scrolling.
  reveal () { this.layout(true) }

  place () { this.layout(false) }

  layout (reveal: boolean) {
    const bubble = this.$el as HTMLElement
    const box = this.anchor.getBoundingClientRect()
    const view = window.visualViewport
    const x = view?.offsetLeft ?? 0
    const y = view?.offsetTop ?? 0
    const width = view?.width ?? window.innerWidth
    const height = view?.height ?? window.innerHeight
    const top = Math.max(y, document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0) + 6
    const tabs = document.querySelector('.app-tab-bar__tabs')?.getBoundingClientRect()
    const bottom = Math.min(y + height, tabs?.height ? tabs.top : Infinity) - 6

    bubble.style.maxWidth = `${width - 12}px`
    const rect = bubble.getBoundingClientRect()
    const field = bubble.closest('.numfield')?.getBoundingClientRect() ?? box
    const centre = field.left + field.width / 2
    const left = Math.max(x + 6, Math.min(centre - rect.width / 2, x + width - rect.width - 6))
    const obstacles = (selector: string) => Array.from(document.querySelectorAll(selector))
      .map(el => el.getBoundingClientRect())
      .filter(r => r.width && r.left < left + rect.width && r.right > left && r.bottom > top && r.top < bottom)
    const keepClear = obstacles('[data-tid="estop"], [data-tid$="-stop"], .heat__step')
    const nearby = obstacles('.hp__presets, .heat__material, .numfield')
    const below = box.bottom + 8
    const above = box.top - rect.height - 8
    const alternatives = [...keepClear, ...nearby].flatMap(r => [r.bottom + 8, r.top - rect.height - 8])
    const distance = (t: number) => Math.min(Math.abs(t - below), Math.abs(t - above))
    alternatives.sort((a, b) => distance(a) - distance(b))
    const overlaps = (t: number, r: DOMRect) => r.bottom > t && r.top < t + rect.height
    const choices = [below, above, ...alternatives, top, bottom - rect.height].filter(t =>
      t >= top && t + rect.height <= bottom && !overlaps(t, box) && !keepClear.some(r => overlaps(t, r)))
    const pos = choices.find(t => !nearby.some(r => overlaps(t, r))) ?? choices[0]

    if (reveal && field.width && this.anchor.contains(document.activeElement) &&
        (field.bottom > bottom || field.top < top || pos === undefined)) {
      window.scrollBy(0, field.top + field.height / 2 - (top + bottom - rect.height - 8) / 2)
      this.place()
      return
    }
    const visible = pos !== undefined && box.width > 0 && box.bottom > top && box.top < bottom
    bubble.style.visibility = visible ? 'visible' : 'hidden'
    bubble.style.left = `${left}px`
    bubble.style.top = `${pos ?? top}px`
    bubble.style.setProperty('--tip', `${Math.max(24, Math.min(centre - left, rect.width - 24))}px`)
    bubble.classList.toggle('number-actions--above', pos !== undefined && pos < box.top)
  }
}
</script>

<style scoped lang="scss">
.number-actions {
  position: fixed;
  inset: auto;
  z-index: 4;
  display: flex;
  align-items: center;
  gap: 4px;
  width: max-content;
  margin: 0;
  padding: 4px 5px 4px 16px;
  border: 1px solid var(--m3d-border);
  border-radius: 28px;
  background: var(--m3d-glass-thick, var(--m3d-raised));
  backdrop-filter: var(--m3d-glass-filter, blur(20px));
  box-shadow: var(--m3d-shadow-float);
  color: var(--m3d-text);
  overflow: visible;
  text-align: left;
  font: 400 12px/17px var(--m3d-font-sans, sans-serif);
  cursor: default;

  &::before {
    content: "";
    position: absolute;
    left: var(--tip);
    top: -6px;
    width: 10px;
    height: 10px;
    background: inherit;
    border: solid var(--m3d-border);
    border-width: 1px 0 0 1px;
    transform: translateX(-50%) rotate(45deg);
  }

  &--above::before { top: auto; bottom: -6px; transform: translateX(-50%) rotate(225deg); }

  &__info {
    display: flex;
    flex-direction: column;
    width: 98px;
    min-width: 0;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  strong { color: var(--m3d-warning); font-weight: 650; }

  button {
    display: inline-grid;
    place-items: center;
    width: 44px;
    height: 44px;
    flex: none;
    border-radius: 50%;
    touch-action: manipulation;
  }

  &__send {
    order: 1;
    background: var(--m3d-accent);
    color: var(--m3d-on-accent, #102726);
    &:last-child { margin-left: 48px; }
  }

  &__discard { color: var(--m3d-text-muted); }
  svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
  &__discard svg { width: 17px; height: 17px; stroke-width: 2; }
}
</style>
