// CommonJS on purpose: package.json has "type": "module", so a .js file
// would be ESM; a .cjs file stays require()-able on Node 18 / 20.9 / 22.
// Consumed by scripts/i18n-extract.cjs (see there for why).
module.exports = {
  vueFiles: './src/**/*.?(ts|vue)',
  languageFiles: './src/locales/**/*.?(json|yaml|yml)',
  output: false,
  add: false,
  remove: false,
  ci: false,
  separator: '.'
}
