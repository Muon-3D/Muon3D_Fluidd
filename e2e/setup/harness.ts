import Vue from 'vue'
import VueI18n, { type LocaleMessageObject } from 'vue-i18n'
import shared from '@/locales/en.yaml'
import words from '@/locales/setup-stage/en.yaml'
import Harness from './Harness.vue'

Vue.use(VueI18n)
const i18n = new VueI18n({ locale: 'en', messages: { en: shared } })
i18n.mergeLocaleMessage('en', words)
const query = new URLSearchParams(location.search)
const locales = import.meta.glob<LocaleMessageObject>('../../src/locales/setup-stage/*.yaml', { import: 'default' })
const locale = query.get('lang')
const load = locales[`../../src/locales/setup-stage/${locale}.yaml`]
if (load) i18n.mergeLocaleMessage('en', await load())
document.documentElement.style.fontSize = (query.get('text') || '100') + '%'
document.title = String(i18n.t('app.muon.stage.product'))
new Vue({ i18n, render: h => h(Harness) }).$mount('#app')
