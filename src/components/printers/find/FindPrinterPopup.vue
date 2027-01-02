<template>
  <v-dialog
    :value="value"
    max-width="680"
    scrollable
    :fullscreen="$vuetify.breakpoint.xsOnly"
    content-class="find-dialog"
    @input="$emit('input', $event)"
  >
    <div
      ref="sheet"
      class="find"
      :class="`find--${phase}`"
      data-tid="find-printer"
      @keydown.tab="trapTab"
    >
      <div
        class="find__top"
        data-tid="find-top-bar"
      >
        <button
          ref="close"
          type="button"
          class="find__close"
          :aria-label="$vuetify.breakpoint.xsOnly ? 'Printers' : 'Close'"
          data-tid="find-close"
          @click="close"
        >
          <span v-if="$vuetify.breakpoint.xsOnly">‹ Printers</span>
          <frame-icon
            v-else
            name="x"
          />
        </button>
      </div>
      <h2
        id="find-title"
        class="find__title"
      >
        Don't see your printer?
      </h2>
      <p
        v-if="$vuetify.breakpoint.xsOnly"
        class="find__intro"
      >
        {{ product }} looks for M1 printers over Bluetooth and on this network. Work down the list, then search again.
      </p>

      <div
        class="find__status"
        role="status"
        :data-phase="phase"
        data-tid="find-status"
      >
        <v-progress-circular
          v-if="phase === 'searching'"
          indeterminate
          size="22"
          width="2"
        />
        <div class="find__status-text">
          <b data-tid="find-status-title">{{ status.title }}</b>
          <span>{{ status.detail }}</span>
        </div>
        <div
          v-if="phase !== 'found'"
          class="find__status-actions"
        >
          <a
            v-if="bluetooth.kind === 'app'"
            class="find__btn"
            :href="appUrl"
            target="_blank"
            rel="noopener"
            data-tid="find-bluetooth"
          >{{ bluetooth.label }}</a>
          <button
            v-else
            type="button"
            class="find__btn"
            data-tid="find-bluetooth"
            @click="$emit('bluetooth')"
          >
            <frame-icon
              name="bluetooth"
              small
            />{{ bluetooth.label }}
          </button>
          <button
            v-if="phase === 'nothing'"
            type="button"
            class="find__btn find__btn--primary"
            data-tid="find-search-again"
            @click="search"
          >
            {{ whole ? 'Search the whole network' : 'Search again' }}
          </button>
        </div>
      </div>

      <ul
        v-if="phase === 'found'"
        class="find__found"
        data-tid="find-found"
      >
        <li
          v-for="printer in found"
          :key="printer.key"
          class="find__row"
          :data-tid="`find-found-${printer.key}`"
        >
          <div class="find__row-text">
            <b>{{ printer.name }}</b>
            <span>{{ printer.detail }}</span>
          </div>
          <button
            type="button"
            class="find__btn find__btn--primary"
            data-tid="find-connect"
            @click="$emit('connect', printer.key)"
          >
            Connect
          </button>
        </li>
      </ul>

      <div
        class="find__checks"
        :class="{ 'find__checks--dim': phase === 'found' }"
      >
        <find-checks
          @address="$emit('address', $event)"
          @setup="$emit('setup')"
        />
      </div>

      <p class="find__foot">
        Still stuck?
        <a
          :href="helpUrl"
          target="_blank"
          rel="noopener"
        >
          Troubleshooting guide
          <frame-icon
            name="external"
            small
          />
        </a>
        ·
        <a
          :href="helpUrl"
          target="_blank"
          rel="noopener"
        >Contact support</a>
      </p>
    </div>
  </v-dialog>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import { APP_LANDING_URL } from '@/services/suite/app-links'
import { HELP_URL } from '@/accounts/services/links'
import FindChecks from './FindChecks.vue'
import { bluetoothAction, findPhase, findStatus, type FindPhase } from './find-state'
import { PRODUCT_FULL } from '@/services/suite/product-name'

export interface FindFound {
  key: string;
  name: string;
  detail: string;
  unconfirmed?: boolean;
}

/** How long to wait for a search to start before treating the first one as over. */
const SETTLE_MS = 1500

/**
 * "Don't see your printer?" (KAN-9886): a popup over the printers page. It asks the page to search as soon as it
 * opens, shows what the search is doing, and lists the seven checks. Everything it does goes through the page's own
 * handlers (search, Bluetooth chooser, connect, address); it connects nothing itself.
 */
@Component({ components: { FindChecks, FrameIcon } })
export default class FindPrinterPopup extends Vue {
  readonly product = PRODUCT_FULL

  @Prop({ type: Boolean })
  readonly value?: boolean

  /** A network search is running. */
  @Prop({ type: Boolean })
  readonly searching?: boolean

  @Prop({ type: Boolean })
  readonly bluetoothSearch?: boolean

  @Prop({ type: String, default: '' })
  readonly network!: string

  /** Said instead of "nothing found" where the last search was not through. */
  @Prop({ type: String, default: '' })
  readonly unfinished!: string

  /** Pressing Search goes through the whole network (a page a printer serves), not only the service's list. */
  @Prop({ type: Boolean })
  readonly whole?: boolean

  /** Printers found here that can be opened in one tap. */
  @Prop({ type: Array, default: () => [] })
  readonly found!: FindFound[]

  settled = false
  sawSearch = false
  timer: ReturnType<typeof setTimeout> | null = null
  focusTimer: ReturnType<typeof setTimeout> | null = null

  readonly appUrl = APP_LANDING_URL
  readonly helpUrl = HELP_URL

  get phase (): FindPhase {
    return findPhase({ searching: !!this.searching, settled: this.settled, found: this.found.length })
  }

  get status () {
    const status = findStatus(this.phase, { unfinished: this.unfinished, network: this.network, found: this.found.length, names: this.found.map(f => f.name) })
    if (this.found.some(f => f.unconfirmed)) status.detail = ''
    return status
  }

  get bluetooth () {
    return bluetoothAction(!!this.bluetoothSearch)
  }

  mounted () {
    // A search already running (the page's first look) is not restarted.
    // Opening this is no press on Search: whoever is known, listed or beside this browser is looked for (KAN-14152).
    this.watchSearch()
    if (!this.searching) this.$emit('look')
    this.focusTimer = setTimeout(() => {
      // Vuetify's dialog is the dialog; give it the popup's name.
      const sheet = this.$refs.sheet as HTMLElement | undefined
      sheet?.closest('[role="dialog"]')?.setAttribute('aria-labelledby', 'find-title')
      const close = this.$refs.close as HTMLElement | undefined
      close?.focus()
    }, 60)
  }

  beforeDestroy () {
    if (this.timer) clearTimeout(this.timer)
    if (this.focusTimer) clearTimeout(this.focusTimer)
  }

  /** The person's own press: starts a search through the page and follows it. */
  search () {
    this.watchSearch()
    this.$emit('search')
  }

  /** Follows a search that is running or about to. */
  watchSearch () {
    this.settled = false
    this.sawSearch = !!this.searching
    if (this.timer) clearTimeout(this.timer)
    // A search that never starts (nothing to search with) must not leave "Searching" up for good.
    this.timer = setTimeout(() => { if (!this.searching) this.settled = true }, SETTLE_MS)
  }

  @Watch('searching')
  onSearching (now: boolean) {
    if (now) this.sawSearch = true
    else if (this.sawSearch) this.settled = true
  }

  close () {
    this.$emit('input', false)
  }

  /** Keeps Tab inside the popup. */
  trapTab (event: KeyboardEvent) {
    const sheet = this.$refs.sheet as HTMLElement | undefined
    if (!sheet) return
    const items = Array.from(sheet.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled])'))
      .filter(el => el.offsetParent !== null)
    if (!items.length) return
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (event.shiftKey && (active === first || !sheet.contains(active))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (active === last || !sheet.contains(active))) {
      event.preventDefault()
      first.focus()
    }
  }
}
</script>

<style lang="scss">
  .find-dialog:not(.v-dialog--fullscreen) {
    align-self: flex-start;
    max-height: calc(100% - 40px);
    margin: 20px 24px;
  }
</style>

<style lang="scss" scoped>
  .find {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-height: calc(100dvh - 40px);
    padding: 22px 26px 16px;
    overflow-y: auto;
    border-radius: 24px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
  }

  .find > * { flex-shrink: 0; }

  .find__top { position: absolute; inset: 0 0 auto; }

  .find__close {
    position: absolute;
    top: 16px;
    right: 16px;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
  }

  .find__title {
    margin: 0;
    padding-right: 44px;
    font-size: 21px;
    font-weight: 700;
  }

  .find__status {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    padding: 12px 14px;
    border-radius: 18px;
    background: var(--m3d-surface-2);
  }

  .find__status-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 160px;

    span { color: var(--m3d-text-muted); font-size: 13px; }
  }

  .find__status-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .find__btn {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    justify-content: center;
    height: 34px;
    padding: 0 14px;
    border-radius: 999px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;

    &:hover { background: var(--m3d-hover); }
    &:disabled { opacity: 0.5; }

    &--primary { background: var(--m3d-accent); color: var(--m3d-on-accent, #00201e); }
    &--primary:hover { background: var(--m3d-accent); filter: brightness(1.08); }
  }

  a.find__btn { font-weight: 500; }

  .find__found {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .find__row {
    display: flex;
    gap: 12px;
    align-items: center;
    justify-content: space-between;
    padding: 10px 14px;
    border: 1px solid var(--m3d-accent);
    border-radius: 14px;
  }

  .find__row-text {
    display: flex;
    flex-direction: column;
    min-width: 0;

    span { overflow: hidden; color: var(--m3d-text-muted); font-size: 12px; text-overflow: ellipsis; }
  }

  .find__checks--dim { opacity: 0.55; transition: opacity 0.2s; }

  .find__foot {
    margin: auto 0 0;
    padding-top: 10px;
    border-top: 1px solid var(--m3d-border);
    color: var(--m3d-text-muted);
    font-size: 13px;

    a { color: var(--m3d-accent); font-weight: 500; }
    .frame-icon { vertical-align: middle; }
  }

  @media (max-width: 599px) {
    .find {
      height: 100%;
      max-height: none;
      padding: 0 16px 24px;
      border-radius: 0;
    }

    .find__top {
      position: static;
      display: flex;
      align-items: center;
      height: 64px;
    }

    .find__close {
      position: static;
      display: inline-flex;
      gap: 4px;
      align-items: center;
      width: auto;
      height: 44px;
      background: none;
      color: var(--m3d-accent);
      font-size: 14px;
      font-weight: 500;
    }

    .find__title {
      padding: 0;
      font-size: 22px;
    }

    .find__intro {
      margin: 0;
      color: var(--m3d-text-muted);
      font-size: 14px;
    }

    .find__status-actions { width: 100%; }
    .find__status-actions .find__btn { flex: 1 1 auto; white-space: nowrap; }
  }
</style>
