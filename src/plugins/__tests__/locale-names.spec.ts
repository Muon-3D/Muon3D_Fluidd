import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

// The app is named Control to the person using it, in every language (KAN-13770).
it('has no catalogue that still calls the app by its old name', () => {
  const files = readdirSync('src/locales').filter(file => file.endsWith('.yaml'))
  expect(files.length).toBeGreaterThan(1)
  expect(files.filter(file => readFileSync(`src/locales/${file}`, 'utf8').includes('Fluidd'))).toEqual([])
})
