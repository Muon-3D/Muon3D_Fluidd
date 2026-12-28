import App from '@/App.vue'

// Keep the same root component, title and lifecycle. The head script is the
// sole owner of the browser colour and tab icon, including while a print is running.
export const controlRoot = {
  extends: App,
  // The old watcher stores the current colour, losing an automatic choice.
  // The shared head already stores the user's actual preference.
  methods: { onThemeDark () {} },
  computed: { pageIcon: () => [], pageMeta: () => [] },
  mounted () {
    // The host removes legacy colour tags at mount. Keep the live node.
    const tint = window.muonTheme?.tint
    if (tint && !tint.isConnected) document.head.append(tint)
  }
}
