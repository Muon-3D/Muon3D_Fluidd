import type { LocaleMessageObject } from 'vue-i18n'
import i18n from '@/plugins/i18n'

const translations = import.meta.glob<LocaleMessageObject>(['/src/locales/setup-stage/*.yaml', '!/src/locales/setup-stage/en.yaml'], { import: 'default' })

export async function loadStageWords (locale: string) {
  const load = translations[`/src/locales/setup-stage/${locale}.yaml`]
  if (load && !i18n.te('app.muon.stage.start.title', locale)) i18n.mergeLocaleMessage(locale, await load())
}
