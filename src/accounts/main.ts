import Vue from 'vue'
import App from './App.vue'
import router from './router'
import { startVitals } from './services/vitals'
import { applyTheme, readTheme } from './theme'
import './styles/accounts.scss'

Vue.config.productionTip = false
Vue.config.ignoredElements = ['muon-scene', /^m3d-/]

applyTheme(readTheme())

new Vue({
  router,
  render: (h) => h(App)
}).$mount('#app')

startVitals(() => {
  const { matched } = router.currentRoute
  return matched[matched.length - 1]?.path
})
