/// <reference types="vite/client" />
/// <reference types="vitest/globals" />
/// <reference types="vuetify" />
/// <reference types="vue-meta" />
/// <reference types="vite-plugin-pwa/client" />

declare module '*.yaml' {
  const data: unknown
  export default data
}

declare module '@/locales/*.yaml' {
  import type { LocaleMessageObject } from 'vue-i18n'

  const data: LocaleMessageObject
  export default data
}

interface ImportMetaEnv {
  readonly VUE_APP_I18N_LOCALE?: string
  readonly VUE_APP_I18N_FALLBACK_LOCALE?: string
  /** The Muon3D Slicer's embed.html, which Fluidd > Slice frames (views/Slice.vue). */
  readonly VUE_MUON_SLICER_URL?: string
  /** The model service's address (services/library/transport.ts); https://library.muon3d.com/models when unset. */
  readonly VITE_MODELS_URL?: string
  /** What the service's assertions are addressed to: an identifier, not an address. VITE_MODELS_URL when that is set, else the production audience. */
  readonly VITE_MODELS_AUDIENCE?: string
  /** Feature flag, off unless "true": History's year grid and spool ring (services/flags). */
  readonly VITE_CONTROL_YEAR_SPOOL?: string
  readonly VITE_CONTROL_FIRST_PAINT?: string
  /** Feature flag, off unless "true": the Design tab, once design.muon3d.com serves the new Design (services/suite/design-link). */
  readonly VITE_CONTROL_DESIGN_TAB?: string
  readonly VITE_CONTROL_ACCOUNTS_SIGNIN?: string
  readonly VITE_CONTROL_ACCOUNTS_E2E_ORIGIN?: string
  readonly VITE_CONTROL_HELP?: string
  readonly VITE_CONTROL_ACCOUNTS_URL?: string
  readonly VERSION: string
  readonly HASH: string
  /** The full commit this build was made from (vite.config.inject-version.ts). */
  readonly BUILD_COMMIT?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

interface Window {
  /** Restores the usual theme after a direct visit to set-up. */
  muonEndSetupPaint?: () => void
  /** index.html starts the config.json request while parsing (KAN-2011); init.ts takes it. */
  __muonHostConfig?: Promise<import("@/store/config/types").HostConfig | null>
  /** Built pages only (vite.config.startup.ts): settles once the loader is drawn and the styles are in. */
  muonAppMayStart?: Promise<void>
  /** Built pages only: recovers from a script that would not load, or says so on the loader. */
  muonStartFailed?: () => void
  /** The built loader owns startup until failure or the synchronous handoff to Vue. */
  muonStartup?: {
    pending: () => boolean
    progress?: () => void
    mount: () => boolean
    giveUp: () => void
    leave?: typeof import("@/services/control/leave-page").leavePageAfterStops
  }
}
