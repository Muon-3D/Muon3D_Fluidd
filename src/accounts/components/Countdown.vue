<template>
  <span class="auth-countdown">
    <span aria-hidden="true">{{ time }}</span>
    <span
      class="auth-visually-hidden"
      aria-live="polite"
      aria-atomic="true"
    >{{ announcement }}</span>
  </span>
</template>

<script lang="ts">
import { defineComponent } from 'vue'

function retryDuration (seconds: number): number {
  return Number.isFinite(seconds) ? Math.max(0, seconds) : 0
}

function announcementMilestone (seconds: number): number {
  if (seconds > 60) return Math.ceil(seconds / 60) * 60
  return Math.ceil(seconds / 15) * 15
}

function announce (seconds: number): string {
  if (seconds <= 0) return ''
  if (seconds >= 60) {
    const minutes = Math.ceil(seconds / 60)
    return minutes === 1 ? '1 minute left' : `${minutes} minutes left`
  }
  return seconds === 1 ? '1 second left' : `${seconds} seconds left`
}

export default defineComponent({
  name: 'AuthCountdown',
  props: {
    retryAfterS: { type: Number, required: true }
  },
  emits: ['done'],
  data () {
    const seconds = Math.ceil(retryDuration(this.retryAfterS))
    return {
      deadline: 0,
      seconds,
      announcement: announce(seconds),
      timer: undefined as number | undefined
    }
  },
  computed: {
    time (): string {
      return `${Math.floor(this.seconds / 60)}:${String(this.seconds % 60).padStart(2, '0')}`
    }
  },
  watch: {
    retryAfterS: 'start'
  },
  mounted () {
    this.start()
  },
  beforeDestroy () {
    window.clearInterval(this.timer)
  },
  methods: {
    start () {
      window.clearInterval(this.timer)
      const duration = retryDuration(this.retryAfterS)
      this.deadline = Date.now() + duration * 1000
      this.seconds = Math.ceil(duration)
      this.announcement = announce(this.seconds)
      if (this.seconds === 0) this.$emit('done')
      else this.timer = window.setInterval(this.tick, 1000)
    },
    tick () {
      const previous = this.seconds
      this.seconds = Math.max(0, Math.ceil((this.deadline - Date.now()) / 1000))
      if (this.seconds === 0) {
        window.clearInterval(this.timer)
        this.announcement = ''
        this.$emit('done')
      } else if (announcementMilestone(previous) !== announcementMilestone(this.seconds)) {
        this.announcement = announce(this.seconds)
      }
    }
  }
})
</script>

<style lang="scss" scoped>
.auth-countdown {
  font-family: var(--m3d-font-mono);
  font-variant-numeric: tabular-nums;
}
</style>
