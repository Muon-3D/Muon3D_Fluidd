<template>
  <span
    class="number-actions"
    data-tid="number-actions"
    @keydown.esc.stop.prevent="$emit('discard')"
    @mousedown.prevent
    @click.stop
  >
    <span class="number-actions__info">
      <strong
        v-if="pending"
        role="status"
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
      @keydown.shift.tab.prevent="$emit('back')"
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
      @keydown.tab.exact="$emit('back')"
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
import { pauseTaps, stopTargets } from '@/services/control/pause-taps'

@Component
export default class NumberActions extends Vue {
  @Prop(Boolean) readonly pending!: boolean
  @Prop(String) readonly now!: string
  @Prop(Object) readonly words!: Record<string, string>
  @Prop(String) readonly error!: string
  @Prop(String) readonly errorId!: string

  resize?: ResizeObserver
  visibility?: IntersectionObserver

  send () {
    pauseTaps()
    this.$emit('send')
  }

  mounted () {
    const bubble = this.$el as HTMLElement
    const field = bubble.closest<HTMLElement>('.po__axis, .numfield')!
    const row = field.closest('.heat__stepper, .ht__row, .crow, tr') ?? field
    const page = field.closest('.muon-content')
    if (!page) return
    page.appendChild(bubble)

    const place = () => {
      const bounds = page.getBoundingClientRect()
      const box = field.getBoundingClientRect()
      const { top, bottom } = row.getBoundingClientRect()
      const { width, height } = bubble.getBoundingClientRect()
      const centre = box.left + box.width / 2
      const left = Math.max(bounds.left + 6, Math.min(centre - width / 2, bounds.right - width - 6))
      const obstacles = Array.from(page.querySelectorAll(`${stopTargets}, [data-cooling], [data-tid="cool-down"], [data-tid="heater-off"], .heat__step`))
        .map(el => el.getBoundingClientRect()).filter(r => r.width && r.left < left + width && r.right > left)
      const free = (y: number) => obstacles.every(r => r.bottom <= y || r.top >= y + height)
      const below = [bottom, ...obstacles.map(r => r.bottom)].filter(y => y >= bottom).sort((a, b) => a - b)
        .map(y => y + 8).find(free)!
      const above = [top, ...obstacles.map(r => r.top)].filter(y => y <= top).sort((a, b) => b - a)
        .map(y => y - height - 8).find(y => y >= bounds.top && free(y))
      const y = below + height <= bounds.bottom ? below : above ?? below
      bubble.style.left = `${left - bounds.left}px`
      bubble.style.top = `${y - bounds.top}px`
      bubble.style.setProperty('--tip', `${Math.max(24, Math.min(centre - left, width - 24))}px`)
      bubble.classList.toggle('number-actions--above', y < top)
    }
    place()
    this.resize = new ResizeObserver(place)
    for (const el of [field, row, page, bubble]) this.resize.observe(el)
    const bar = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().height ?? 0
    this.visibility = new IntersectionObserver(([entry]) => {
      bubble.style.visibility = entry.isIntersecting ? '' : 'hidden'
    }, { rootMargin: `-${bar('.app-header')}px 0px -${bar('.app-tab-bar__tabs')}px` })
    this.visibility.observe(field)
    bubble.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }

  beforeDestroy () {
    this.resize?.disconnect()
    this.visibility?.disconnect()
    this.$el.remove()
  }
}
</script>

<style scoped lang="scss">
.number-actions {
  position: absolute;
  z-index: 1;
  max-width: calc(100% - 12px);
  scroll-margin-block: 72px 96px;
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
    width: 130px;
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
