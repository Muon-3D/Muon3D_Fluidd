import { expect, it, vi } from 'vitest'
import App from '@/App.vue'

// KAN-12607: Ctrl+Shift+E stops the printer once a press, on a stale page too, and never again for being held down.
const press = (context: object, repeat = false) => {
  const event = new KeyboardEvent('keydown', { key: 'E', ctrlKey: true, shiftKey: true, repeat, cancelable: true })
  ;(App as any).options.methods.handleKeyDown.call(context, event)
  return event
}

it('holding the shortcut is one press; letting go and pressing again is another', () => {
  const context = { enableKeyboardShortcuts: true, connection: { stale: true }, foreignPrinterRoute: false, emergencyStop: vi.fn() }
  press(context)
  for (let i = 0; i < 30; i++) expect(press(context, true).defaultPrevented).toBe(true)
  expect(context.emergencyStop).toHaveBeenCalledTimes(1)
  press(context)
  expect(context.emergencyStop).toHaveBeenCalledTimes(2)
})
