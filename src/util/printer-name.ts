import Vue from 'vue'
import { Globals } from '@/globals'

export interface PrinterNameParts {
  /** The name people use: Boxwood, Workshop One. */
  name: string;
  /** The four characters that tell two printers of one name apart (367A), when the name has them. */
  suffix: string | null;
}

/** `muon-boxwood-367a`, and the Bluetooth name with the model in it, `muon-m1-maple-e5ca` (KAN-12957). */
const MUON_NAME = /^muon-(?:m\d+-)?([a-z0-9][a-z0-9-]*)-([0-9a-f]{4})$/i
const SLUG_NAME = /^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)-([0-9a-f]{4})$/
/** How discovery names a printer it found: "Boxwood · 367A", or "Boxwood · 367a" when it was heard over Bluetooth. */
const SPACED_NAME = /^(.*\S) · ([0-9A-F]{4}|[0-9a-f]{4})$/

/** Bare names ("walnut-8987") Control knows belong to an M1. */
const m1Names = Vue.observable({} as Record<string, true>)
const bareKey = (name: string) => name.trim().toLowerCase().replace(/\.local\.?$/, '').replace(/^muon-(?:m\d+-)?/, '')

/** Control was told this is an M1's name: by the account, the service's list of this network, or the printer itself. */
export function knowM1Name (name: string | null | undefined) {
  if (name) Vue.set(m1Names, bareKey(name), true)
}

export function titleWords (words: string): string {
  return words.split('-').filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

/**
 * The one naming rule. A bare name is only read as an M1's address when Control knows it is one; its look says nothing,
 * so an M1 that hasn't answered yet shows the text as typed, by design.
 *
 * A printer's name as the header and the switcher show it. A Muon3D
 * printer's network name (muon-boxwood-367a), its address (boxwood-367a) or
 * the name discovery gives it (Boxwood · 367A) becomes Boxwood with 367A
 * beside it; a name someone typed stays as typed.
 */
export function printerNameParts (raw: string): PrinterNameParts {
  const text = raw.trim()
  const spaced = SPACED_NAME.exec(text)
  if (spaced) return { name: spaced[1], suffix: spaced[2].toUpperCase() }
  const m = MUON_NAME.exec(text) ?? (m1Names[text.toLowerCase()] ? SLUG_NAME.exec(text) : null)
  if (!m) return { name: text, suffix: null }
  return { name: titleWords(m[1]), suffix: m[2].toUpperCase() }
}

/**
 * A printer's name inside a sentence: "Maple", never its network name (muon-m1-maple-e5ca, muon-maple-e5ca.local).
 * Anything else is said exactly as typed.
 */
export function spokenName (raw: string): string {
  const text = raw.trim()
  const { name, suffix } = printerNameParts(text.replace(/\.local\.?$/i, ''))
  return suffix ? name : text || raw
}

/**
 * The name with the four characters that tell two printers of one name apart
 * ("Maple · E5CA"), where a person has to pick between them or remove one.
 */
export function distinctName (raw: string): string {
  const text = raw.trim()
  const { name, suffix } = printerNameParts(text.replace(/\.local\.?$/i, ''))
  return suffix ? `${name} · ${suffix}` : text || raw
}

/** Keep the tab, heading and printer switch in sync even without a reply. */
export function shownPrinterName (displayName: string, slug?: string): string {
  const name = displayName.trim()
  return printerNameParts(name && name !== Globals.PRODUCT_NAME ? name : slug || name).name
}
