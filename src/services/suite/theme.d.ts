/** Installed by the classic head script. Isolated fragments can be rendered without a page. */
export type Mode = 'light' | 'dark' | 'auto'
export type Scheme = Exclude<Mode, 'auto'>

export interface SuiteTheme {
  readonly tint?: HTMLMetaElement
  readonly mode: Mode
  readonly resolved: Scheme
  readonly chosen: boolean
  set: (next: Mode) => void
  subscribe: (receive: (mode: Mode, resolved: Scheme) => void) => () => void
}

declare global {
  interface Window { muonTheme?: SuiteTheme }
}
