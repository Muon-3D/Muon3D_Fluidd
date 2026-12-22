import Vue from 'vue'
import type { ForeignPrinterRecord } from './types'
import { slugForAddress } from '@/services/printer-pages/slug'

export const foreignRegistry = Vue.observable({
  records: [] as ForeignPrinterRecord[],
  /** The saved printers have not been read yet (the database is slow): not "none", so no final empty state or "not found". */
  loading: false,
  /** The read gave up: honestly "could not read the saved printers" (with a Retry), never "no printers" or "not found". */
  unreadable: false
})

/** Ids forgotten since start-up, so a late read of the database never brings one back. */
const forgotten = new Set<string>()

export function noteForeignForgotten (id: string) {
  forgotten.add(id)
}

/** Adds records read late: those already here win (they may be newer), forgotten ones stay gone. */
export function mergeForeignRecords (records: ForeignPrinterRecord[]) {
  const have = new Set(foreignRegistry.records.map(record => record.id))
  for (const record of records) {
    if (!have.has(record.id) && !forgotten.has(record.id)) foreignRegistry.records.push(record)
  }
}

export function setForeignRecords (records: ForeignPrinterRecord[]) {
  foreignRegistry.records.splice(0, foreignRegistry.records.length, ...records)
}

export function foreignSlug (record: ForeignPrinterRecord): string {
  return slugForAddress(record.name, `http://${record.host}`)
}
