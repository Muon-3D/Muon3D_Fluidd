import { describe, expect, it, vi } from 'vitest'
import RegisterServiceWorker from '../RegisterServiceWorker.vue'
import { EventBus, givesWay } from '@/eventBus'

// KAN-15200: "saved on this device" came some 40 ms after "so nothing was sent" and replaced it before it was read.
describe('the note that the page is saved on this device', () => {
  it('asks to give way to a message that is showing', () => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const { methods } = (RegisterServiceWorker as any).options
    methods.onOfflineReady.call({ $tc: (key: string) => key })
    expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: 'app.general.msg.offline_ready', polite: true }))
    said.mockRestore()
  })

  it('such a note is dropped only while another message shows', () => {
    expect(givesWay({ open: true, polite: true }, { open: true })).toBe(true)
    expect(givesWay({ open: true, polite: true }, { open: false })).toBe(false)
    expect(givesWay({ open: true }, { open: true })).toBe(false)
  })
})
