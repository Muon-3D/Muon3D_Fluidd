// KAN-9628: the slicer and "Print to printers" see the printer open over WebTransport, by its id.
import { describe, expect, it } from 'vitest'
import { readFluiddSelection } from '../fluidd'
import { bridgePrinterFor } from '../selection'
import { WT_API_URL } from '@/services/muon-cloud/origin'

const open = (id: string) => readFluiddSelection({
  state: { config: { apiUrl: WT_API_URL } },
  getters: {
    'socket/getConnectionState': true,
    'config/getDisplayName': 'Elm',
    'config/getCurrentInstance': { apiUrl: WT_API_URL, endpointId: id, name: 'Elm' }
  }
} as never)

describe('the printer open over WebTransport', () => {
  it('is the selected printer, keyed by its own id', () => {
    for (const id of ['aa'.repeat(32), 'bb'.repeat(32)]) {
      const selection = open(id)
      expect(bridgePrinterFor(selection, selection.known)).toMatchObject({ key: id, route: 'local', online: true })
    }
  })
})
