import { test, expect, ready } from '../fixtures'
import { HOSTED, hostedControl } from './printer'

test.use({ serviceWorkers: 'block', signedIn: false })

test('KAN-12897 keeps the visible refusal after a late browser grant', async ({ page }) => {
  await hostedControl(page)
  await page.goto(`${HOSTED}/`)
  await ready(page)

  const grant = await page.evaluateHandle(async () => {
    const { sendStop } = await import(/* @vite-ignore */ ['', 'src', 'services', 'control', 'emergency-stop.ts'].join('/'))
    const apiUrl = 'http://printer.invalid'
    const original = window.fetch
    let posts = 0
    window.fetch = (input, init) => {
      if (input !== `${apiUrl}/printer/emergency_stop`) return original(input, init)
      if (init?.method === 'POST') posts++
      return Promise.resolve(new Response('{}', { status: 403 }))
    }
    // Only hold the query made during this press. The page keeps its own permissions otherwise.
    let release!: () => void
    const permission = new Promise(resolve => { release = () => resolve({ state: 'granted' }) })
    let queries = 0
    const saved = Object.getOwnPropertyDescriptor(navigator, 'permissions')
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: () => { queries++; return permission } }
    })
    try {
      sendStop({ id: null, apiUrl, name: 'Printer', store: null })
    } finally {
      if (saved) Object.defineProperty(navigator, 'permissions', saved)
      else Reflect.deleteProperty(navigator, 'permissions')
    }
    return async () => {
      release()
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      window.fetch = original
      return { queries, posts }
    }
  })
  const notice = page.getByTestId('stop-notice')
  await expect(notice).toBeVisible()
  await expect(notice).toContainText('did not take the stop')
  expect(await grant.evaluate(release => release())).toEqual({ queries: 1, posts: 1 })
  await expect(notice).toBeVisible()
  await expect(notice).toContainText('did not take the stop')
})
