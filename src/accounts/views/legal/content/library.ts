import { PROMISE_2026_10_13_LINES } from '@/services/library/promise-2026-10-13'
import { PROMISE_LINES } from '@/services/library/promise'
import type { LegalDoc } from './types'

/**
 * The words people agree to when they turn the Library on (KAN-12616), from the same files that Control shows them from, so
 * the two can't differ. Not a draft: both texts are in use. When the live service asks for a newer text, put it first here.
 * No sentence says which text is asked for today: the service decides that, and it is released separately.
 */
const library: LegalDoc = {
  title: 'The Library: the words you agree to',
  eyebrow: 'Legal · Library',
  updated: '2026-10-13',
  version: '2026-10-13',
  draft: false,
  summary: 'the words people agree to when they turn the Library on, one text for each date.',
  sections: [
    {
      id: 'text-of-13-october-2026',
      heading: '1. The text of 13 October 2026',
      paragraphs: ['If you were asked to agree to the text of 13 October 2026, these are its words.'],
      list: [...PROMISE_2026_10_13_LINES]
    },
    {
      id: 'text-of-26-september-2026',
      heading: '2. The text of 26 September 2026',
      paragraphs: ['If you were asked to agree to the text of 26 September 2026, these are its words.'],
      list: [...PROMISE_LINES]
    }
  ]
}

export default library
