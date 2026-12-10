import { afterEach, expect, it, vi } from 'vitest'
import { mailAppFor } from '../mail-apps'
import { ageError, firstName, strengthHints, strengthScore, validEmail, validName } from '../signup'

afterEach(() => { vi.unstubAllGlobals() })

it.each([
  ['', 0], ['short', 0], ['sevenxx', 0],
  ['eightchr', 1], ['abcdefghijk', 1],
  ['abcdefghijkl', 2], ['Abcdefghij1k', 3],
  ['abcdefghijklmnop', 3], ['Abcdefghijklmno1', 4],
  ['abcdefghijklmnopqrst', 4]
] as const)('scores %j as %i (SPEC 7.16 StrengthMeter)', (password, score) => {
  expect(strengthScore(password)).toBe(score)
})

it('has one hint per score', () => {
  expect(strengthHints).toHaveLength(5)
  expect(strengthHints[0]).toBe('Use at least 8 characters.')
  expect(strengthHints[4]).toBe('Strong.')
})

it('validates names, emails and ages like the spec', () => {
  expect(validName('  ')).toBe(false)
  expect(validName('J')).toBe(true)
  expect(validName('x'.repeat(81))).toBe(false)
  expect(validEmail('you@example.com')).toBe(true)
  expect(validEmail('you@example')).toBe(false)
  expect(validEmail(`${'a'.repeat(250)}@b.co`)).toBe(false)
  expect(ageError('')).toBe('Enter your age.')
  expect(ageError('abc')).toBe('Enter your age.')
  expect(ageError('12')).toBe('You must be 13 or older to use MUON3D.')
  expect(ageError('13')).toBe('')
  expect(ageError('121')).toBe('Enter your age.')
})

it('takes the first name token, at most 40 characters', () => {
  expect(firstName('  Jack   Example ')).toBe('Jack')
  expect(firstName('')).toBe('')
  expect(firstName('x'.repeat(60))).toHaveLength(40)
})

it.each([
  ['a@gmail.com', 'Open Gmail'],
  ['A@GoogleMail.com', 'Open Gmail'],
  ['a@hotmail.co.uk', 'Open Outlook'],
  ['a@example.com', undefined]
])('offers the mail button for %s on a desktop pointer', (email, label) => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  expect(mailAppFor(email)?.label).toBe(label)
})

it('offers no mail button on a touch phone', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  expect(mailAppFor('a@gmail.com')).toBeNull()
})
