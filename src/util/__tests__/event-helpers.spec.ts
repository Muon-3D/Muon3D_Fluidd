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
  it('is false when the event has no target', () => {
    expect(eventTargetIsContentEditable(eventWithTarget(null))).toBe(false)
    expect(eventTargetIsContentEditable({} as Event)).toBe(false)
  })

  it('is true for a content-editable element, whatever its tag', () => {
    expect(eventTargetIsContentEditable(eventWithTarget({ isContentEditable: true, tagName: 'DIV' }))).toBe(true)
    expect(eventTargetIsContentEditable(eventWithTarget({ isContentEditable: true, tagName: 'DIV', readOnly: true }))).toBe(true)
  })

  it.each(['TEXTAREA', 'SELECT'])('%s is editable unless read-only', tagName => {
    expect(eventTargetIsContentEditable(eventWithTarget({ tagName, readOnly: false }))).toBe(true)
    expect(eventTargetIsContentEditable(eventWithTarget({ tagName, readOnly: true }))).toBe(false)
    expect(eventTargetIsContentEditable(eventWithTarget({ tagName }))).toBe(true)
  })

  it.each([
    'text',
    'search',
    'email',
    'password',
    'number',
    'tel',
    'url',
    'date',
    'time',
    ''
  ])('a %j input is editable', type => {
    expect(eventTargetIsContentEditable(eventWithTarget({ tagName: 'INPUT', type, readOnly: false }))).toBe(true)
  })

  it.each([
    'checkbox',
    'radio',
    'range',
    'button',
    'file',
    'reset',
    'submit',
    'color'
  ])('a %s input is not a text entry, so shortcuts still fire', type => {
    expect(eventTargetIsContentEditable(eventWithTarget({ tagName: 'INPUT', type, readOnly: false }))).toBe(false)
  })

  it('a read-only text input is not editable', () => {
    expect(eventTargetIsContentEditable(eventWithTarget({ tagName: 'INPUT', type: 'text', readOnly: true }))).toBe(false)
  })

  it.each([
    { target: { tagName: 'DIV', isContentEditable: false } },
    { target: { tagName: 'BUTTON' } },
    { target: { tagName: 'input', type: 'text' } },
    { target: { tagName: 'A' } }
  ])('%j is not editable', ({ target }) => {
    expect(eventTargetIsContentEditable(eventWithTarget(target))).toBe(false)
  })
})

describe('keyboardEventToKeyboardShortcut', () => {
  it('names a bare key as it is', () => {
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: 'a' }))).toBe('a')
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: 'Enter' }))).toBe('Enter')
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: 'A' }))).toBe('A')
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: ' ' }))).toBe(' ')
  })

  it.each([
    [{ ctrlKey: true }, 'Ctrl'],
    [{ metaKey: true }, 'Meta'],
    [{ altKey: true }, 'Alt'],
    [{ shiftKey: true }, 'Shift']
  ] as const)('a lone %j modifier prefixes the key', (mods, label) => {
    expect(keyboardEventToKeyboardShortcut(keyEvent({ ...mods, key: 'k' }))).toBe(`${label}+k`)
  })

  it('joins modifiers in Ctrl, Meta, Alt, Shift order', () => {
    expect(keyboardEventToKeyboardShortcut(keyEvent({
      key: 'p',
      shiftKey: true,
      altKey: true,
      metaKey: true,
      ctrlKey: true
    }))).toBe('Ctrl+Meta+Alt+Shift+p')
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: 'z', ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+z')
    expect(keyboardEventToKeyboardShortcut(keyEvent({ key: 'Tab', altKey: true }))).toBe('Alt+Tab')
  })
})
