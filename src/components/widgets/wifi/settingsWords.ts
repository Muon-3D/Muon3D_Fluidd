import i18n from '@/plugins/i18n'
import words from '@/locales/wifi/en.yaml'

// Both settings cards can open independently. Their messages load with the first card.
i18n.mergeLocaleMessage('en', words)
