<template>
  <p
    v-if="stood"
    class="stop-no-way"
  >
    <!-- The room of the longer wording, so that "may not" turning into "can't" moves nothing (KAN-15010). -->
    <span
      class="stop-no-way__words stop-no-way__held"
      aria-hidden="true"
      :data-words="roomWords"
    />
    <span
      v-if="none && !noticed"
      class="stop-no-way__words"
      data-tid="stop-no-way"
    >{{ words }}</span>
    <!-- The words are gone, and their room stays: nothing under a finger moves. -->
    <span
      v-else
      class="stop-no-way__words stop-no-way__held"
      aria-hidden="true"
      :data-words="words"
    />
  </p>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { noticeShowsFor, stopHasNoWay, type StopTarget } from '@/services/control/emergency-stop'
import { noWayLine } from './stop-words'
import { discoveryState } from '@/services/muon-cloud/discovery'

/** Some of what says a way exists is told to no screen, so it is looked at again this often. */
const LOOK_MS = 1000

/**
 * Beside a stop that nothing from this page can carry to its printer (KAN-14730): said before anyone presses it. The stop
 * stays where it is and can be pressed. The words go the moment a way exists, and while the notice says what became of a
 * press; the room they took stays. In a menu (`open` given) whether there is room is decided once, as it opens.
 */
@Component
export default class NoWayLine extends Vue {
  /** Who the stop beside it would be for, as a press would take it now. */
  @Prop({ type: Function, required: true }) readonly target!: () => StopTarget | null

  @Prop({ type: String, required: true }) readonly name!: string

  /** Whether the menu the line is in is open; null where it is in no menu. */
  @Prop({ default: null }) readonly open!: boolean | null

  looked = 0
  timer: number | null = null

  /** The room for the line is there. */
  stood = false

  get none (): boolean {
    // Reading the count makes this be worked out again at each look.
    if (this.looked < 0) return false
    try {
      const target = this.target()
      // Early: the line need not wait for this network's list where no plain address can be reached (KAN-15010).
      return !!target && stopHasNoWay(target, true)
    } catch (error) {
      console.error('Emergency stop: the line beside it could not be judged', error)
      return false
    }
  }

  get noticed (): boolean {
    try {
      const target = this.target()
      return !!target && noticeShowsFor(target)
    } catch {
      return false
    }
  }

  /** The first read of this network's list has neither finished nor failed: it may still bring a way (KAN-15010). */
  get listPending (): boolean {
    return !discoveryState.cloudFailed && !(discoveryState.cloudChecked && discoveryState.cloudAt)
  }

  get words (): string {
    return noWayLine(this.name, this.listPending)
  }

  get roomWords (): string {
    const [maybe, fact] = [noWayLine(this.name, true), noWayLine(this.name)]
    return maybe.length >= fact.length ? maybe : fact
  }

  @Watch('none')
  onNone (none: boolean) {
    if (none && this.open === null) this.stood = true
  }

  /** Another printer on the same page is another line. */
  @Watch('name')
  onName () {
    if (this.open === null) this.stood = this.none
  }

  @Watch('open')
  onOpen (open: boolean) {
    if (!open) return
    this.looked += 1
    this.stood = this.none
  }

  created () {
    if (this.open !== false) this.stood = this.none
    this.timer = window.setInterval(() => { this.looked += 1 }, LOOK_MS)
  }

  beforeDestroy () {
    if (this.timer !== null) window.clearInterval(this.timer)
  }
}
</script>

<style scoped lang="scss">
  .stop-no-way {
    display: grid;
    margin: 0;
    padding: 6px 10px;
    color: var(--m3d-text);
    font-size: 13px;
    line-height: 1.4;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .stop-no-way__words {
    display: block;
    grid-area: 1 / 1;
  }

  .stop-no-way__held::after {
    content: attr(data-words);
    visibility: hidden;
  }
</style>
