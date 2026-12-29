import { rememberedDark } from '@/services/startup/loader'

// Use the same initial resolution for Vuetify and every store reset.
export function controlDark () {
  return window.muonTheme ? window.muonTheme.resolved === 'dark' : rememberedDark()
}
