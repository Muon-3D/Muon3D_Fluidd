<template>
  <p
    v-if="line"
    class="stop-no-way"
    data-tid="stop-no-way"
  >
    {{ line }}
  </p>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { noticeShowsFor, stopHasNoWay, type StopTarget } from '@/services/control/emergency-stop'
import { noWayLine } from './stop-words'

/** Some of what says a way exists is told to no screen, so it is looked at again this often. */
const LOOK_MS = 1000

/**
 * Beside a stop that nothing from this page can carry to its printer (KAN-14730): said before anyone presses it. The stop
 * stays where it is and can be pressed. Gone the moment a way exists, and while the notice says what became of a press.
 */
@Component
export default class NoWayLine extends Vue {
  /** Who the stop beside it would be for, as a press would take it now. */
  @Prop({ type: Function, required: true }) readonly target!: () => StopTarget | null

  @Prop({ type: String, required: true }) readonly name!: string

  looked = 0
  timer: number | null = null

  get line (): string {
    // Reading the count makes this be worked out again at each look.
    if (this.looked < 0) return ''
    try {
      const target = this.target()
      return target && stopHasNoWay(target) && !noticeShowsFor(target) ? noWayLine(this.name) : ''
    } catch (error) {
      console.error('Emergency stop: the line beside it could not be judged', error)
      return ''
    }
  }

  created () {
    this.timer = window.setInterval(() => { this.looked += 1 }, LOOK_MS)
  }

  beforeDestroy () {
    if (this.timer !== null) window.clearInterval(this.timer)
  }
}
</script>

<style scoped lang="scss">
  .stop-no-way {
    margin: 0;
    padding: 6px 10px;
    color: var(--m3d-text);
    font-size: 13px;
    line-height: 1.4;
    white-space: normal;
    overflow-wrap: anywhere;
  }
</style>
