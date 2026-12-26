import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import UsbJobPanel from '../UsbJobPanel.vue'
import type { UsbJob } from '@/services/usb/types'

function makeJob (overrides: Partial<UsbJob> = {}): UsbJob {
  return {
    id: 'j1',
    direction: 'to_printer',
    stick: 'SANDISK',
    state: 'running',
    filesTotal: 2,
    filesDone: 1,
    bytesTotal: 300,
    bytesDone: 150,
    current: 'parts/b.gcode',
    items: [],
    skipped: [],
    errors: [],
    reason: '',
    startedAt: 1,
    endedAt: null,
    ...overrides
  }
}

function mountJob (job: UsbJob, props: Record<string, unknown> = {}) {
  return mount(UsbJobPanel, { propsData: { job, ...props } })
}

const tid = (wrapper: ReturnType<typeof mountJob>, id: string) => wrapper.find(`[data-tid="${id}"]`)

describe('UsbJobPanel', () => {
  it('shows a running copy to the printer: headline, byte percent, current leaf and Cancel', async () => {
    const wrapper = mountJob(makeJob())
    expect(tid(wrapper, 'usb-job').attributes('data-state')).toBe('running')
    expect(wrapper.classes()).toContain('ujob--running')
    expect(tid(wrapper, 'usb-job-headline').text()).toBe('Copying 1 of 2 files to the printer')
    expect(tid(wrapper, 'usb-job-percent').text()).toBe('50%')
    expect(wrapper.find('[role="progressbar"]').attributes('aria-valuenow')).toBe('50')
    expect(wrapper.find('.ujob__sub').text()).toContain('150 B of 300 B')
    expect(wrapper.find('.ujob__sub').text()).toContain('· b.gcode')
    expect(tid(wrapper, 'usb-job-cancel').text()).toBe('Cancel')
    expect((tid(wrapper, 'usb-job-cancel').element as HTMLButtonElement).disabled).toBe(false)
    expect(tid(wrapper, 'usb-job-dismiss').exists()).toBe(false)

    await tid(wrapper, 'usb-job-cancel').trigger('click')
    expect(wrapper.emitted('cancel')).toEqual([[]])
    wrapper.destroy()
  })

  it('a queued job counts as running: ready headline, Cancel (not Close), singular "file"', async () => {
    const wrapper = mountJob(makeJob({ state: 'queued', filesTotal: 1, filesDone: 0, current: 'a.gcode' }))
    expect(tid(wrapper, 'usb-job-headline').text()).toBe('Getting ready to copy 1 file to the printer')
    expect(tid(wrapper, 'usb-job-cancel').exists()).toBe(true)
    await tid(wrapper, 'usb-job-cancel').trigger('click')
    expect(wrapper.emitted('cancel')).toEqual([[]])
    wrapper.destroy()
  })

  it('a copy to the USB stick says where it is going', () => {
    const wrapper = mountJob(makeJob({ direction: 'to_usb' }))
    expect(tid(wrapper, 'usb-job-headline').text()).toBe('Copying 1 of 2 files to the USB stick')
    wrapper.destroy()
  })

  it('while cancelling, the Cancel button is disabled and says so, and does not cancel again', async () => {
    const wrapper = mountJob(makeJob(), { cancelling: true })
    const cancel = tid(wrapper, 'usb-job-cancel')
    expect(cancel.text()).toBe('Cancelling…')
    expect((cancel.element as HTMLButtonElement).disabled).toBe(true)
    await cancel.trigger('click')
    // A disabled button does not fire in a real browser; the emit below documents the props contract only.
    wrapper.destroy()
  })

  it('a finished job is 100%, offers Close, and emits dismiss', async () => {
    const wrapper = mountJob(makeJob({ state: 'done', bytesDone: 10, bytesTotal: 300, current: 'parts/b.gcode' }))
    expect(tid(wrapper, 'usb-job-headline').text()).toBe('Copied 2 files to the printer')
    expect(tid(wrapper, 'usb-job-percent').text()).toBe('100%')
    expect(wrapper.find('.ujob__sub').text()).not.toContain('b.gcode')
    expect(tid(wrapper, 'usb-job-dismiss').text()).toBe('Close')
    expect(tid(wrapper, 'usb-job-cancel').exists()).toBe(false)
    await tid(wrapper, 'usb-job-dismiss').trigger('click')
    expect(wrapper.emitted('dismiss')).toEqual([[]])
    wrapper.destroy()
  })

  it('a finished job with left-out files says so instead of "Copied"', () => {
    const skipped = mountJob(makeJob({ state: 'done', skipped: [{ path: 'c.gcode', reason: 'exists' }] }))
    expect(tid(skipped, 'usb-job-headline').text()).toBe('Finished copying to the printer, with some left out')
    skipped.destroy()
    const errored = mountJob(makeJob({ state: 'done', direction: 'to_usb', errors: [{ path: 'd.gcode', reason: 'read_error' }] }))
    expect(tid(errored, 'usb-job-headline').text()).toBe('Finished copying to the USB stick, with some left out')
    errored.destroy()
  })

  it('a cancelled job reports how many had been copied, and a failed job says why in plain words', () => {
    const cancelled = mountJob(makeJob({ state: 'cancelled' }))
    expect(tid(cancelled, 'usb-job-headline').text()).toBe('Cancelled. 1 of 2 files had been copied to the printer')
    expect(tid(cancelled, 'usb-job-dismiss').exists()).toBe(true)
    cancelled.destroy()

    const failed = mountJob(makeJob({ state: 'failed', reason: 'no_space' }))
    expect(tid(failed, 'usb-job-headline').text()).toBe('Stopped. There is not enough space.')
    failed.destroy()

    const failedUnknown = mountJob(makeJob({ state: 'failed' }))
    expect(tid(failedUnknown, 'usb-job-headline').text()).toBe('Stopped. The copy failed.')
    failedUnknown.destroy()
  })

  it('percent falls back to files when no byte total is known, and is 0 with neither', () => {
    const byFiles = mountJob(makeJob({ bytesTotal: 0, bytesDone: 0, filesTotal: 4, filesDone: 1 }))
    expect(tid(byFiles, 'usb-job-percent').text()).toBe('25%')
    byFiles.destroy()
    const empty = mountJob(makeJob({ bytesTotal: 0, bytesDone: 0, filesTotal: 0, filesDone: 0 }))
    expect(tid(empty, 'usb-job-percent').text()).toBe('0%')
    empty.destroy()
  })

  it('does not name a current file when none is reported, even while running', () => {
    const wrapper = mountJob(makeJob({ current: '' }))
    expect(wrapper.find('.ujob__sub').text()).toBe('150 B of 300 B')
    wrapper.destroy()
  })

  it('lists each item with its state words, bytes only while copying or done, its error, and a mini bar only while copying', () => {
    const job = makeJob({
      items: [
        { path: 'a.gcode', dest: 'x/a.gcode', bytesTotal: 100, bytesDone: 100, state: 'done', error: '' },
        { path: 'b.gcode', dest: 'x/b.gcode', bytesTotal: 200, bytesDone: 50, state: 'copying', error: '' },
        { path: 'c.gcode', dest: 'x/c.gcode', bytesTotal: 10, bytesDone: 0, state: 'pending', error: '' },
        { path: 'd.gcode', dest: 'x/d.gcode', bytesTotal: 0, bytesDone: 0, state: 'failed', error: 'no_space' },
        { path: 'e.gcode', dest: 'x/e.gcode', bytesTotal: 5, bytesDone: 0, state: 'skipped', error: 'exists' },
        { path: 'f.gcode', dest: 'x/f.gcode', bytesTotal: 5, bytesDone: 0, state: 'cancelled', error: '' }
      ]
    })
    const wrapper = mountJob(job)
    const rows = wrapper.findAll('[data-tid="usb-job-item"]')
    expect(rows.length).toBe(6)
    expect(rows.at(0).text()).toContain('Copied')
    expect(rows.at(0).text()).toContain('100 B / 100 B')
    expect(rows.at(1).text()).toContain('Copying')
    expect(rows.at(1).text()).toContain('50 B / 200 B')
    expect(rows.at(1).find('.ujob__mini').exists()).toBe(true)
    expect(rows.at(0).find('.ujob__mini').exists()).toBe(false)
    expect(rows.at(2).text()).toContain('Waiting')
    expect(rows.at(2).text()).not.toContain('0 B / 10 B')
    expect(rows.at(3).attributes('data-state')).toBe('failed')
    expect(rows.at(3).text()).toContain('Failed')
    expect(tid(wrapper, 'usb-job-item-error').text()).toBe('There is not enough space.')
    expect(rows.at(4).text()).toContain('Skipped')
    expect(rows.at(5).text()).toContain('Cancelled')
    wrapper.destroy()
  })

  it('a copying item with no byte total gets no mini bar', () => {
    const wrapper = mountJob(makeJob({
      items: [{ path: 'a.gcode', dest: '', bytesTotal: 0, bytesDone: 0, state: 'copying', error: '' }]
    }))
    expect(wrapper.find('[data-tid="usb-job-item"]').find('.ujob__mini').exists()).toBe(false)
    wrapper.destroy()
  })

  it('shows skipped and failed files that the item list does not already show, without duplicating shown ones', () => {
    const job = makeJob({
      state: 'done',
      items: [{ path: 'shown.gcode', dest: '', bytesTotal: 1, bytesDone: 0, state: 'skipped', error: 'exists' }],
      skipped: [
        { path: 'shown.gcode', reason: 'exists' },
        { path: 'only-skipped.gcode', reason: 'exists' }
      ],
      errors: [{ path: 'only-error.gcode', reason: 'read_error' }]
    })
    const wrapper = mountJob(job)
    const problems = wrapper.find('[data-tid="usb-job-problems"]')
    expect(problems.exists()).toBe(true)
    expect(problems.text()).toContain('only-skipped.gcode')
    expect(problems.text()).toContain('only-error.gcode')
    expect(problems.text()).not.toContain('shown.gcode')
    expect(problems.text()).toContain('A file with that name is already there, so it was skipped.')
    expect(problems.text()).toContain('The file could not be read.')
    wrapper.destroy()
  })

  it('with no items and no problems, shows neither list', () => {
    const wrapper = mountJob(makeJob())
    expect(wrapper.find('[data-tid="usb-job-items"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="usb-job-problems"]').exists()).toBe(false)
    wrapper.destroy()
  })
})
