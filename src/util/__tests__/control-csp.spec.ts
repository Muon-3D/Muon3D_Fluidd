import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import startup from '../../../vite.config.startup'

// The Monaco plugin adds a third script during the production build. The
// nginx response test checks that one too, using the final dist/index.html.
it('allows the exact inline Control scripts across asset revisions', () => {
  const policy = readFileSync('server/control/control-csp.conf', 'utf8').match(/script-src ([^;]+)/)![1].split(' ')
  const index = readFileSync('index.html', 'utf8').split('%BASE_URL%').join('/')
  const transform = startup().transformIndexHtml as { handler: (html: string) => string }
  for (const revision of ['first', 'next']) {
    const entry = `/assets/index-${revision}.js`
    const css = `/assets/index-${revision}.css`
    const html = transform.handler(index.replace('<script type="module" src="/src/main.ts"></script>',
      `<script type="module" crossorigin src="${entry}"></script><link rel="stylesheet" crossorigin href="${css}">`))
    const scripts = new DOMParser().parseFromString(html, 'text/html').scripts
    expect(scripts).toHaveLength(2)
    for (const script of Array.from(scripts)) {
      const digest = createHash('sha256').update(script.text).digest('base64')
      expect(policy).toContain(`'sha256-${digest}'`)
    }
    expect(JSON.parse(decodeURIComponent(scripts[1].dataset.assets!))).toEqual({ entry, styles: [css] })
  }
})
