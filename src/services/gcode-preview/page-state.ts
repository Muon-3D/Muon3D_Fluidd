import Vue from 'vue'
import { currentPrinterGeneration } from '@/services/printer-pages/generation'
import type { AppFile } from '@/store/files/types'

/**
 * What the G-code preview's header and its page share: the header names the
 * file and carries Open another and Print this; the page loads what's picked.
 */
export const previewPage = Vue.observable({
  /** A file picked from the header's Open another; the page loads it and clears this. */
  requested: null as AppFile | null
})

/** The selection and the connection that supplied the bytes must still be current. */
export function previewRequest () {
  const generation = currentPrinterGeneration()
  const connection = Vue.$socket?.connection
  return () => generation === currentPrinterGeneration() && connection === Vue.$socket?.connection
}

/** Rechecked after every confirmation, including the optional spool choice. */
export function previewStillCurrent (store: Vue['$store'], source?: object) {
  return !source || (source === store.state.gcodePreview.source && !store.getters['gcodePreview/getWriteBlock'])
}
