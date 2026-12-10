import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  activeReset,
  bannerText,
  cardNote,
  fetchResetNotes,
  forgetResetNote,
  loadResetNotes,
  markToastShown,
  noteFor,
  noteSeenBack,
  oldCardLine,
  parseResets,
  resetState,
  toastShown,
  toastText,
  wasTagVisible,
  whenAt,
  whenShort,
  withoutOldName,
  withWasTag
} from '../reset'

const h = vi.hoisted(() => ({
  printers: vi.fn(),
  forget: vi.fn(),
  cloud: { account: { id: 'acct' } as unknown, printers: [] as Array<{ id: string, name: string }> }
}))

vi.mock('@/services/muon-cloud/api', () => ({ cloudApi: { printers: h.printers, forgetPrinterReset: h.forget } }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: h.cloud }))

const NOTE = { printerId: 'p1', prevName: 'Newt', resetAt: Math.floor(new Date(2026, 11, 9, 14, 20).getTime() / 1000) }
const AT = new Date(2026, 11, 9, 16, 0).getTime()

beforeEach(() => {
  h.printers.mockReset()
  h.forget.mockReset()
  h.cloud.account = { id: 'acct' }
  h.cloud.printers = []
  resetState.notes = []
  activeReset.note = null
  localStorage.clear()
})

describe('reading the notes (fail closed)', () => {
  it('reads well-formed notes', () => {
    expect(parseResets({ resets: [{ printer_id: 'p1', prev_name: ' Newt ', reset_at: 1_700_000_000, was_reset: true }] }))
      .toEqual([{ printerId: 'p1', prevName: 'Newt', resetAt: 1_700_000_000 }])
  })

  it('a console without the field, or with junk, is no notes', () => {
    expect(parseResets({ printers: [] })).toEqual([])
    expect(parseResets(null)).toEqual([])
    expect(parseResets({ resets: 'yes' })).toEqual([])
    expect(parseResets({
      resets: [
        { printer_id: 'p', prev_name: 'N', reset_at: 1, was_reset: false },
        { printer_id: '', prev_name: 'N', reset_at: 1, was_reset: true },
        { printer_id: 'p', prev_name: '  ', reset_at: 1, was_reset: true },
        { printer_id: 'p', prev_name: 'N', reset_at: 'now', was_reset: true },
        { printer_id: 'p', prev_name: 'N', reset_at: -5, was_reset: true },
        null
      ]
    })).toEqual([])
  })

  it('an error is no notes, and signed out asks nothing', async () => {
    h.printers.mockRejectedValue(new Error('down'))
    expect(await fetchResetNotes()).toEqual([])
    h.printers.mockClear()
    h.cloud.account = null
    resetState.notes = [NOTE]
    await loadResetNotes()
    expect(resetState.notes).toEqual([])
    expect(h.printers).not.toHaveBeenCalled()
  })

  it('loads the account notes and finds one by printer', async () => {
    h.printers.mockResolvedValue({ printers: [], resets: [{ printer_id: 'p1', prev_name: 'Newt', reset_at: 1_700_000_000, was_reset: true }] })
    await loadResetNotes()
    expect(noteFor('p1')?.prevName).toBe('Newt')
    expect(noteFor('p2')).toBeNull()
    expect(noteFor('')).toBeNull()
  })

  it('Forget goes to the console first and keeps the note when it fails', async () => {
    resetState.notes = [NOTE]
    h.forget.mockRejectedValueOnce(new Error('down'))
    expect(await forgetResetNote('p1')).toBe(false)
    expect(resetState.notes).toHaveLength(1)
    h.forget.mockResolvedValueOnce({})
    expect(await forgetResetNote('p1')).toBe(true)
    expect(h.forget).toHaveBeenLastCalledWith('p1')
    expect(resetState.notes).toEqual([])
  })
})

describe('the words (sentence case, house tone)', () => {
  it('2.22c card note', () => {
    expect(cardNote(NOTE, AT)).toBe('This was Newt. Reset today, 14:20.')
    expect(whenShort(NOTE.resetAt, AT + 86_400_000)).toBe('yesterday, 14:20')
    expect(whenShort(NOTE.resetAt, AT + 5 * 86_400_000)).toBe('on 9 Dec')
  })

  it('2.22g banner', () => {
    const b = bannerText(NOTE, AT)
    expect(b.lead).toBe('This was Newt.')
    expect(b.rest).toBe('It was reset today at 14:20, so its name, Wi-Fi and files were cleared. Only you and people it was shared with can see this.')
    expect(whenAt(NOTE.resetAt, AT + 3 * 86_400_000)).toBe('on 9 Dec')
  })

  it('2.22e and 2.22h', () => {
    expect(oldCardLine(NOTE)).toBe('Reset on 9 Dec · no longer in your account')
    expect(toastText(NOTE, 'Heron')).toBe('Newt was reset and is now Heron')
  })
})

describe('2.22g: the old name is not offered', () => {
  it('blanks the old name, in any case, and leaves others', () => {
    activeReset.note = NOTE
    expect(withoutOldName('Newt')).toBe('')
    expect(withoutOldName(' newt ')).toBe('')
    expect(withoutOldName('Heron')).toBe('Heron')
    activeReset.note = null
    expect(withoutOldName('Newt')).toBe('Newt')
  })
})

describe('2.22h: once, and the tag until the next day', () => {
  it('the toast is marked shown once per reset', () => {
    expect(toastShown(NOTE)).toBe(false)
    markToastShown(NOTE)
    expect(toastShown(NOTE)).toBe(true)
    expect(toastShown({ ...NOTE, resetAt: NOTE.resetAt + 1 })).toBe(false)
  })

  it('the first sight of the printer back is true once', () => {
    expect(noteSeenBack(NOTE, AT)).toBe(true)
    expect(noteSeenBack(NOTE, AT + 1000)).toBe(false)
  })

  it('the tag shows the day it was first seen and not after', () => {
    expect(wasTagVisible(AT, AT + 3_600_000)).toBe(true)
    expect(wasTagVisible(AT, AT + 86_400_000)).toBe(false)
  })

  it('adds "was Newt" to a card line only for a printer with a note that came back today', () => {
    resetState.notes = [NOTE]
    expect(withWasTag('Ready', 'p1')).toBe('Ready')
    noteSeenBack(NOTE, AT)
    expect(withWasTag('Ready', 'p1', AT + 60_000)).toBe('Ready · was Newt')
    expect(withWasTag('Ready', 'p1', AT + 2 * 86_400_000)).toBe('Ready')
    expect(withWasTag('Ready', 'p2', AT)).toBe('Ready')
  })
})
