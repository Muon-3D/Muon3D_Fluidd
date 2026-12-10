import { describe, expect, it } from 'vitest'
import { ApiProblem } from '../api'
import { isLastWayIn, linkErrorText, ONLY_WAY_IN } from '../link-errors'

const problem = (status: number, code: string) => new ApiProblem({ status, code, title: '', detail: '', request_id: null, ext: {}, retryAfterS: null })

describe('provider link errors', () => {
  it('says what the console returned, with the provider the person chose', () => {
    expect(linkErrorText('identity_taken', 'github')).toBe('That GitHub account already signs in to another Muon3D account.')
    expect(linkErrorText('identity_taken', null)).toBe('That provider account already signs in to another Muon3D account.')
    expect(linkErrorText('reauth_required', 'google')).toBe('Confirm it’s you, then link it again.')
    expect(linkErrorText('email_unverified', 'google')).toBe('Verify your email address first, then link Google.')
    expect(linkErrorText('email_unverified', null)).toBe('Verify your email address first.')
    expect(linkErrorText('something_else', 'microsoft')).toBe('We couldn’t link Microsoft. Try again.')
    expect(linkErrorText('something_else', 'nope')).toBe('We couldn’t link that account. Try again.')
  })

  it('knows the console refusing the last way in', () => {
    expect(isLastWayIn(problem(409, 'last_sign_in_method'))).toBe(true)
    expect(isLastWayIn(problem(409, 'other'))).toBe(false)
    expect(isLastWayIn(problem(403, 'last_sign_in_method'))).toBe(false)
    expect(isLastWayIn(new Error('x'))).toBe(false)
    expect(ONLY_WAY_IN).toBe('It’s your only way in.')
  })
})
