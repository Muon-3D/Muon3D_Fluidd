import type { LocaleMessageObject } from 'vue-i18n'

const dynamicImportFixKeys = <T>(entries: Record<string, () => Promise<T>>) => {
  return Object.fromEntries(Object.entries(entries).map(([path, load]) => [
    path.slice(path.lastIndexOf('/') + 1).split('.')[0], load
  ]))
}

export const MonacoLanguageImports = Object.freeze(dynamicImportFixKeys(
  import.meta.glob<object>('@/monaco/language/*.tmLanguage.json', { import: 'default' })
))

export const I18nLocales = Object.freeze(dynamicImportFixKeys(
  import.meta.glob<LocaleMessageObject>(['@/locales/*.yaml', '!@/locales/en.yaml'], { import: 'default' })
))

export const CameraComponents = Object.freeze(dynamicImportFixKeys(
  import.meta.glob<object>('@/components/widgets/camera/services/*Camera.vue')
))
