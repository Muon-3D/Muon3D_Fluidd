import { DRAFT_SECTION, type LegalDoc } from './types'
import { PRODUCT_FULL } from '@/services/suite/product-name'

const privacy: LegalDoc = {
  title: 'Privacy notice',
  eyebrow: 'Legal · Privacy',
  updated: '2026-11-30',
  version: '1.2',
  draft: true,
  summary: 'we collect what we need to run your account and reach your printers. Your print files stay on your printers unless you upload or share them. We don’t sell your data.',
  sections: [
    {
      id: 'who-we-are',
      heading: '1. Who we are',
      paragraphs: [`MUON3D makes the M1 printer and runs ${PRODUCT_FULL}, the Library, the slicer and the Muon app. This notice explains what we collect when you use them, why we collect it, and the choices you have.`]
    },
    {
      id: 'what-we-collect',
      heading: '2. What we collect',
      paragraphs: ['We keep as little as we can. What we collect depends on what you use:'],
      list: [
        'Your account: your name, your email address and how you sign in (passkey, password or a provider such as Google).',
        `Printers you add: their name, model, serial number and status, so ${PRODUCT_FULL} can show them to you and to people you share them with.`,
        'Reports you send: logs and a description, only when you choose to send one.'
      ]
    },
    {
      id: 'how-we-use-it',
      heading: '3. How we use it',
      paragraphs: ['To sign you in, to show you your printers and to let the people you choose reach them.']
    },
    { id: 'your-printers', heading: '4. Your printers', paragraphs: [DRAFT_SECTION] },
    { id: 'who-we-share-it-with', heading: '5. Who we share it with', paragraphs: [DRAFT_SECTION] },
    { id: 'how-long-we-keep-it', heading: '6. How long we keep it', paragraphs: [DRAFT_SECTION] },
    { id: 'your-rights', heading: '7. Your rights', paragraphs: [DRAFT_SECTION] },
    { id: 'contact-us', heading: '8. Contact us', paragraphs: [DRAFT_SECTION] }
  ]
}

export default privacy
