/** KAN-14154: a browser test reaches nothing but this computer, by a request or by a WebSocket. */
import { test, expect, ready } from '../fixtures'

/** For documentation (RFC 5737): nobody has them. Left alone, a browser waits a minute or more for an answer. */
const ELSEWHERE = ['192.0.2.7', '198.51.100.7']
const AT_ONCE_MS = 3_000

test('no address outside this computer is reached, by a request or a WebSocket: refused at once', async ({ page }) => {
  await page.goto('/', { waitUntil: 'commit' })
  await ready(page)
  const tried = await page.evaluate(async ({ hosts, limit }) => {
    const within = (what: Promise<string>) => Promise.race([what, new Promise<string>(resolve => setTimeout(resolve, limit, 'waits'))])
    return Promise.all(hosts.flatMap(host => [
      within(fetch(`http://${host}/`, { mode: 'no-cors' }).then(() => 'answered', () => 'refused')),
      within(new Promise(resolve => {
        const socket = new WebSocket(`ws://${host}/websocket`)
        socket.onopen = () => resolve('open')
        socket.onclose = () => resolve('refused')
      }))
    ]))
  }, { hosts: ELSEWHERE, limit: AT_ONCE_MS })
  expect(tried).toEqual(ELSEWHERE.flatMap(() => ['refused', 'refused']))
})
