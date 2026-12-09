export interface MailApp {
  label: string
  url: string
}

const GMAIL: MailApp = {
  label: 'Open Gmail',
  url: 'https://mail.google.com/mail/u/0/#search/from%3Amuon3d.com+newer_than%3A1h'
}
const OUTLOOK: MailApp = { label: 'Open Outlook', url: 'https://outlook.live.com/mail/0/' }

const GMAIL_DOMAINS = ['gmail.com', 'googlemail.com']
const OUTLOOK_DOMAINS = ['outlook.com', 'hotmail.com', 'hotmail.co.uk', 'live.com', 'live.co.uk', 'msn.com']

/** SPEC 7.9.1: only on a desktop pointer, and only when the address's domain matches. */
export function mailAppFor (email: string): MailApp | null {
  if (!matchMedia('(pointer: fine) and (min-width: 768px)').matches) return null
  const domain = email.trim().toLowerCase().split('@').pop() ?? ''
  if (GMAIL_DOMAINS.includes(domain)) return GMAIL
  return OUTLOOK_DOMAINS.includes(domain) ? OUTLOOK : null
}
