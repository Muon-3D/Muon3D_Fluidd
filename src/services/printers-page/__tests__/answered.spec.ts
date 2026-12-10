import { describe, expect, it } from 'vitest'
import { answeredLabel, recordAnswers } from '../answered'

const tile = (key: string) => ({ key })

describe('answered in X s (frame 2.14)', () => {
  it('a printer that appears during a search answers in the seconds since it began', () => {
    const answers = recordAnswers({}, [tile('a')], [], true, 10_400)
    expect(answeredLabel(answers, 'a', 10_000)).toBe('answered in 0.4 s')
  })

  it('a printer that appears after the search ended has no label', () => {
    const answers = recordAnswers({}, [tile('a')], [], false, 20_000)
    expect(answers).toEqual({})
    expect(answeredLabel(answers, 'a', 10_000)).toBe('')
  })

  it('printers already there when the page opened, or when a search began, have no label', () => {
    expect(recordAnswers({}, [tile('a')], undefined, true, 10_100)).toEqual({})
    expect(recordAnswers({}, [tile('a'), tile('b')], [tile('a')], true, 10_100)).toEqual({ b: 10_100 })
  })

  it('says nothing after a minute of searching', () => {
    expect(answeredLabel({ a: 70_000 }, 'a', 10_000)).toBe('')
    expect(answeredLabel({ a: 69_900 }, 'a', 10_000)).toBe('answered in 59.9 s')
  })

  it('keeps the first answer time, and a time from before the search is no label', () => {
    const first = recordAnswers({}, [tile('a')], [], true, 10_300)
    expect(recordAnswers(first, [tile('a')], [], true, 12_000)).toEqual({ a: 10_300 })
    expect(answeredLabel({ a: 9_000 }, 'a', 10_000)).toBe('')
  })
})
