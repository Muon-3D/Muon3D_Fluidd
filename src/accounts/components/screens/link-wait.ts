import { computed, onBeforeUnmount, ref } from 'vue'
import { announce, announcementMilestone, clockText, retryDuration } from '../../services/countdown'

export interface LinkWait {
  total: number
  remaining: number
  text: string
  announcement: string
}

/** One deadline for the art panel, the instruction and the button, including repeated waits. */
export function useLinkWait () {
  const total = ref(0)
  const remaining = ref(0)
  const announcement = ref('')
  let timer: number
  function startWait (seconds: number) {
    window.clearInterval(timer)
    const duration = retryDuration(seconds)
    const deadline = Date.now() + duration * 1000
    remaining.value = total.value = Math.ceil(duration)
    announcement.value = announce(remaining.value)
    if (!duration) return
    timer = window.setInterval(() => {
      const last = remaining.value
      remaining.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      if (!remaining.value) window.clearInterval(timer)
      if (announcementMilestone(last) !== announcementMilestone(remaining.value)) {
        announcement.value = announce(remaining.value)
      }
    }, 1000)
  }
  onBeforeUnmount(() => window.clearInterval(timer))
  return {
    startWait,
    wait: computed<LinkWait>(() => ({
      total: total.value,
      remaining: remaining.value,
      text: clockText(remaining.value),
      announcement: announcement.value
    }))
  }
}
