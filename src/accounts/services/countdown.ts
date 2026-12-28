export function retryDuration (seconds: number): number {
  return Number.isFinite(seconds) ? Math.max(0, seconds) : 0
}

export function announcementMilestone (seconds: number): number {
  if (seconds > 60) return Math.ceil(seconds / 60) * 60
  return Math.ceil(seconds / 15) * 15
}

export function announce (seconds: number): string {
  if (seconds <= 0) return ''
  if (seconds >= 60) {
    const minutes = Math.ceil(seconds / 60)
    return minutes === 1 ? '1 minute left' : `${minutes} minutes left`
  }
  return seconds === 1 ? '1 second left' : `${seconds} seconds left`
}

export function clockText (seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
