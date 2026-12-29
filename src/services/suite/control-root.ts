import type Vue from 'vue'
import type { MetaInfo } from 'vue-meta'
import App from '@/App.vue'

type Root = Vue & { showsPrintProgress?: boolean, progress: number }

// Keep the same root component and lifecycle. The head script is the
// sole owner of the browser colour and tab icon, including while a print is running.
export const controlRoot = {
  extends: App,
  // The tab's icon is the same on every site and does not fill up with a print. So its progress stands first in the
  // tab's title (the rule is App.vue's): a print in a background tab is still seen.
  metaInfo (this: Root): MetaInfo {
    const meta = (App as unknown as { options: { metaInfo: (this: Root) => MetaInfo } }).options.metaInfo.call(this)
    return this.showsPrintProgress && meta.titleTemplate ? { ...meta, titleTemplate: `${this.progress}% · ${meta.titleTemplate}` } : meta
  },
  // The old watcher stores the current colour, losing an automatic choice.
  // The shared head already stores the user's actual preference.
  methods: { onThemeDark () {} }
}
