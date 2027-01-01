/**
 * Use the printer's step order for the spoken progress indicator.
 * Hidden steps do not count.
 */
import { STEP_ORDER, type ScreenId } from './screen'
import type { SetupState, StepId } from './types'

export type FrameStepId = 'welcome' | StepId | 'finish'

export interface FrameStep {
  id: FrameStepId;
  status: 'done' | 'skipped' | 'on' | 'todo';
}

/** Screens drawn before this page holds the driver: the Welcome step. */
const WELCOME_SCREENS: ScreenId[] = ['S0', 'S1', 'S9w']

/** Language is set by the Welcome step's Start, so it has no row of its own. */
const LISTED: StepId[] = STEP_ORDER.filter(step => step !== 'language')

/** The step the page is on: the cursor, or Welcome before the page has started. */
export const currentStep = (state: SetupState | null, screen: ScreenId): FrameStepId => {
  if (!state || WELCOME_SCREENS.includes(screen)) return 'welcome'
  if (screen === 'S8' || screen === 'S10' || state.state === 'complete') return 'finish'
  if (state.cursor === 'language') return screen === 'S3' ? 'network' : 'welcome'
  return state.cursor
}

/** An earlier step's real outcome: Welcome and Finish have none. */
const earlier = (state: SetupState | null, id: FrameStepId): FrameStep['status'] => {
  if (!state || id === 'welcome' || id === 'finish') return 'done'
  const status = state.steps?.[id]?.status
  if (status === 'skipped') return status
  // The cursor is past it, so anything else counts as done.
  return 'done'
}

export const frameSteps = (state: SetupState | null, screen: ScreenId): FrameStep[] => {
  const on = currentStep(state, screen)
  const ids: FrameStepId[] = [
    'welcome',
    ...LISTED.filter(step => !state || state.steps?.[step]?.status !== 'hidden'),
    'finish'
  ]
  const at = ids.indexOf(on)
  return ids.map((id, i) => ({
    id,
    status: i < at ? earlier(state, id) : i === at ? 'on' : 'todo'
  }))
}

/**
 * Where Back goes from the cursor: the nearest earlier step that is done or
 * skipped (the printer's `goto` takes no other). Null on the first step.
 */
export const previousStep = (state: SetupState | null): StepId | null => {
  if (!state || state.state === 'complete') return null
  const cursor = state.cursor === 'finish' ? STEP_ORDER.length : STEP_ORDER.indexOf(state.cursor)
  for (let i = cursor - 1; i >= 0; i--) {
    const step = STEP_ORDER[i]
    // Language is chosen on Welcome; going back to it would leave the frame.
    if (step === 'language') return null
    const status = state.steps?.[step]?.status
    if (status === 'done' || status === 'skipped') return step
  }
  return null
}
