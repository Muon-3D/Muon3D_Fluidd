<template>
  <div
    v-if="entry && (shareOnly ? canShare : actions.length)"
    class="page-menu"
    data-tid="printer-page-menu"
  >
    <button
      v-if="shareOnly"
      type="button"
      class="page-menu__share"
      data-tid="printer-page-share"
      @click="onPageAction('share')"
    >
      {{ shareLabel }}
    </button>
    <v-menu
      v-else
      left
      offset-y
    >
      <template #activator="{ on, attrs }">
        <button
          type="button"
          class="page-menu__button"
          :aria-label="`Options for ${entry.name}`"
          data-tid="printer-page-menu-button"
          v-bind="attrs"
          v-on="on"
          @click="look"
        >
          <frame-icon name="more" />
        </button>
      </template>
      <v-list dense>
        <v-list-item
          v-for="a in actions"
          :key="a.id"
          :disabled="a.disabled"
          :data-action="a.id"
          @click="onPageAction(a.id)"
        >
          <v-list-item-icon class="mr-3">
            <frame-icon
              v-if="a.id === 'share'"
              name="shared"
              small
            />
            <v-icon
              v-else
              small
            >
              {{ a.icon }}
            </v-icon>
          </v-list-item-icon>
          <v-list-item-content>
            <v-list-item-title>{{ a.label }}</v-list-item-title>
            <v-list-item-subtitle v-if="a.hint">
              {{ a.hint }}
            </v-list-item-subtitle>
          </v-list-item-content>
        </v-list-item>
      </v-list>
    </v-menu>
    <v-snackbar
      :value="!shareOnly && !!message"
      :timeout="-1"
      color="surface"
      data-tid="printer-page-menu-note"
      @input="clearMessage"
    >
      {{ message }}
      <template #action="{ attrs }">
        <v-btn
          text
          v-bind="attrs"
          @click="clearMessage"
        >
          Close
        </v-btn>
      </template>
    </v-snackbar>
  </div>
</template>

<script lang="ts">
import { Component, Mixins, Prop } from 'vue-property-decorator'
import PrinterEntriesMixin from '@/mixins/printer-entries'
import { printerNameParts } from '@/util/printer-name'
import { openShare } from '@/services/share/share-intent'
import { activationState } from '@/services/muon-cloud/activate'
import { lookForPrinters } from '@/services/muon-cloud/discovery'
import { afterFirstPaint } from '@/services/startup/idle'
import { canSharePrinter, type CardAction, type DirectoryEntry } from '@/services/muon-cloud/directory'

/** What the printer's own page offers from its menu: the routes it is not on, Retry Bluetooth, and its access settings. */
const PAGE_ACTIONS = ['connect-local', 'connect-cloud', 'connect-bluetooth', 'retry-bluetooth', 'access']

/**
 * The three-dot menu on a printer's own page (KAN-1429). It lists the same
 * items the printer's card does, from the same rules and handlers in
 * PrinterEntriesMixin, for the printer this page is on.
 */
@Component({})
export default class PrinterPageMenu extends Mixins(PrinterEntriesMixin) {
  @Prop({ type: Boolean }) readonly shareOnly!: boolean

  readonly shareLabel = 'Share…'

  get canShare (): boolean {
    const entry = this.entry
    return !!entry && canSharePrinter(entry)
  }

  /** The printer this page is on: the account's, or one reached locally. */
  get entry (): DirectoryEntry | null {
    const d = this.directory
    return d.cloud.find(e => e.active) ?? d.local.find(e => e.active) ?? null
  }

  /** The local network is searched when the menu opens, and on page load, not only once a session is open (KAN-2487). */
  look () {
    lookForPrinters().catch(() => {})
  }

  mounted () {
    if (!this.shareOnly) afterFirstPaint(() => this.look())
  }

  get actions (): CardAction[] {
    const entry = this.entry
    if (!entry) return []
    const actions = this.actionsFor(entry).filter(a => PAGE_ACTIONS.includes(a.id))
    if (this.canShare) actions.push({ id: 'share', label: this.shareLabel, icon: '' })
    return actions
  }

  onPageAction (id: string) {
    const entry = this.entry
    if (!entry) return
    if (id === 'share') {
      if (canSharePrinter(entry)) openShare(entry.cloud?.id ?? entry.endpointId, printerNameParts(entry.name).name)
      return
    }
    return this.onAction(entry, id)
  }

  get message (): string {
    return this.notice ?? activationState.error ?? ''
  }

  clearMessage () {
    this.notice = null
    activationState.error = null
  }
}
</script>

<style lang="scss" scoped>
  .page-menu__share {
    min-height: 40px;
    padding-inline: 18px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-fill);
    color: var(--m3d-text);
    font-size: 14px;
    font-weight: 600;

    &:hover { background: var(--m3d-fill-2); }
    &:focus-visible { outline: 2px solid var(--m3d-focus-ring); outline-offset: 2px; }
  }

  .page-menu__button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 10px;
    color: var(--m3d-text-muted);

    &:hover {
      background: var(--m3d-hover);
    }
  }
</style>
