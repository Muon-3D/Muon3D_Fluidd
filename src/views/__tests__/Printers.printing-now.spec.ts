import { expect, it } from 'vitest'
import source from '../Printers.vue?raw'

// KAN-13215: a card belongs to one printer. Without a key Vue would hand an open menu, with its stop, to the next one.
it('every Printing now card is drawn for its own printer', () => {
  const cards = source.split('<script')[0].match(/<printing-now-card(?:"[^"]*"|[^">])*>/g) ?? []
  expect(cards.length).toBeGreaterThan(1)
  for (const card of cards) expect(card).toMatch(/:key="[^"]*\.key"/)
})
