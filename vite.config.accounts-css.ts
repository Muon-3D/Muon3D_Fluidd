import type { Plugin } from 'postcss'

// Accounts imports Control's two token sheets, but its standalone build
// excludes Vuetify. Keep the .v-application theme, all non-widget rules and
// any compound selector we cannot safely classify.
export function accountsStyles (): Plugin {
  const widget = /(^|[\s>+~])\.v-(btn|input|card|menu|data-table|text-field|list|dialog|alert|autocomplete)(?=$|[^\w-]|__|--)/
  return {
    postcssPlugin: 'accounts-styles',
    OnceExit (root) {
      const file = root.source?.input.file?.replace(/\\/g, '/').split('?')[0]
      if (!file?.endsWith('/src/accounts/styles/accounts.scss')) return
      root.walkRules(/\.v-/, rule => {
        const selectors = rule.selectors
        const keep = selectors.filter(selector => selector.includes('(') || !widget.test(selector))
        if (!keep.length) rule.remove()
        else if (keep.length !== selectors.length) rule.selectors = keep
      })
    }
  }
}
