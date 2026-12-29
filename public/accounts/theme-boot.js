// The head already chose the theme. Apply it to Vuetify as soon as the body exists.
;(function (theme, root, body) {
  function apply (scheme) {
    const dark = scheme === 'dark'
    root.style.setProperty('--v-primary-base', dark ? '#80D6D1' : '#2E8580')
    body.classList.toggle('theme--dark', dark)
    body.classList.toggle('theme--light', !dark)
  }
  root.dataset.m3dStyle = 'glass'
  body.classList.add('v-application')
  apply(theme?.resolved || root.dataset.theme)
  theme?.subscribe((_, scheme) => apply(scheme))
})(window.muonTheme, document.documentElement, document.body)
