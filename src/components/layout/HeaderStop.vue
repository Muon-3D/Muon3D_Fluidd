<template>
  <button
    v-stop-on-landing
    v-stop-press="aim"
    type="button"
    class="header-stop"
    :aria-label="words"
    :title="words"
    data-tid="header-stop"
    @mousedown.prevent
    @pointerenter="look"
    @focus="look"
    @keydown.enter="$event.repeat && $event.preventDefault()"
  >
    <!-- "estop" is the stop's name wherever it is offered, this button and the menus' entry alike. -->
    <span
      class="header-stop__stop"
      :class="{ 'app-header__estop--point': point }"
      data-tid="estop"
    >
      <stop-octagon />
      <span class="header-stop__label">Emergency stop</span>
    </span>
  </button>
</template>

<script lang="ts">
import { watchSyncEffect } from 'vue'
import { stopOnLanding } from '@/directives/stop-on-landing'
import stopPress, { type Shot } from '@/directives/stop-press'
import { Component, Prop, Vue } from 'vue-property-decorator'
import StopOctagon from './StopOctagon.vue'

@Component({ components: { StopOctagon }, directives: { stopOnLanding, stopPress } })
export default class HeaderStop extends Vue {
  @Prop({ type: Function }) readonly hideWhen?: () => boolean

  mounted () {
    // Apply the observer's decision to the reserved button in the same microtask.
    const button = this.$el as HTMLElement
    watchSyncEffect(() => {
      const hidden = !!this.hideWhen?.()
      button.style.visibility = hidden ? 'hidden' : ''
      button.toggleAttribute('inert', hidden)
      if (hidden) {
        button.setAttribute('tabindex', '-1')
        button.setAttribute('aria-hidden', 'true')
      } else {
        button.removeAttribute('tabindex')
        button.removeAttribute('aria-hidden')
      }
    })
  }

  /** The printer a press goes to now. */
  @Prop({ type: Function, default: () => '' }) readonly nameOf!: () => string

  /** The send for the printer of this moment, taken as the button goes down (stop-press.ts). */
  @Prop({ type: Function, required: true }) readonly aim!: () => Shot

  /** Pointed at for a moment, when a press elsewhere could not stop anything (KAN-13515). */
  @Prop({ type: Boolean, default: false }) readonly point!: boolean

  seen = 0

  /** The name may have been learned since it was last read. */
  look () {
    this.seen++
  }

  get words (): string {
    const name = this.seen >= 0 && this.$route?.fullPath !== undefined ? this.nameOf() : ''
    return name ? `Emergency stop ${name}` : 'Emergency stop'
  }
}
</script>

<style lang="scss" scoped>
  .header-stop {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: 48px;
    height: 48px;
    border-radius: var(--m3d-radius-pill);
    color: var(--m3d-text);
    // Its press shows at once: nothing of it eases in.
    transition-property: background-color;

    &__stop { display: contents; }

    &:hover { background: var(--m3d-hover); }
    &:focus-visible { outline: 3px solid var(--m3d-focus-ring); outline-offset: 2px; }
  }

  .header-stop__label {
    display: none;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
  }

  // Wide windows only: the label takes room that names and buttons need on anything narrower.
  @media (min-width: 1264px) {
    .header-stop { padding: 0 12px 0 10px; }
    .header-stop__label { display: inline; }
  }
</style>
