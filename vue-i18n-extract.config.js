// vue-i18n-extract require()s ./vue-i18n-extract.config.js and spreads
// the result, so each option must also be a named export, not only default.
export const vueFiles = './src/**/*.?(ts|vue)'
export const languageFiles = './src/locales/**/*.?(json|yaml|yml)'
export const output = false
export const add = false
export const remove = false
export const ci = false
export const separator = '.'

export default {
  vueFiles,
  languageFiles,
  output,
  add,
  remove,
  ci,
  separator
}
