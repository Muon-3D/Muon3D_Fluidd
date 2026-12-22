/** One legal document (E02 7.19). Plain text only: the page renders these as text nodes, never as markup. */
export interface LegalSection {
  id: string
  heading: string
  paragraphs: string[]
  list?: string[]
}

export interface LegalDoc {
  title: string
  /** The small line above the title, "Legal · Privacy". */
  eyebrow: string
  updated: string
  version: string
  /** True until legal review: the page says so. */
  draft: boolean
  /** After "In short:". */
  summary: string
  sections: LegalSection[]
}

export const DRAFT_SECTION = 'This section is being written. Until it is published, contact us through Help.'
