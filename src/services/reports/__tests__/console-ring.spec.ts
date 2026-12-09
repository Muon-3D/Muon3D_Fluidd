import { beforeEach, describe, expect, it } from 'vitest'
import { clearRing, LINE_CHARS, pushLine, RING_LINES, tail, textOf } from '../console-ring'

describe('console ring', () => {
  beforeEach(clearRing)

  it('keeps the last 50 lines, oldest first', () => {
    for (let i = 0; i < 60; i++) pushLine('log', `line ${i}`)
    const lines = tail()
    expect(lines).toHaveLength(RING_LINES)
    expect(lines[0]).toMatch(/ log line 10$/)
    expect(lines[49]).toMatch(/ log line 59$/)
  })

  it('stamps HH:MM:SS.mmm and cuts a line to 500 characters', () => {
    pushLine('warn', 'x'.repeat(900))
    const [line] = tail()
    expect(line).toMatch(/^\d{2}:\d{2}:\d{2}\.\d{3} warn x+$/)
    expect(line.length).toBeLessThanOrEqual(LINE_CHARS)
  })

  it('redacts what tail returns', () => {
    pushLine('log', 'mail jack@example.test')
    expect(tail()[0]).toContain('[redacted]')
    expect(tail()[0]).not.toContain('jack@')
  })

  it('writes objects as cut JSON and never a DOM node', () => {
    expect(textOf({ a: 1 })).toBe('{"a":1}')
    expect(textOf(document.body)).toBe('[DOM node]')
    expect(textOf({ a: 'y'.repeat(900) }).length).toBe(500)
  })

  it('redacts before the 500-character cut, so a secret at the cut is not left half-shown', () => {
    pushLine('log', `${'x'.repeat(440)} password=hunter2hunter2hunter2hunter2`)
    const line = tail().at(-1)!
    expect(line).not.toContain('hunter2')
    expect(line).toContain('password=[redacted]')
    expect(textOf(`${'y'.repeat(480)} token=abc`)).not.toContain('abc')
  })
})
