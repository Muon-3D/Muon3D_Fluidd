import { expect, it } from 'vitest'
import { accountWords } from '../words'
import english from '../../locales/en.json'

it('has all account prompts for each supported language', () => {
  const languages = Object.keys(import.meta.glob('../../../locales/*.yaml'))
  expect(languages).toHaveLength(21)
  for (const path of languages) {
    const locale = path.split('/').pop()!.split('.')[0]
    const prompts = accountWords(locale.replace('_', '-'))
    expect(Object.keys(prompts)).toEqual(Object.keys(english))
    expect(Object.values(prompts).every(value => value.trim())).toBe(true)
    if (locale !== 'en') expect(prompts.authenticator).not.toBe(english.authenticator)
  }
  expect(accountWords('fr-CA')).toEqual(accountWords('fr'))
  expect(accountWords('')).toEqual(english)
})

it('keeps the provider and password minimum placeholders in each translation', () => {
  for (const path of Object.keys(import.meta.glob('../../../locales/*.yaml'))) {
    const locale = path.split('/').pop()!.split('.')[0]
    const copy = accountWords(locale)
    expect(copy.linkProvider.split('{provider}')).toHaveLength(2)
    expect(copy.minimum.split('{count}')).toHaveLength(2)
    if (locale !== 'en') {
      expect(copy.linkProvider).not.toBe(english.linkProvider)
      expect(copy.minimum).not.toBe(english.minimum)
    }
  }
})
