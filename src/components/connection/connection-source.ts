import Vue from 'vue'
import type { ConnMode, ConnRoute, ConnectionRowsInput, RowActionKind } from './connection-rows'

/**
 * Where the per-printer Connection page (KAN-9362) gets what it shows, kept
 * apart from the page so the page imports nothing of the connection code.
 *
 * A thin, read-only seam: the page asks `connectionSourceFor(slug)` and gets a
 * printer's name and facts. Nothing here reads or starts a connection. The
 * wiring (the follow-up to #611 and #613, which owns the printer directory and
 * `buildConnectionFacts`) calls `provideConnectionSource` once with a function
 * that builds them; until it does, the page says the details are not ready.
 */
export interface ConnectionSource {
  name: string;
  facts: ConnectionRowsInput;
  /** Who shared the printer, when it is shared. */
  sharedBy?: string;
  /** The person pressed Connect, Sign in, Link or Pair on a route. */
  onAction?: (route: ConnRoute, kind: RowActionKind) => void;
  /** The person filled a Prefer circle (or Auto's). */
  onPrefer?: (mode: ConnMode) => void;
}

type SourceFor = (slug: string) => ConnectionSource | null

const state = Vue.observable({ sourceFor: null as SourceFor | null })

/** Registered once by the wiring. Returns a function that takes it back (for tests). */
export function provideConnectionSource (sourceFor: SourceFor | null): () => void {
  state.sourceFor = sourceFor
  return () => { if (state.sourceFor === sourceFor) state.sourceFor = null }
}

/** The printer's name and facts, or null while nothing provides them. */
export function connectionSourceFor (slug: string): ConnectionSource | null {
  return state.sourceFor ? state.sourceFor(slug) : null
}
