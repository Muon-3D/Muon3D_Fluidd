import { expect, test } from '../fixtures'
import { ownItem } from '../fakes/models'

const endpointId = 'a'.repeat(64)
const itemId = 'a73911ac-5e89-4e9c-9090-17edb2b8ef1d'

test.use({ signedIn: true })

test('the Control entry opens the exact simulated printer and shows authorized Library context', async ({ page, open, models }) => {
  models.items.push(ownItem(itemId, { name: 'Monitor bracket' }))
  await page.route('**/server/muon/identity', route => {
    const identity = { name: 'Boxwood', display: 'Boxwood', derived_name: 'boxwood', suffix: '367a', endpoint_id: endpointId }
    return route.fulfill({ json: { result: identity, ...identity } })
  })
  await open('/control')
  await expect(page.getByTestId('control-page')).toBeVisible()
  await page.evaluate(async endpoint => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    const apiUrl = store.state.config.apiUrl
    store.commit('config/setUpdateInstanceName', { apiUrl, endpointId: endpoint })
    const { default: router } = await import(/* @vite-ignore */ ['', 'src', 'router', 'index.ts'].join('/'))
    await router.push({ path: '/print/watch', query: { printer: endpoint, library: 'a73911ac-5e89-4e9c-9090-17edb2b8ef1d', version: '3' } })
  }, endpointId)

  await expect(page).toHaveURL(new RegExp(`/boxwood-367a/control\\?watch=1&library=${itemId}&version=3$`))
  const monitor = page.getByRole('region', { name: 'Live print' })
  await expect(monitor.getByRole('status')).toContainText('M1_bracket_PLA_0.2mm.gcode · printing')
  await expect(monitor.getByRole('progressbar', { name: 'Print progress' })).toBeVisible()
  await expect(monitor.getByRole('link', { name: 'Monitor bracket' })).toHaveAttribute('href', `/boxwood-367a/library/${itemId}`)

  await open('/print/watch?printer=' + endpointId + '&library=' + itemId + '&version=99')
  await expect(monitor.getByRole('status')).toContainText('printing')
  await expect(monitor.getByRole('link', { name: 'Monitor bracket' })).toHaveCount(0)
})
