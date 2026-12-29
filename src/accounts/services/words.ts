import english from '../locales/en.json'

const translations = import.meta.glob<typeof english>('../locales/*.json', { eager: true, import: 'default' })

export function accountWords (language: string) {
  const locale = language.replace(/^pt-BR$/i, 'pt_BR')
  return translations[`../locales/${locale}.json`] ?? translations[`../locales/${locale.split('-')[0]}.json`] ?? english
}

export const words = accountWords(document.documentElement.lang)
