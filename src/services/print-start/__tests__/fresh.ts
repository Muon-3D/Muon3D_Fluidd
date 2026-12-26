/**
 * A printer's answer to START_CHECK_QUERY, for specs of the paths that start a print. It answers the read of the
 * queue too (an empty one), so one mock serves both reads.
 */
export const fresh = (state = 'standby', paused = false, filename = '') => ({
  status: 200,
  data: { result: { status: { print_stats: { state, filename }, pause_resume: { is_paused: paused } }, queued_jobs: [], queue_state: 'ready' } }
})

/** The reads of the printer itself among a mocked get's calls: the queue is read beside each. */
export const checks = (read: { mock: { calls: unknown[][] } }) => read.mock.calls.filter(call => String(call[0]).startsWith('/printer/'))
