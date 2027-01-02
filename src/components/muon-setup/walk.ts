import i18n from '@/plugins/i18n'
import words from '@/locales/setup-parts/walk.yaml'
export { default as SetupWalk } from './SetupWalk.vue'
export { default as SetupPressCard } from './SetupPressCard.vue'

i18n.mergeLocaleMessage('en', words)
