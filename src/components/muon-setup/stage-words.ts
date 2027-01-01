import i18n from '@/plugins/i18n'
import words from '@/locales/setup-stage/en.yaml'

// Keep the new copy local to the routes that use it.
i18n.mergeLocaleMessage('en', words)
