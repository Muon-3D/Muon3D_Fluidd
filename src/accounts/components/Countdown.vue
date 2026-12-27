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

import { announce, announcementMilestone, clockText, retryDuration } from '../services/countdown'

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
      return clockText(this.seconds)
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
