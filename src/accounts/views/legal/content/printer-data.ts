import { DRAFT_SECTION, type LegalDoc } from './types'

const printerData: LegalDoc = {
  title: 'Printer data',
  eyebrow: 'Legal · Printer data',
  updated: '2026-11-30',
  version: '1.2',
  draft: true,
  summary: 'what your M1 sends to MUON3D, what we keep, and how to turn it off. The full text is being written.',
  sections: [
    { id: 'what-a-printer-sends', heading: '1. What a printer sends', paragraphs: [DRAFT_SECTION] },
    { id: 'what-we-keep', heading: '2. What we keep', paragraphs: [DRAFT_SECTION] },
    { id: 'turning-it-off', heading: '3. Turning it off', paragraphs: [DRAFT_SECTION] }
  ]
}

export default printerData
