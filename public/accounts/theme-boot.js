(function () {
  var mode = 'dark'
  try {
    var stored = window.localStorage.getItem('muon3d.theme')
    if (stored === 'light' || stored === 'dark' || stored === 'auto') {
      mode = stored
    }
  } catch (e) {}
  var resolved = mode === 'auto'
    ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : mode
  var html = document.documentElement
  html.dataset.theme = resolved
  html.dataset.m3dStyle = 'glass'
  var body = document.body
  if (body) {
    body.classList.remove('theme--light', 'theme--dark')
    body.classList.add('theme--' + resolved)
  }
})()
