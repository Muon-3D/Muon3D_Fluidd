import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(join(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')

describe('drag ghost style is loaded globally', () => {
  it('global.scss imports the draggable partial', () => {
    expect(read('src/scss/global.scss')).toMatch(/@import\s+["']\.\/draggable["'];/)
  })

  it('the draggable partial defines the .ghost rule used as ghostClass', () => {
    expect(read('src/scss/draggable.scss')).toMatch(/\.ghost\s*\{[^}]*opacity:\s*0\.5[^}]*background:\s*#ccc/)
  })
})
