import { describe, expect, it } from 'vitest'
import { eventTargetIsContentEditable, keyboardEventToKeyboardShortcut } from '../event-helpers'

function eventWithTarget (target: Record<string, unknown> | null): Event {
  return { target } as unknown as Event
}

function keyEvent (over: Partial<KeyboardEvent> & { key: string }): KeyboardEvent {
  return {
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...over
  } as KeyboardEvent
}

describe('eventTargetIsContentEditable', () => {
  it('is false when there is no target', () => {
    expect(eventTargetIsContentEditable(eventWithTarget(null))).toBe(false)
  })

  it('is true for a contentEditable element whatever its tag', () => {
    expect(eventTargetIsContentEditable(eventWithTarget({ isContentEditable: true, tagName: 'DIV' }))).toBe(true)
  })

  it.each(['TEXTAREA', 'SELECT'])('is true for an editable %s', (tagName) => {
    expect(eventTargetIsContentEditable(eventWithTarget({ isContentEditable: false, tagName, readOnly: false }))).toBe(true)
  })

  it.each(['text', 'search', 'email', 'password', 'number', 'tel', 'url', ''])('is true for an editable INPUT of type "%s"', (type) => {
    expect(eventTargetIsContentEditable(eventWithTarget({ isContentEditable: false, tagName: 'INPUT', type, readOnly: false }))).toBe(true)
  })

  it.each(['checkbox', 'radio', 'range', 'button', 'file', 'reset', 'submit', 'color'])('is false for an INPUT of type "%s"', (type) => {
    expect(eventTargetIsContentEditable(eventWithTarget({ isContentEditable: false, tagName: 'INPUT', type, readOnly: false }))).toBe(false)
  })

  it('is false for read-only fields, even otherwise editable ones', () => {
    expect(eventTargetIsContentEditable(eventWithTarget({ isContentEditable: false, tagName: 'INPUT', type: 'text', readOnly: true }))).toBe(false)
    expect(eventTargetIsContentEditable(eventWithTarget({ isContentEditable: false, tagName: 'TEXTAREA', readOnly: true }))).toBe(false)
    expect(eventTargetIsContentEditable(eventWithTarget({ isContentEditable: false, tagName: 'SELECT', readOnly: true }))).toBe(false)
  })

  it('is false for other elements such as buttons and plain divs', () => {
    expect(eventTargetIsContentEditable(eventWithTarget({ isContentEditable: false, tagName: 'BUTTON', type: 'button', readOnly: false }))).toBe(false)
    expect(eventTargetIsContentEditable(eventWithTarget({ isContentEditable: false, tagName: 'DIV', readOnly: false }))).toBe(false)
  })
})

describe('keyboardEventToKeyboardShortcut', () => {
  it('is just the key when no modifier is held', () => {
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: 'a' }))).toBe('a')
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: 'Escape' }))).toBe('Escape')
  })

  it('lists modifiers in Ctrl, Meta, Alt, Shift order before the key', () => {
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: 'k', ctrlKey: true }))).toBe('Ctrl+k')
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: 'k', metaKey: true }))).toBe('Meta+k')
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: 'k', altKey: true }))).toBe('Alt+k')
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: 'K', shiftKey: true }))).toBe('Shift+K')
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: '!', ctrlKey: true, metaKey: true, altKey: true, shiftKey: true }))).toBe('Ctrl+Meta+Alt+Shift+!')
  })

  it('keeps the key as reported, without normalising it', () => {
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: ' ' }))).toBe(' ')
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: 'Enter', ctrlKey: true }))).toBe('Ctrl+Enter')
  })
})
