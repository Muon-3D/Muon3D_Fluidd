<template>
  <div
    class="printer-switch"
    :class="{ 'printer-switch--phone': phone }"
  >
    <v-menu
      v-if="!phone"
      v-model="open"
      offset-y
      nudge-bottom="8"
      :close-on-content-click="false"
      content-class="printer-switch__menu"
      min-width="440"
      max-width="440"
      max-height="calc(100vh - 96px)"
    >
      <template #activator="{ on, attrs }">
        <button
          type="button"
          class="printer-switch__button"
          :class="{ 'printer-switch__button--open': open }"
          aria-label="Switch printer"
          data-tid="printer-switch"
          v-bind="attrs"
          v-on="on"
        >
          <foreign-silhouette
            v-if="foreignRecord"
            :form-factor="foreignRecord.formFactor"
            class="printer-switch__silhouette"
          />
          <printer-thumb
            v-else
            :size="32"
            :state="thumbState"
          />
          <span class="printer-switch__text">
            <span class="printer-switch__name">
              <span
                v-if="namePending"
                class="printer-switch__pending"
                role="img"
                aria-label="Finding the printer's name"
                data-tid="printer-name-pending"
              />
              <template v-else>{{ name }}</template>
            </span>
            <span
              class="printer-switch__status"
              :class="`printer-switch__status--${switcherTone}`"
            >
              <span class="printer-switch__dot" />
              <span class="printer-switch__status-text">{{ statusLine }}</span>
            </span>
          </span>
          <frame-icon
            name="chevronDown"
            small
            class="printer-switch__chevron"
          />
        </button>
      </template>
      <printer-switcher
        :visible="open"
        @input="open = false"
        @click="open = false"
      />
    </v-menu>

    <template v-else>
      <button
        type="button"
        class="printer-switch__button"
        aria-label="Switch printer"
        data-tid="printer-switch"
        @click="open = true"
      >
        <foreign-silhouette
          v-if="foreignRecord"
          :form-factor="foreignRecord.formFactor"
          class="printer-switch__silhouette"
        />
        <printer-thumb
          v-else
          :size="34"
          :state="thumbState"
        />
        <span class="printer-switch__text">
          <span class="printer-switch__name">
            <span
              v-if="namePending"
              class="printer-switch__pending"
              role="img"
              aria-label="Finding the printer's name"
              data-tid="printer-name-pending"
            />
            <template v-else>{{ name }}</template>
            <frame-icon
              name="chevronDown"
              small
              class="printer-switch__chevron"
            />
          </span>
          <span
            class="printer-switch__status"
            :class="`printer-switch__status--${switcherTone}`"
          >
            <span class="printer-switch__dot" />
            <span class="printer-switch__status-text">{{ statusLineShort }}</span>
          </span>
        </span>
      </button>
      <v-bottom-sheet
        v-model="open"
        scrollable
        content-class="printer-switch__sheet"
      >
        <div class="printer-switch__sheet-body">
          <printer-switcher
            :visible="open"
            @input="open = false"
            @click="open = false"
          />
        </div>
      </v-bottom-sheet>
    </template>
  </div>
</template>

<script lang="ts">
import { closeBeforeQuestion } from '@/components/layout/question'
import { closeOnStop } from '@/components/layout/close-on-stop'
import { Component, Mixins, Prop } from 'vue-property-decorator'
import PrinterStatusMixin from '@/mixins/printer-status'
import { printModeLabel } from '@/services/control/print-mode'
import type { ThumbState } from '@/components/ui/PrinterThumb.vue'
import type { TimeEstimates } from '@/store/printer/types'
import { shortDuration } from '@/util/short-duration'
import { faultCodes, faultSummary } from '@/services/machine-faults/faults'
import { foreignRecordForSlug, isForeignSlug } from '@/services/printer-pages'
import { pageIsOpening, waitingPageName } from '@/services/printer-pages/page-name'
import { liveForeign } from '@/services/foreign-printers/live'
import { emptyStatus } from '@/services/foreign-printers/adapters/base'
import { FOREIGN_STATE_LABELS, FOREIGN_STATE_TONES, type ForeignStatus } from '@/services/foreign-printers/types'
import type { PrinterStatusTone } from '@/mixins/printer-status'
import ForeignSilhouette from '@/components/foreign/ForeignSilhouette.vue'
import { opened } from './late'

/** What the button opens, with the dialogs behind it: a file of its own, fetched as soon as the button is there. */
const fetchSwitcher = () => import('@/components/muon-cloud/PrinterSwitcher.vue')

/**
 * The printer you're on, top left: its picture, name and what it's doing,
 * on one line. It opens every printer: a menu on a computer, a sheet on a
 * phone. It is never hidden behind three dots, and never near the E-STOP.
 */
@Component({ components: { ForeignSilhouette, PrinterSwitcher: opened(fetchSwitcher, { inline: true }) } })
export default class PrinterSwitchButton extends Mixins(PrinterStatusMixin) {
  @Prop({ type: Boolean })
  readonly phone?: boolean

  open = false

  created () {
    this.$once('hook:beforeDestroy', closeBeforeQuestion(() => { this.open = false }))
    closeOnStop(() => this.open, () => { this.open = false })
    fetchSwitcher().catch(() => {}) // asked again when it opens
  }

  get foreignRecord () {
    const slug = this.$route.params.printer
    return isForeignSlug(slug) ? foreignRecordForSlug(slug) : undefined
  }

  get foreignStatus (): ForeignStatus | null {
    return this.foreignRecord
      ? liveForeign.status[this.foreignRecord.id] ?? emptyStatus()
      : null
  }

  /**
   * The page's printer while another one, or none, is the open one. Everything below then speaks of it alone: the open
   * printer's name or state beside the stop would be read as the printer the stop goes to (KAN-13817).
   */
  get waitingName (): string | null {
    return waitingPageName(this.$store, this.$route)
  }

  get name (): string {
    return this.foreignRecord?.name ?? this.waitingName ?? this.shownName
  }

  /**
   * The name isn't known until the printer says it: a drawn placeholder holds
   * its place instead of the product name standing in for it (KAN-2257).
   */
  get namePending (): boolean {
    return !this.foreignRecord && !this.waitingName && this.nameWaiting
  }

  /** Machine faults (m1_machine.faults), as short words: the dot goes red and the line says so. */
  get faultWords (): string | null {
    if (this.waitingName) return null
    return faultSummary(faultCodes(this.$store.state.printer.printer))
  }

  get switcherTone (): PrinterStatusTone {
    if (this.waitingName) return 'off'
    if (!this.foreignStatus) return this.faultWords ? 'fault' : this.statusTone
    const tone = FOREIGN_STATE_TONES[this.foreignStatus.state]
    return ({ ok: 'ok', run: 'active', warn: 'warn', err: 'fault', off: 'off' } as const)[tone]
  }

  get thumbState (): ThumbState {
    if (this.waitingName || !this.socketConnected) return 'offline'
    return this.printerPrinting || this.printerPaused ? 'printing' : 'idle'
  }

  get timeLeft (): string | null {
    if (this.waitingName || !this.printerPrinting) return null
    const estimates = this.$store.getters['printer/getTimeEstimates'] as TimeEstimates
    const seconds = (estimates.eta - Date.now()) / 1000
    return seconds > 0 ? `${shortDuration(seconds)} left` : null
  }

  /**
   * The print mode, when it isn't the everyday one: "Quiet", "Turbo". From
   * printer.fan_modes as Klipper reports it (it isn't saved across a restart
   * yet; Klipper starts in Normal).
   */
  get printModeChip (): string {
    if (this.waitingName) return ''
    const mode = this.$store.state.printer.printer.fan_modes?.mode
    return typeof mode === 'string' && mode && mode.toLowerCase() !== 'normal' ? printModeLabel(mode) : ''
  }

  get statusLine (): string {
    if (this.foreignStatus) return FOREIGN_STATE_LABELS[this.foreignStatus.state]
    if (this.waitingName) return pageIsOpening(this.$route.params.printer) ? 'Opening…' : 'Not connected'
    if (this.faultWords) return this.faultWords
    const line = this.timeLeft ? `${this.statusText} · ${this.timeLeft}` : this.statusText
    return this.printModeChip ? `${line} · ${this.printModeChip}` : line
  }

  get statusLineShort (): string {
    return this.statusLine
  }
}
</script>

<style lang="scss" scoped>
  .printer-switch {
    display: flex;
    flex: 0 1 auto;
    min-width: 0;
  }

  .printer-switch--phone {
    flex: 1 1 0;
  }

  .printer-switch__button {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-width: 0;
    height: 44px;
    padding: 0 12px 0 6px;
    border-radius: 14px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
    text-align: left;
    transition: box-shadow var(--m3d-duration-fast) var(--m3d-ease);

    &:hover {
      box-shadow: inset 0 0 0 1px var(--m3d-border-strong);
    }
  }

  // The name's place while the printer hasn't said it: the width of a short
  // name, with the loading sheen of the motion gallery (transform only).
  .printer-switch__pending {
    position: relative;
    display: inline-block;
    width: 84px;
    height: 12px;
    border-radius: 6px;
    overflow: hidden;
    vertical-align: middle;
    background: var(--m3d-fill, rgb(128 128 128 / 20%));

    &::after {
      content: '';
      position: absolute;
      inset: 0;
      background: linear-gradient(90deg, transparent 20%, rgb(255 255 255 / 14%) 50%, transparent 80%);
      animation: printer-switch-sheen 1.4s var(--m3d-ease-standard, ease) infinite;
    }
  }

  @keyframes printer-switch-sheen {
    from { transform: translateX(-100%); }
    to { transform: translateX(100%); }
  }

  .printer-switch__button--open {
    box-shadow: inset 0 0 0 1.5px var(--m3d-accent) !important;
  }

  .printer-switch:not(.printer-switch--phone) .printer-switch__button {
    min-width: 232px;
    max-width: 340px;
  }

  .printer-switch--phone .printer-switch__button {
    padding: 0;
    background: transparent;
    box-shadow: none !important;
  }

  .printer-switch__text {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-width: 0;
    line-height: 1.25;
  }

  .printer-switch__name {
    display: flex;
    align-items: center;
    gap: 4px;
    overflow: hidden;
    font-size: 15px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .printer-switch__silhouette {
    width: 32px;
    height: 28px;
  }

  .printer-switch__status {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    color: var(--m3d-text-muted);
    font-size: 12px;
    white-space: nowrap;
  }

  .printer-switch__status-text {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .printer-switch__dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--m3d-text-subtle);
  }

  .printer-switch__status--ok .printer-switch__dot { background: var(--m3d-success); }
  .printer-switch__status--active { color: var(--m3d-accent); }
  .printer-switch__status--active .printer-switch__dot { background: var(--m3d-accent); }
  .printer-switch__status--warn { color: var(--m3d-warning); }
  .printer-switch__status--warn .printer-switch__dot { background: var(--m3d-warning); }
  .printer-switch__status--fault { color: var(--m3d-danger); }
  .printer-switch__status--fault .printer-switch__dot { background: var(--m3d-danger); }

  .printer-switch__chevron {
    color: var(--m3d-text-muted);
  }
</style>

<style lang="scss">
  .m3d-reduced-motion .printer-switch__pending::after {
    animation: none !important;
  }

  .printer-switch__menu {
    overflow-y: auto;
    border-radius: 22px !important;
    background: var(--m3d-surface) !important;
    box-shadow: var(--m3d-shadow-float), inset 0 0 0 1px var(--m3d-border) !important;
  }

  .printer-switch__sheet {
    border-radius: 22px 22px 0 0 !important;
  }

  .printer-switch__sheet-body {
    // The sheet lies over the top bar, so on a short screen it ends under the bar: nothing covers its stop (KAN-15032).
    max-height: min(85vh, calc(100vh - var(--muon-bar-height, 64px)));
    max-height: min(85vh, calc(100dvh - var(--muon-bar-height, 64px)));
    overflow-y: auto;
    padding-bottom: env(safe-area-inset-bottom);
    border-radius: 22px 22px 0 0;
    background: var(--m3d-surface);
  }
</style>
