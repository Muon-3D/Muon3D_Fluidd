import { createHash } from 'node:crypto'

// Control shares its HTML source with the printer startup and recovery code.
// In Vite's in-memory page, replace only the known brand and theme fragments.
// Pin the old bytes so a changed boundary cannot consume new host content.
export function controlEntry (html) {
  const original = []
  function visual (from, until, replacement) {
    const start = html.indexOf(from)
    const end = html.indexOf(until, start + from.length)
    if (start < 0 || end < 0) throw Error('Missing Control visual boundary')
    original.push(html.slice(start, end).replace(/\r\n/g, '\n'))
    html = html.slice(0, start) + replacement + html.slice(end)
  }

  visual('    <script>', '        /* config.json is asked for',
    '    <script src="/img/muon/v1/muon3d.theme.js"></script>\n' +
    '    <link rel="stylesheet" href="/img/muon/v1/header.css">\n' +
    '    <script>\n      (function () {\n')
  visual('font-display: block;', '        src: url(', 'font-display: swap;\n')
  visual('      /* The bar fills', '      #muon-loader.muon-loader--cached',
    '      .muon-loader__fill {\n' +
    '        height: 100%; background: var(--mh-accent);\n' +
    '        transform: scaleX(var(--muon-loader-progress)); transform-origin: 0 50%;\n' +
    '        transition: transform 240ms cubic-bezier(0.2, 0, 0, 1);\n' +
    '      }\n' +
    '      @media (prefers-reduced-motion: reduce) { .muon-loader__fill { transition: none; } }\n\n')
  visual('    <link rel="icon"', '    <meta name="mobile-web-app-capable"', '')
  visual('    <link rel="apple-touch-icon"', '    <script type="module" src="/src/start.ts">',
    '    <link rel="apple-touch-icon" href="/img/icons/apple-touch-icon.png" />\n\n')
  visual('      <div class="muon-loader__bar">', '      <div class="muon-loader__cached">',
    '      <div class="muon-loader__word mh-loading" aria-hidden="true">\n' +
    '        <div class="muon-loader__bar mh-track"><div class="muon-loader__fill"></div></div>\n' +
    '      </div>\n')

  const digest = createHash('sha256').update(original.join('\0')).digest('hex')
  if (digest !== '523bb864102426f8abd805c1f35fd7bf92a13a882e3d099ec278c7b0a27f4936') throw Error('Review Control visual changes: ' + digest)
  return html
}
