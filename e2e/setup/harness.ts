import Vue from 'vue'
import VueI18n from 'vue-i18n'
import words from '@/locales/setup-stage/en.yaml'
import Harness from './Harness.vue'

Vue.use(VueI18n)
const i18n = new VueI18n({ locale: 'en', messages: { en: words } })
const query = new URLSearchParams(location.search)
document.documentElement.style.fontSize = (query.get('text') || '100') + '%'
document.title = String(i18n.t('app.muon.stage.product'))
new Vue({ i18n, render: h => h(Harness) }).$mount('#app')
