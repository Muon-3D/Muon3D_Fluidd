import { DRAFT_SECTION, type LegalDoc } from './types'

const terms: LegalDoc = {
  title: 'Terms of service',
  eyebrow: 'Legal · Terms',
  updated: '2026-11-30',
  version: '1.2',
  draft: true,
  summary: 'these are the rules for using MUON3D. The full text is being written.',
  sections: [
    { id: 'using-muon3d', heading: '1. Using MUON3D', paragraphs: [DRAFT_SECTION] },
    { id: 'your-account', heading: '2. Your account', paragraphs: [DRAFT_SECTION] },
    { id: 'your-printers', heading: '3. Your printers', paragraphs: [DRAFT_SECTION] },
    { id: 'content-you-upload', heading: '4. Content you upload', paragraphs: [DRAFT_SECTION] },
    { id: 'ending-your-account', heading: '5. Ending your account', paragraphs: [DRAFT_SECTION] }
  ]
}

export default terms
