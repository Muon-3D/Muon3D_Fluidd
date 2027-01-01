import i18n from '@/plugins/i18n'
import words from '@/locales/setup-stage/en.yaml'

// The page always has its fallback, even on a slow or interrupted connection.
i18n.mergeLocaleMessage('en', words)
