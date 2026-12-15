import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import AccountNeededSheet from '../AccountNeededSheet.vue'
import LockedPrinterCard from '../LockedPrinterCard.vue'

const stubs = { FrameIcon: true, PrinterStill: true }

describe('the account-needed sheet (frame 2.2, KAN-9366)', () => {
  const sheet = (props: Record<string, unknown> = {}) => mount(AccountNeededSheet as any, { propsData: { value: true, printerName: 'Workshop M1', route: 'Wi-Fi · this network', ...props }, stubs })

  it('says why, with the storyboard\'s words', () => {
    const w = sheet()
    expect(w.text()).toContain('Share · Needs an account')
    expect(w.find('h2').text()).toBe('Sign in to share Workshop M1')
    expect(w.text()).toContain('Reach Workshop M1 from anywhere')
    expect(w.text()).toContain('Watch the camera, pause a print and get alerts away from this network.')
    expect(w.text()).toContain('Share it with people you choose')
    expect(w.text()).toContain('Invite by email and pick what each person can do.')
    expect(w.text()).toContain('Everything else in Control works without an account.')
    expect(w.find('[data-tid="account-needed-route"]').text()).toBe('Wi-Fi · this network')
  })

  it('only says what was chosen: sign in, create account, not now', async () => {
    const w = sheet()
    await w.find('[data-tid="account-needed-sign-in"]').trigger('click')
    await w.find('[data-tid="account-needed-create"]').trigger('click')
    await w.find('[data-tid="account-needed-not-now"]').trigger('click')
    expect(w.emitted('sign-in')).toHaveLength(1)
    expect(w.emitted('create-account')).toHaveLength(1)
    expect(w.emitted('not-now')).toHaveLength(1)
    expect(w.emitted('input')).toEqual([[false]])
  })

  it('closes on its X, the scrim and Escape the same way as Not now', async () => {
    const w = sheet()
    await w.find('[data-tid="account-needed-close"]').trigger('click')
    await w.find('.sacct__scrim').trigger('click')
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) // from anywhere, not only inside the sheet
    expect(w.emitted('not-now')).toHaveLength(3)
    w.destroy()
  })

  it('moves focus to Sign in when it opens', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const w = mount(AccountNeededSheet as any, { attachTo: host, propsData: { value: true, printerName: 'W' }, stubs })
    await w.vm.$nextTick()
    expect(document.activeElement).toBe(w.find('[data-tid="account-needed-sign-in"]').element)
    w.destroy()
    host.remove()
  })

  it('shows no route line without one, and nothing while closed', () => {
    expect(sheet({ route: '' }).find('[data-tid="account-needed-route"]').exists()).toBe(false)
    expect(sheet({ value: false }).find('[data-tid="account-needed-sheet"]').exists()).toBe(false)
  })
})

describe('the locked printer card (frame 2.15d, KAN-9365)', () => {
  const card = (props: Record<string, unknown> = {}) => mount(LockedPrinterCard as any, { propsData: { name: 'Studio M1', printerKey: 'ble:1', ...props }, stubs })

  it('shows the name, "Locked by its owner", the line and one Ask for access button, and no live numbers', () => {
    const w = card()
    expect(w.find('h3').text()).toBe('Studio M1')
    expect(w.find('[data-tid="locked-chip"]').text()).toContain('Locked by its owner')
    expect(w.text()).toContain('The owner of this printer has to share it with you.')
    expect(w.findAll('button')).toHaveLength(1)
    expect(w.find('[data-tid="locked-ask"]').text()).toBe('Ask for permission')
    expect(w.text()).not.toMatch(/°|%|Nozzle|Plate/)
  })

  it('asks once: the button says it was asked, and stays off', async () => {
    const w = card()
    await w.find('[data-tid="locked-ask"]').trigger('click')
    expect(w.emitted('ask')).toHaveLength(1)
    await w.setProps({ asked: true })
    expect(w.find('[data-tid="locked-ask"]').text()).toContain('Asked')
    expect((w.find('[data-tid="locked-ask"]').element as HTMLButtonElement).disabled).toBe(true) // asked: off
    await w.setProps({ asked: false, busy: true })
    expect((w.find('[data-tid="locked-ask"]').element as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('Escape inside a dialog', () => {
  it('is left to that dialog: it does not close the sheet', () => {
    const w = mount(AccountNeededSheet as any, { propsData: { value: true, printerName: 'Workshop M1' }, stubs, attachTo: document.body })
    const dialog = document.createElement('div')
    dialog.className = 'v-dialog__content'
    document.body.appendChild(dialog)
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(w.emitted('not-now')).toBeUndefined()
    dialog.remove()
    w.destroy()
  })
})
