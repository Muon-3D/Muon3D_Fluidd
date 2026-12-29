/**
 * Opens the Library model an address names in the slicer on /slice
 * (KAN-13173), by the rules every Muon3D page keeps for such a link:
 *
 *  - the file is fetched here, with the person's own sign-in (a public model
 *    with none); the address and the frame never carry a key;
 *  - signed out, the person's own item waits: the address keeps it, one line
 *    asks to sign in, and it opens by itself after that;
 *  - it opens once: then the address drops it, so a reload never opens it
 *    over the person's changes. Only when the network failed does it stay,
 *    so a reload tries again;
 *  - it ends with the model in the slicer, or with words. Nothing is sliced
 *    or printed.
 *
 * A saved project goes by library.open, so the slicer knows which item it is
 * (and asks about unsaved changes first); any other file by models.open, as
 * one dropped on the slicer.
 */
import Vue from 'vue'
import { accountKnown, cloudState } from '@/services/muon-cloud/state'
import { SizeExceeded } from '@/services/library/bytes'
import { LibraryError } from '@/services/library/api'
import { ownSliceable, publicSliceable, type Sliceable } from '@/services/library/sliceable'
import { readLibraryLink, withoutLibraryLink, type LibraryLink } from '@/services/library/slice-link'
import { libraryClient } from '@/services/library/store'
import { MODELS_OPEN_FEATURE, type LibraryOpen, type ModelsOpen } from './vendor/printer-client/bridge/protocol'

export interface LinkBridge {
  readonly connected: boolean;
  readonly clientFeatures: readonly string[];
  libraryOpen (open: LibraryOpen): void;
  modelsOpen (open: ModelsOpen): boolean;
}

export interface LinkPage {
  query: () => Record<string, unknown>;
  replaceQuery: (query: Record<string, unknown>) => void;
  /** The slicer's bridge once it shows, else null. */
  bridge: () => LinkBridge | null | undefined;
  occupied: () => boolean;
  say: (text: string) => void;
}

export interface LibraryLinkOpener {
  /** What the page shows: the model waits for a sign-in, or is being fetched. */
  readonly state: { signIn: boolean, opening: boolean, confirm: boolean, error: string };
  accept: () => Promise<void>;
  /** Opens what the address names, once the slicer is there. Safe to call again at any time. */
  open: () => Promise<void>;
  /** Not now: the address drops the model. */
  dismiss: () => void;
  close: () => void;
}

/** Why a model from the Library couldn't be opened, as the person reads it. */
export function linkFailureText (error: unknown): string {
  if (error instanceof SizeExceeded) return error.message
  if (error instanceof LibraryError) {
    if (error.status === 403) return 'You don\'t have permission to open this model.'
    if (error.status === 404 || error.status === 410) return 'This model is no longer available.'
    if (error.status === 413) return 'This file is too large for the slicer.'
    if (error.code === 'offline') return 'The Library can\'t be reached right now.'
    if (!error.status && ['not_sliceable', 'too_large', 'not_ready', 'corrupt_file'].includes(error.code)) return error.message
  }
  return 'The slicer couldn\'t open this model.'
}

export const BAD_LINK_TEXT = 'This Library link is incomplete or invalid.'
export const OLD_SLICER_TEXT = 'This slicer can\'t open models from the Library yet.'

const accountNow = () => cloudState.account?.id ?? null
const keyOf = (link: LibraryLink) => JSON.stringify(link)

export function createLibraryLinkOpener (page: LinkPage): LibraryLinkOpener {
  const state = Vue.observable({ signIn: false, opening: false, confirm: false, error: '' })
  let closed = false
  let opened = false
  let active: { key: string } | null = null
  let consumed = ''
  let restricted = ''
  let question = ''

  const current = () => readLibraryLink(page.query())
  const reset = () => {
    active = null
    state.opening = state.signIn = state.confirm = false
    question = ''
  }
  const drop = () => {
    consumed = JSON.stringify(current())
    reset()
    restricted = ''
    page.replaceQuery(withoutLibraryLink(page.query()))
  }

  /** Gives it to the slicer; false when this slicer can't take it. */
  const hand = (found: Sliceable, bridge: LinkBridge): boolean => {
    if (found.kind === 'project') {
      if (!bridge.clientFeatures.includes('library')) return false
      bridge.libraryOpen({ item: found.item, version: found.version })
      return true
    }
    if (!bridge.clientFeatures.includes(MODELS_OPEN_FEATURE)) return false
    const { bytes } = found
    const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer
    return bridge.modelsOpen({ files: [{ name: found.name, bytes: whole as ArrayBuffer }] })
  }

  async function open (accepted = ''): Promise<void> {
    const link = current()
    if (closed) return
    if (link === null) {
      consumed = restricted = ''
      reset()
      return
    }
    if (consumed === JSON.stringify(link)) return
    if (link === 'bad') {
      state.error = BAD_LINK_TEXT
      drop()
      return
    }
    const key = keyOf(link)
    if (active?.key === key || !page.bridge()?.connected) return
    reset()
    consumed = state.error = ''
    if (restricted !== key) restricted = ''
    const ask = () => {
      if (accepted === key || (!opened && !page.occupied())) return false
      question = key
      state.confirm = true
      return true
    }
    if (ask()) return
    const attempt = { key }
    active = attempt
    const wanted = () => active === attempt && key === JSON.stringify(current())
    let again = false
    let account = accountNow()
    const privateRead = link.kind === 'own' || restricted === key
    try {
      if (privateRead) {
        await accountKnown()
        if (!wanted()) return
        account = accountNow()
        state.signIn = account === null
        if (state.signIn) return
      }
      state.opening = true
      let found: Sliceable
      if (link.kind === 'own') found = await ownSliceable(libraryClient(), link.id, link.version)
      else if (privateRead) found = await publicSliceable(link, undefined, libraryClient())
      else found = await publicSliceable(link)
      if (!wanted()) return
      if (privateRead && accountNow() !== account) {
        again = true
        return
      }
      const bridge = page.bridge()
      if (!bridge?.connected || ask()) return
      const taken = hand(found, bridge)
      drop()
      if (!taken) state.error = OLD_SLICER_TEXT
      else {
        opened = true
        if (found.kind === 'file' && found.newer !== null) page.say(`Opened the published version, version ${found.newer}.`)
      }
    } catch (error) {
      if (!wanted()) return
      if (!privateRead && error instanceof LibraryError && error.status === 401) {
        restricted = key
        again = true
      } else if (error instanceof LibraryError && error.code === 'not-signed-in') {
        state.signIn = true
      } else {
        state.error = linkFailureText(error)
        if (!(error instanceof LibraryError && error.code === 'offline')) drop()
      }
    } finally {
      if (active === attempt) {
        active = null
        state.opening = false
        if (again) await open(accepted)
      }
    }
  }

  return {
    state,
    open,
    accept: () => open(question),
    dismiss: () => {
      state.error = ''
      if (current() !== null) drop()
    },
    close: () => {
      closed = true
      reset()
    }
  }
}
