// Keep the existing root's import signature. Only the shared head sets the icon,
// including during a print. Never create a second image or cache a printer's state.
export const progressFavicon: (percent: number, color: string) => string = () =>
  document.head.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href ?? ''
