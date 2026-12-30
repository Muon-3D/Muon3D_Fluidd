import { JSDOM } from 'jsdom'

// The manifest omits the blocking theme, brand CSS and body bootstrap.
export function addPageAssets (html, js, css) {
  const fragment = JSDOM.fragment(html)
  const origin = 'https://accounts.invalid'
  for (const node of fragment.querySelectorAll('script[src], link[rel~="stylesheet"][href], link[rel~="modulepreload"][href]')) {
    const url = new URL(node.getAttribute('src') ?? node.getAttribute('href'), origin)
    if (url.origin !== origin) throw new Error('Cannot budget external assets')
    const files = node.relList?.contains('stylesheet') ? css : js
    files.add(url.pathname.slice(1))
  }
}
