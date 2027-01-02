import Vue from 'vue'
import VueI18n, { type Locale } from 'vue-i18n'
import { SupportedLocales } from '@/globals'
import getBrowserLocale from '@/util/get-browser-locale'
import messages from '@/locales/en.yaml'
import { I18nLocales } from '@/dynamicImports'
import { PRODUCT_FULL } from '@/services/suite/product-name'

Vue.use(VueI18n)

/**
 * Loads the starting locale for the user.
 */
export const getStartingLocale = () => {
  const browserLocale = getBrowserLocale({ countryCodeOnly: true })
  if (
    browserLocale &&
    SupportedLocales.findIndex(locale => locale.code === browserLocale) >= 0) {
    return browserLocale
  } else {
    return import.meta.env.VUE_APP_I18N_LOCALE || 'en'
  }
}

const startingLocale = getStartingLocale()

const i18n = new VueI18n({
  locale: startingLocale,
  fallbackLocale: import.meta.env.VUE_APP_I18N_FALLBACK_LOCALE || 'en',
  messages: {}
})

// A language's words name the product as `@:(app.product)` (services/suite/product-name.ts).
const install = (locale: Locale, words: VueI18n.LocaleMessageObject) => {
  i18n.setLocaleMessage(locale, words)
  i18n.mergeLocaleMessage(locale, { app: { product: PRODUCT_FULL } })
}

// Pre apply the en language for fallback.
install('en', messages)

const loading = new Map<Locale, Promise<void>>()
let requested = 0
let applied = 0

export const loadLocaleMessagesAsync = async (locale: Locale) => {
  try {
    const installed = i18n.availableLocales.includes(locale)
    if (!installed && !Object.prototype.hasOwnProperty.call(I18nLocales, locale)) return i18n.locale
    const request = ++requested
    if (!installed) {
      // Startup and restored settings can ask for the same locale together.
      let ready = loading.get(locale)
      if (!ready) {
        ready = I18nLocales[locale]()
          .then(messages => install(locale, messages))
          .finally(() => loading.delete(locale))
        loading.set(locale, ready)
      }
      await ready
    }
    // Only a successful selection supersedes an earlier download.
    if (request > applied) {
      applied = request
      if (i18n.locale !== locale) i18n.locale = locale
    }
    return i18n.locale
  } catch {
    return i18n.locale
  }
}

loadLocaleMessagesAsync(startingLocale)

export default i18n
