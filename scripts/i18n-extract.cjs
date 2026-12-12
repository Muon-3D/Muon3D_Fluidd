// vue-i18n-extract's CLI hard-codes require('./vue-i18n-extract.config.js')
// and silently falls back to empty options when that throws. That cannot
// work here: with "type": "module" a .js config is ESM, and Node 18 /
// 20.9 cannot require() ESM. Call its programmatic API directly instead,
// with the options from vue-i18n-extract.config.cjs.
const { createI18NReport } = require('vue-i18n-extract')
const config = require('../vue-i18n-extract.config.cjs')

createI18NReport(config).catch((err) => {
  console.error(err)
  process.exit(1)
})
