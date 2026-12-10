import { describe, expect, it, vi } from 'vitest'
import Printers from '../Printers.vue'

describe('the Printers page scans for Find printer (frames 2.1c, 2.14)', () => {
  it('runs the page’s own onScan, so the notices it leaves show on this page', () => {
    const onScan = vi.fn(async () => {})
    const methods = (Printers as unknown as { options: { methods: Record<string, (this: unknown) => void> } }).options.methods
    methods.onScanFromFind.call({ onScan })
    expect(onScan).toHaveBeenCalledTimes(1)
  })
})
