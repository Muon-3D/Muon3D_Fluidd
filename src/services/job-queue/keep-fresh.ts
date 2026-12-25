/**
 * Keeps a queue list that is on screen current (KAN-13309). Moving a job sends no
 * notice to other windows, so the queue is read again every few seconds and on
 * coming back to the window, while somebody is looking. It only reads.
 */
import { SocketActions } from '@/api/socketActions'
import { visibleInterval } from '@/util/visible-interval'

export const QUEUE_REFRESH_MS = 5000
/** A read with no answer after this no longer holds back the next. */
export const QUEUE_REFRESH_GIVE_UP_MS = 15_000

type Status = { queue_state?: string, queued_jobs?: Array<{ job_id: string }> }

/** Only a change of the jobs or the state is taken: the list and its ticks are not redrawn for nothing. */
const shape = (queue: Status) => JSON.stringify([queue.queue_state, (queue.queued_jobs ?? []).map(job => job.job_id)])

let holders = 0
let stop: (() => void) | null = null
/** Reads are numbered: an answer older than one already taken is dropped. */
let sent = 0
let taken = 0
let asking = 0
let dragging = false
/** An answer that came during a drag, taken when the drag ends. */
let held: (() => void) | null = null

/** A row is being dragged: the list is not changed under it. */
export function setQueueDrag (active: boolean) {
  dragging = active
  if (active) return
  const apply = held
  held = null
  apply?.()
}

async function refresh (store: any) {
  if (document.visibilityState === 'hidden' || asking) return
  if (!store.getters['server/componentSupport']('job_queue')) return
  const mine = ++sent
  asking = mine
  const release = () => { if (asking === mine) asking = 0 }
  const giveUp = setTimeout(release, QUEUE_REFRESH_GIVE_UP_MS)
  try {
    const printer = store.state.config.apiUrl
    // What the list held when asked. Anything that replaces it meanwhile is newer than this answer.
    const { queued_jobs: jobs, queue_state: state } = store.state.jobQueue
    const answer = await SocketActions.serverJobQueueRead() as Status | undefined
    if (!answer || !Array.isArray(answer.queued_jobs)) return
    const apply = () => {
      if (mine < taken || store.state.config.apiUrl !== printer) return
      if (store.state.jobQueue.queued_jobs !== jobs || store.state.jobQueue.queue_state !== state) return
      taken = mine
      if (shape(answer) !== shape(store.state.jobQueue)) store.dispatch('jobQueue/onJobQueueStatus', answer)
    }
    if (dragging) held = apply
    else apply()
  } finally {
    clearTimeout(giveUp)
    release()
  }
}

/** Drops whatever is still out: its answer is not taken. */
function forget () {
  taken = sent + 1
  sent = taken
  asking = 0
  held = null
}

/** Reads on a timer while the page is seen, starting afresh for each printer. */
function start (store: any): () => void {
  const now = () => { refresh(store).catch(() => {}) }
  let timer: (() => void) | null = null
  const halt = () => {
    timer?.()
    timer = null
  }
  const run = () => {
    halt()
    if (document.visibilityState !== 'hidden') timer = visibleInterval(now, QUEUE_REFRESH_MS)
  }
  const visibility = () => {
    if (document.visibilityState === 'hidden') {
      halt()
    } else if (!timer) {
      run()
      now()
    }
  }
  const unwatch: (() => void) | undefined = store.watch?.(
    (state: any) => state.config.apiUrl,
    () => {
      forget()
      run()
    }
  )
  window.addEventListener('focus', now)
  document.addEventListener('visibilitychange', visibility)
  run()
  return () => {
    halt()
    unwatch?.()
    window.removeEventListener('focus', now)
    document.removeEventListener('visibilitychange', visibility)
    forget()
    dragging = false
  }
}

/** Called by each list while it is shown. Returns the function that ends it. */
export function keepQueueFresh (store: any): () => void {
  if (holders++ === 0) stop = start(store)
  let holding = true
  return () => {
    if (!holding) return
    holding = false
    if (--holders === 0) {
      stop?.()
      stop = null
    }
  }
}
