<template>
  <!-- What is pressed here is no press on the card around it. -->
  <div
    v-if="older.length"
    class="new-key"
    :data-tid="`new-key-${entry.key}`"
    @click.stop
  >
    <div
      v-if="entry.newKey"
      role="group"
      :aria-label="`${looksLike} ${didYou}`"
      data-tid="new-key-question"
    >
      <p
        v-if="!short"
        class="new-key__line"
      >
        {{ looksLike }}
      </p>
      <p class="new-key__line">
        <b>{{ short ? `Did you reset ${savedName} yourself?` : didYou }}</b>
      </p>
      <!-- "No" first, for the keyboard too, and as large: nobody is led to say yes. -->
      <div class="new-key__answers">
        <button
          type="button"
          class="new-key__btn"
          data-tid="new-key-no"
          :disabled="asking"
          @pointerdown="down"
          @click="answer(false, $event)"
        >
          No, or not sure
        </button>
        <button
          type="button"
          class="new-key__btn"
          data-tid="new-key-yes"
          :disabled="asking"
          @pointerdown="down"
          @click="answer(true, $event)"
        >
          Yes, same printer
        </button>
      </div>
      <p class="new-key__small">
        Yes puts this printer in the saved one's place. No keeps both.
      </p>
      <p
        class="new-key__small"
        role="status"
      >
        {{ asking ? `Checking whether your saved ${savedName} still answers…` : '' }}
      </p>
    </div>
    <button
      type="button"
      class="new-key__older"
      :aria-expanded="open ? 'true' : 'false'"
      data-tid="new-key-older"
      @click="open = !open"
    >
      {{ older.length === 1 ? '1 older entry' : `${older.length} older entries` }}
    </button>
    <template v-if="open">
      <div
        v-for="o in older"
        :key="o.key"
        class="new-key__entry"
        :data-tid="`older-entry-${o.key}`"
      >
        <span class="new-key__who">
          <b>{{ o.name }}</b>
          <span>{{ o.detail }}</span>
        </span>
        <button
          v-if="printerEntries"
          type="button"
          class="new-key__btn"
          data-tid="older-entry-open"
          :aria-label="`Open the older entry of ${o.name}`"
          @click="printerEntries.openEntry(o)"
        >
          Open
        </button>
        <stop-mark
          :entry="o"
          :printer-key="o.key"
        />
        <tile-actions
          v-if="!plain"
          button-class="new-key__more"
          :entry="o"
          :name="`${o.name}, older entry`"
          :actions="printerEntries ? printerEntries.actionsFor(o) : []"
          @action="printerEntries && printerEntries.onAction(o, $event)"
        />
      </div>
    </template>
  </div>
</template>

<script lang="ts">
import { Component, Inject, Prop, Vue, Watch } from 'vue-property-decorator'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'
import { keyOf } from '@/services/muon-cloud/new-key'
import { DOUBLE_CLICK_MS } from '@/services/control/card-stop'
import StopMark from './StopMark.vue'
import TileActions from './TileActions.vue'

/** What the page's list does for an entry (mixins/printer-entries.ts). */
interface PrinterEntries {
  answerNewKey: (e: DirectoryEntry, yes: boolean) => Promise<void>;
  actionsFor: (e: DirectoryEntry) => CardAction[];
  onAction: (e: DirectoryEntry, id: string) => unknown;
  openEntry: (e: DirectoryEntry) => unknown;
}

/**
 * Under the card of a printer with a new key (KAN-13412, new-key.ts): the question whether it was reset, and its older entry,
 * which keeps its own menu and with it its own emergency stop. The card's stop is not touched by any of it: this stands in the
 * card's own flow, over nothing and below every button, so none of them moves under a finger; it takes no focus, and asks
 * nothing before a stop.
 */
@Component({ components: { StopMark, TileActions } })
export default class NewKeyNote extends Vue {
  @Prop({ type: Object, required: true }) readonly entry!: DirectoryEntry
  /** One line, for a list. */
  @Prop({ type: Boolean, default: false }) readonly short!: boolean
  /** In a list whose cards have no stop of their own. */
  @Prop({ type: Boolean, default: false }) readonly plain!: boolean

  @Inject({ default: null }) readonly printerEntries!: PrinterEntries | null

  open = false

  asking = false

  /** When this question came up, and the button and time of the press that is under way. */
  since = Date.now()

  pressed: { on: EventTarget | null, at: number } | null = null

  get older (): DirectoryEntry[] {
    return this.entry.older ?? []
  }

  /** The saved printer's own name: the one here can call itself anything. */
  get savedName (): string {
    return (this.older.find(o => keyOf(o) === this.entry.newKey?.from) ?? this.older[0])?.name ?? ''
  }

  get looksLike (): string {
    return `This looks like your saved printer ${this.savedName}. Either it was reset, or it's a different printer.`
  }

  get didYou (): string {
    return `Did you reset or reinstall ${this.savedName} yourself?`
  }

  @Watch('entry.newKey.from')
  onQuestion () {
    this.since = Date.now()
  }

  down (event: PointerEvent) {
    this.pressed = { on: event.currentTarget, at: Date.now() }
  }

  /**
   * Only a press that began on this very button, once the question had stood there for a moment: never the second one of a
   * press on a stop, or one meant for what was there before the question came. A key's press always counts.
   */
  async answer (yes: boolean, event: MouseEvent) {
    const { pressed } = this
    this.pressed = null
    if (event.detail && (!pressed || pressed.on !== event.currentTarget || pressed.at - this.since < DOUBLE_CLICK_MS)) return
    if (this.asking) return
    this.asking = true
    try { await this.printerEntries?.answerNewKey(this.entry, yes) } finally { this.asking = false }
  }
}
</script>

<style lang="scss" scoped>
  // Over the card's link, which lies over the whole of it; under every menu, and under the notice of a stop.
  .new-key {
    position: relative;
    z-index: 2;
    flex: 1 1 100%;
    padding-top: 8px;
    font-size: 13px;
    white-space: normal;
    cursor: auto;
  }

  .new-key__line { margin: 0 0 6px; }

  .new-key__answers {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));
    gap: 6px;
    max-width: 360px;
  }

  .new-key__small {
    margin: 6px 0 0;
    color: var(--m3d-text-muted);
    font-size: 12px;
  }

  .new-key__small:empty { display: none; }

  .new-key__btn {
    min-height: 32px;
    padding: 0 12px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font-size: 13px;
    font-weight: 600;
  }

  .new-key__older {
    min-height: 32px;
    padding: 0;
    color: var(--m3d-text-muted);
    text-decoration: underline;
  }

  .new-key__entry {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .new-key__who {
    display: grid;
    flex: 1 1 120px;
    min-width: 0;
    color: var(--m3d-text-muted);
    font-size: 12px;

    b { color: var(--m3d-text); }
  }

  .new-key :deep(.new-key__more) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
  }

  @media (max-width: 599px), (pointer: coarse) {
    .new-key__btn, .new-key__older { min-height: 44px; }
  }
</style>
