/**
 * One place orders the ways to a printer (KAN-12771). No opener has moved over to `plan` yet, so this holds every call
 * that opens a printer today, counted per file: the open functions, the list's own opener methods (the banner uses
 * those) and print-many's transports. A new call fails here, in a listed file too. A file that moves over lowers its
 * number: they only go down.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '../../..')
const OPENS = /\b(activateCloudPrinter|activateLocalPrinter|connectInPlace|connectByAddress|openOverWebTransport|openOnNetwork|connectLocal|connectCloud|connectOverBluetooth|openManagedRoute|cloudPrinterConnection|createLanRoute|resolveRoute)\s*\(/g

const CALLS_TODAY: Record<string, number> = {
  'App.vue': 1,
  'components/layout/BluetoothFallbackBanner.vue': 10,
  'components/muon-cloud/ApprovalWaitHost.vue': 1,
  'components/muon-cloud/LinkPrinterDialog.vue': 1,
  'components/printers/HomeCard.vue': 1,
  'components/widgets/wifi/WifiLocalConnection.vue': 1,
  'components/widgets/wifi/WifiPlainSend.vue': 1,
  'mixins/printer-entries.ts': 53,
  'mixins/reconnect.ts': 2,
  'services/library/print-on.ts': 1,
  'services/muon-ble/pairing.ts': 2,
  'services/muon-cloud/account-fallback.ts': 1,
  'services/muon-cloud/activate.ts': 2,
  'services/muon-cloud/connect-in-place.ts': 12,
  'services/muon-cloud/direct-address.ts': 2,
  'services/muon-cloud/state.ts': 1,
  'services/muon-cloud/wt-open.ts': 2,
  'services/panel-keyboard/connect.ts': 1,
  'services/print-many/route.ts': 4,
  'services/print-many/send.ts': 3,
  'services/printer-pages/index.ts': 6,
  'services/slicer-bridge/printManyRoutes.ts': 3,
  'views/Printers.vue': 1,
  'views/SignedOut.vue': 1
}

function files (dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'vendor' ? [] : files(path)
    return /\.(ts|vue)$/.test(entry.name) ? [path] : []
  })
}

describe('calls that open a printer', () => {
  it('are only the ones not yet moved to the plan', () => {
    const calls: Record<string, number> = {}
    for (const path of files(SRC)) {
      const name = relative(SRC, path).replace(/\\/g, '/')
      const count = readFileSync(path, 'utf8').match(OPENS)?.length
      if (count && !name.startsWith('services/reach/')) calls[name] = count
    }
    expect(calls).toEqual(CALLS_TODAY)
  })
})
