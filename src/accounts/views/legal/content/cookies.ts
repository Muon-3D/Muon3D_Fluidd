import { DRAFT_SECTION, type LegalDoc } from './types'

const cookies: LegalDoc = {
  title: 'Cookies',
  eyebrow: 'Legal · Cookies',
  updated: '2026-11-30',
  version: '1.2',
  draft: true,
  summary: 'we set two cookies, both to keep you signed in. We set no advertising cookies.',
  sections: [
    { id: 'what-we-set', heading: '1. What we set', paragraphs: ['MUON3D sets these cookies on accounts.muon3d.com:'], list: ['__Host-muon3d_session keeps you signed in.', '__Host-muon3d_known remembers accounts on this browser, up to 4, for 90 days.'] },
    { id: 'why', heading: '2. Why', paragraphs: [DRAFT_SECTION] },
    { id: 'your-choices', heading: '3. Your choices', paragraphs: [DRAFT_SECTION] }
  ]
}

export default cookies
