/** A printer's answer to START_CHECK_QUERY, for specs of the paths that start a print. */
export const fresh = (state = 'standby', paused = false, filename = '') => ({
  status: 200,
  data: { result: { status: { print_stats: { state, filename }, pause_resume: { is_paused: paused } } } }
})
