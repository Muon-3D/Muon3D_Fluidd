import { DRAFT_SECTION, type LegalDoc } from './types'

const betaTerms: LegalDoc = {
  title: 'Beta terms',
  eyebrow: 'Legal · Beta terms',
  updated: '2026-11-30',
  version: '1.2',
  draft: true,
  summary: 'the extra terms for the beta. The full text is being written.',
  sections: [
    { id: 'what-beta-means', heading: '1. What beta means', paragraphs: [DRAFT_SECTION] },
    { id: 'feedback', heading: '2. Feedback', paragraphs: [DRAFT_SECTION] },
    { id: 'leaving-the-beta', heading: '3. Leaving the beta', paragraphs: [DRAFT_SECTION] }
  ]
}

export default betaTerms
