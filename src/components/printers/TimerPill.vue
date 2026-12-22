<template>
  <span
    class="timer-pill"
    :class="{ 'timer-pill--plain': plain }"
    data-tid="timer-pill"
    aria-hidden="true"
    :title="paused ? 'Paused' : `Finishes at ${finish}`"
  >
    <span
      class="timer-pill__digits"
      data-tid="timer-remaining"
    >{{ remaining }}</span>
    <span v-if="plain">{{ paused ? 'paused' : `done ${finish}` }}</span>
    <span v-else><b>{{ paused ? 'paused' : 'left' }}</b> · done {{ paused ? '—' : finish }}</span>
  </span>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'

const SECOND = 1000
const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: false })
const day = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
const twoDigits = (value: number) => String(value).padStart(2, '0')

@Component({})
export default class TimerPill extends Vue {
  @Prop({ type: Number, required: true }) readonly secondsLeft!: number
  @Prop({ type: Number }) readonly reportedAt?: number
  @Prop({ type: Boolean }) readonly paused!: boolean
  /** In a table column headed "Time left": the digits and "done 15:47" with no pill around them (frame 2.10). */
  @Prop({ type: Boolean }) readonly plain!: boolean

  now = Date.now()
  reported = this.now
  interval: number | undefined = undefined

  get deadline () {
    return (this.reportedAt ?? this.reported) + this.secondsLeft * SECOND
  }

  get seconds () {
    return Math.max(0, Math.ceil(this.paused ? this.secondsLeft : (this.deadline - this.now) / SECOND))
  }

  get hours () { return Math.floor(this.seconds / 3600) }
  get minutes () { return Math.floor(this.seconds / 60) % 60 }

  get remaining () {
    return `${this.hours}:${twoDigits(this.minutes)}:${twoDigits(this.seconds % 60)}`
  }

  get finish () {
    const date = new Date(this.deadline)
    const time = clock.format(date)
    return date.toDateString() === new Date(this.now).toDateString() ? time : `${day.format(date)} ${time}`
  }

  mounted () {
    this.sync()
  }

  beforeDestroy () {
    window.clearInterval(this.interval)
  }

  @Watch('secondsLeft')
  @Watch('reportedAt')
  @Watch('paused')
  sync () {
    this.now = Date.now()
    this.reported = this.now
    window.clearInterval(this.interval)
    if (!this.paused) this.interval = window.setInterval(() => { this.now = Date.now() }, SECOND)
  }

  @Watch('remaining', { immediate: true })
  @Watch('finish')
  @Watch('paused')
  describe () {
    const left = `${this.hours} ${this.hours === 1 ? 'hour' : 'hours'} ${this.minutes} ${this.minutes === 1 ? 'minute' : 'minutes'} left`
    this.$emit('description', this.paused ? `${left}, paused` : `${left}, finishes at ${this.finish}`)
  }
}
</script>

<style lang="scss" scoped>
  .timer-pill {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    padding: 5px 10px 6px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface);
    color: var(--m3d-text-muted);
    font: 500 10px var(--m3d-font-mono);
    font-variant-numeric: tabular-nums;

    b {
      color: var(--m3d-accent);
      font-weight: inherit;
    }
  }

  .timer-pill--plain {
    align-items: flex-start;
    padding: 0;
    background: none;
  }

  .timer-pill__digits {
    color: var(--m3d-text);
    font-size: 15px;
  }
</style>
