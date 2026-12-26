<template>
  <v-dialog
    v-model="open"
    max-width="660"
    :fullscreen="isMobileViewport"
    :content-class="v3 ? 'command-bar__dialog command-bar__dialog--v3' : 'command-bar__dialog'"
    @keydown.esc="open = false"
  >
    <div
      class="command-bar"
      :class="{ 'command-bar--v3': v3 }"
      data-tid="command-bar"
    >
      <div class="command-bar__field">
        <frame-icon name="search" />
        <input
          ref="input"
          v-model="query"
          type="text"
          aria-autocomplete="list"
          :aria-controls="listId"
          :aria-activedescendant="activeId"
          :placeholder="searchText"
          :aria-label="searchText"
          autocomplete="off"
          spellcheck="false"
          @keydown.down.prevent="move(1)"
          @keydown.up.prevent="move(-1)"
          @keydown.enter.prevent="onEnter"
        >
        <span
          v-if="printerName"
          class="command-bar__chip"
        >{{ printerName }}</span>
        <button
          type="button"
          class="command-bar__close"
          aria-label="Close"
          @click="open = false"
        >
          <kbd v-if="!isMobileViewport">Esc</kbd>
          <frame-icon
            v-else
            name="x"
          />
        </button>
      </div>

      <p
        v-if="commandRefusal || waitingFor"
        role="alert"
        class="command-bar__empty"
        data-tid="command-bar-refusal"
      >
        {{ commandRefusal || noControlReason }}
      </p>
      <div
        :id="listId"
        ref="list"
        class="command-bar__list"
        role="listbox"
        aria-label="Commands"
      >
        <template v-for="(command, i) in results">
          <div
            v-if="i === 0 || results[i - 1].group !== command.group"
            :key="`${command.group}-head`"
            class="command-bar__group"
          >
            {{ groupHeading(command.group) }}
          </div>
          <button
            :id="optionId(i)"
            :key="command.id"
            type="button"
            role="option"
            class="command-bar__row"
            :class="{ 'command-bar__row--on': i === selected }"
            :aria-selected="i === selected ? 'true' : 'false'"
            :data-tid="`command-${command.id}`"
            @mousemove="selected = i"
            v-stop-on-landing="command.id === 'estop'"
            v-stop-press="command.id === 'estop' ? () => aimAt(command) : null"
            @click="command.id !== 'estop' && runAt(i)"
          >
            <span class="command-bar__icon">
              <frame-icon
                :name="command.icon || 'chevronRight'"
                small
              />
            </span>
            <span class="command-bar__label">
              <template v-for="(segment, s) in segmentsOf(command)">
                <b
                  v-if="segment.match"
                  :key="s"
                >{{ segment.text }}</b>
                <template v-else>{{ segment.text }}</template>
              </template>
              <span
                v-if="command.hint"
                class="command-bar__hint"
              >{{ v3 ? ' ' : ' · ' }}{{ command.hint }}</span>
            </span>
            <span class="command-bar__right">
              <span
                v-if="v3 && i === selected"
                class="command-bar__verb command-bar__verb--on"
              >&crarr; {{ (command.verb || 'open').toLowerCase() }}</span>
              <template v-else-if="command.keys && keysOn && !isMobileViewport">
                <kbd
                  v-for="key in command.keys"
                  :key="key"
                >{{ key }}</kbd>
              </template>
              <span
                v-else-if="v3 && command.meta"
                class="command-bar__meta"
              >{{ command.meta }}</span>
              <span
                v-else-if="command.verb && !v3"
                class="command-bar__verb"
              >{{ command.verb }}</span>
            </span>
          </button>
        </template>
        <p
          v-if="!results.length"
          class="command-bar__empty"
        >
          Nothing matches "{{ query }}".
        </p>
      </div>

      <div
        v-if="!isMobileViewport"
        class="command-bar__foot"
      >
        <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
        <template v-if="v3">
          <span><kbd>&crarr;</kbd> open</span>
          <span><kbd>{{ modKey }}</kbd><kbd>&crarr;</kbd> new tab</span>
        </template>
        <span v-else><kbd>Enter</kbd> run</span>
        <span class="command-bar__grow" />
        <span
          v-if="v3"
          class="command-bar__try"
        >Try &ldquo;pause&rdquo;, &ldquo;add&rdquo; or &ldquo;theme: dark&rdquo;</span>
        <span v-if="inPrinter && commandControlAvailable">Start with <kbd>&gt;</kbd> to send G-code</span>
      </div>
    </div>
  </v-dialog>
</template>

<script lang="ts">
import { stopOnLanding } from '@/directives/stop-on-landing'
import { Component, Mixins, Watch } from 'vue-property-decorator'
import FrameMixin from '@/mixins/frame'
import BrowserMixin from '@/mixins/browser'
import TypedCommandsMixin from '@/mixins/typed-commands'
import { EventBus } from '@/eventBus'
import { SocketActions } from '@/api/socketActions'
import { atPrinterLine, hostConnectionKey, isRefusal, markHostRefused } from '@/services/system/restart'
import { updateWayOf } from '@/services/updates/route'
import { emergencyStop, openPrinter } from '@/services/control/emergency-stop'
import stopPress from '@/directives/stop-press'
import type { TemperaturePreset } from '@/store/config/types'
import { visibleMacros, type MacroGroup } from '@/util/visible-macros'
import { macroGroupOf } from '@/services/macros/arrange'
import type { MoonrakerRootFile } from '@/store/files/types'
import { GROUPS, V3_GROUPS, ago, highlight, rankCommands, type Command, type CommandGroup, type Segment } from '@/services/command-bar/rank'
import { controlHomeV3, helpEnabled, searchLabel } from '@/services/flags'
import { LIBRARY_URL } from '@/services/suite/products'
import { ACCOUNT_KEY, ALL_PRINTERS_KEY, visiblePages, visibleSections } from '@/router/printerSections'
import { accountSections } from '@/services/account/model'
import { activeSlug, foreignRecordForSlug, knownPrinters, printerHomePath, printerPath, samePageFor } from '@/services/printer-pages'
import { cloudState } from '@/services/muon-cloud/state'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { remoteRouteIcon, remoteRouteLabel } from '@/services/muon-ble/link'
import { savedName } from '@/services/muon-cloud/directory'
import { jobName } from '@/services/printers-page/model'
import { preprintFor } from '@/services/jobs/preprint'
import { sayPrintHeld, startPrintOnSelected } from '@/services/print-start/selected'
import { typedStartsPrint } from '@/services/print-start/typed'
import { plateNoticeFor } from '@/services/plate/ask'
import { printerNameParts } from '@/util/printer-name'
import { presetCommands, presetSummary } from '@/util/temperature-preset'

/** Enough G-code files to find one by name, without listing a whole archive. */
const MAX_JOBS = 300

/**
 * Search or run a command (Ctrl K): printers, pages, jobs, macros and the
 * printer's own actions, in one box. A line starting with >
 * is sent as G-code.
 */
@Component({ directives: { stopOnLanding, stopPress } })
export default class CommandBar extends Mixins(FrameMixin, BrowserMixin, TypedCommandsMixin) {
  open = false
  query = ''
  selected = 0
  readonly listId = 'command-bar-list'

  created () {
    window.addEventListener('keydown', this.onKey, false)
    EventBus.bus.$on('command-bar', this.show)
  }

  beforeDestroy () {
    window.removeEventListener('keydown', this.onKey)
    EventBus.bus.$off('command-bar', this.show)
  }

  /** Ctrl K or ⌘ K opens it from anywhere, even from a text box, unless shortcuts are off. */
  onKey (event: KeyboardEvent) {
    if (!this.keysOn) return
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      if (this.open) this.open = false
      else this.show()
    }
  }

  show () {
    this.commandRefusal = ''
    this.query = ''
    this.selected = 0
    this.open = true
    // The job list loads with Jobs; the command bar asks for it when it hasn't.
    if (this.inPrinter && !this.$store.getters['files/getRootFiles']('gcodes')) {
      SocketActions.serverFilesListRoot('gcodes')
    }
    this.$nextTick(() => setTimeout(() => (this.$refs.input as HTMLInputElement | undefined)?.focus(), 50))
  }

  @Watch('query')
  onQuery () {
    this.selected = 0
  }

  /** Results can shrink with nothing typed (a printer drops off, a file list reloads): keep the highlight on a row. */
  @Watch('results.length')
  onResultsLength (n: number) {
    if (this.selected >= n) this.selected = 0
  }

  get searchText (): string {
    return searchLabel(this.$store.getters['config/getHostConfig'])
  }

  get keysOn (): boolean {
    return this.$store.state.config.uiSettings.general.enableKeyboardShortcuts
  }

  get inPrinter (): boolean {
    // A printer open over a session that has ended is not one to command; its stop is still offered.
    const ended = !cloudState.account && !!cloudState.endedPage && cloudState.endedPage === cloudState.activePrinterId &&
      isManagedApiUrl(this.$store.state.config.apiUrl)
    return !this.waitingFor && !this.sectionContext.foreign && !ended && !!activeSlug() && this.socketConnected && this.authenticated
  }

  /** Commands belong to the selected printer and to the account that selected it. */
  paletteTarget (): string {
    return JSON.stringify([
      this.$store.state.config.apiUrl,
      cloudState.activePrinterId ?? '',
      this.$route?.params?.printer ?? '',
      cloudState.account?.id ?? ''
    ])
  }

  get printerName (): string | null {
    return this.inPrinter ? printerNameParts(this.$store.getters['config/getDisplayName'] as string).name : null
  }

  get gcode (): string | null {
    const q = this.query.trimStart()
    return q.startsWith('>') ? q.slice(1).trim() : null
  }

  get results (): Command[] {
    if (this.gcode !== null) return this.gcodeCommands
    return rankCommands(this.commands, this.query, 4, this.v3 ? V3_GROUPS : GROUPS)
  }

  /** The hosted Control (Storyboard v3, frame 2.13) groups the palette by what it is for. */
  get v3 (): boolean {
    return controlHomeV3(this.$store.getters['config/getHostConfig'])
  }

  groupHeading (group: CommandGroup): string {
    return group === 'Library' ? 'Library ↗' : group
  }

  segmentsOf (command: Command): Segment[] {
    return highlight(command.label, this.gcode !== null ? '' : this.query)
  }

  optionId (i: number): string {
    return `command-bar-option-${i}`
  }

  /** What a screen reader announces as the highlighted result while focus stays in the box. */
  get activeId (): string | undefined {
    return this.results.length && this.results[this.selected] ? this.optionId(this.selected) : undefined
  }

  /** The key to hold with Enter for a new tab: ⌘ on a Mac, Ctrl elsewhere. */
  get modKey (): string {
    return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl'
  }

  /** Enter opens the highlighted result; Ctrl or ⌘ with Enter opens it in a new tab. */
  onEnter (event: KeyboardEvent) {
    // Enter that confirms an IME choice is not a command (Safari reports it as keyCode 229 without isComposing).
    if (event.isComposing || event.keyCode === 229) return
    if (event.ctrlKey || event.metaKey) this.openInNewTab(this.selected)
    else this.runAt(this.selected)
  }

  /** Only a result that is somewhere to go has a new tab; an action is never sent by a modified Enter. */
  openInNewTab (i: number) {
    const command = this.results[i]
    if (!command) return
    const href = command.href ?? (command.to ? this.$router.resolve(command.to).href : null)
    if (!href) return
    window.open(href, '_blank', 'noopener')
    this.open = false
  }

  move (by: number) {
    const n = this.results.length
    if (!n) return
    this.selected = (this.selected + by + n) % n
    this.$nextTick(() => {
      const row = (this.$refs.list as HTMLElement | undefined)?.querySelector('.command-bar__row--on')
      row?.scrollIntoView?.({ block: 'nearest' })
    })
  }

  /** The command of the row as the button goes down, for the stop. */
  aimAt (command: Command) {
    return Object.assign(() => this.runCommand(command), { printer: command.printer })
  }

  runAt (i: number) {
    return this.runCommand(this.results[i])
  }

  async runCommand (command: Command | undefined) {
    if (!command) return
    if (await command.run() !== false) this.open = false
  }

  go (path: string) {
    if (this.$route.fullPath !== path) this.$router.push(path).catch(() => {})
  }

  // -- the commands ----------------------------------------------------------

  get gcodeCommands (): Command[] {
    const gcode = this.gcode ?? ''
    // While the page's printer is not open yet the line is still there: a typed stop goes to it, anything else says why not.
    if (!this.waitingFor && (!this.inPrinter || !this.commandControlAvailable)) return []
    if (!gcode) return []
    return [{
      id: 'send-gcode',
      group: 'Do',
      label: `Send ${gcode}`,
      hint: this.waitingFor ?? this.printerName ?? undefined,
      icon: 'console',
      verb: 'Send',
      run: () => {
        // A start is checked first, for up to 3 s: the palette closes at the press, so nothing covers the stop.
        if (!this.waitingFor && typedStartsPrint(gcode)) this.open = false
        return this.sendTypedGcode(gcode)
      }
    }]
  }

  get commands (): Command[] {
    const all = [...this.doCommands, ...this.jobCommands, ...this.macroCommands, ...this.goCommands, ...this.printerCommands]
    return this.v3 ? this.v3Commands(all) : all
  }

  /**
   * Storyboard v3 frame 2.13: Printers, Files on printers, Actions, Help, Library (opens in a new tab).
   * Go to keeps the printer's own pages. The Library is its own site, so it is one link, not a page here.
   */
  v3Commands (all: Command[]): Command[] {
    const group = (command: Command): CommandGroup => {
      if (command.id === 'keys') return 'Help'
      if (command.id === 'go-printers') return 'Printers'
      if (command.group === 'Jobs') return 'Files on printers'
      if (command.group === 'Do' || command.group === 'Quick commands') return 'Actions'
      return command.group
    }
    const on = this.printerName ? `on ${this.printerName}` : ''
    const list: Command[] = all
      .map(command => ({
        ...command,
        group: group(command),
        suggested: command.suggested || command.id === 'keys',
        icon: command.group === 'Jobs' ? 'files' : command.id === 'keys' ? 'help' : command.icon,
        // A file says which printer it is on ("on Workshop M1"), then the folder it is in.
        hint: command.group === 'Jobs' ? [on, command.hint].filter(Boolean).join(' · ') || undefined : command.hint
      }))
    list.push({
      id: 'theme-dark',
      group: 'Actions',
      label: 'Theme: dark',
      words: 'appearance mode night',
      icon: 'sun',
      run: () => this.$store.dispatch('config/setAppearance', { mode: 'dark' })
    }, {
      id: 'theme-light',
      group: 'Actions',
      label: 'Theme: light',
      words: 'appearance mode day',
      icon: 'sun',
      run: () => this.$store.dispatch('config/setAppearance', { mode: 'light' })
    }, {
      id: 'add-printer',
      group: 'Actions',
      label: 'Add a printer',
      words: 'new connect find scan pair',
      icon: 'plus',
      // The page reads ?addPrinter=1 once as it opens, so this is a fresh load of it.
      run: () => { window.location.assign(this.$router.resolve('/?addPrinter=1').href) }
    })
    if (helpEnabled()) {
      list.push({ id: 'help', group: 'Help', label: 'Help', words: 'support warranty assistant', icon: 'help', run: () => this.go('/help') })
    }
    const typed = this.query.trim()
    const href = typed ? `${LIBRARY_URL}/search?q=${encodeURIComponent(typed)}` : LIBRARY_URL
    list.push({
      id: 'library',
      group: 'Library',
      label: typed ? `Search the Library for “${typed}”` : 'Library',
      hint: 'library.muon3d.com',
      words: 'models saved prints projects library.muon3d.com',
      verb: 'Open',
      meta: 'new tab ↗',
      icon: typed ? 'search' : 'library',
      suggested: true,
      href,
      run: () => { window.open(href, '_blank', 'noopener') }
    })
    return list
  }

  get doCommands (): Command[] {
    const list: Command[] = []
    const on = this.printerName ? ` on ${this.printerName}` : ''
    const target = this.paletteTarget()
    if (this.inPrinter && this.commandControlAvailable && this.klippyReady) {
      if (this.printerPrinting) {
        list.push({ id: 'pause', group: 'Do', label: 'Pause the print', keys: ['Shift', 'P'], icon: 'jobs', suggested: true, run: () => this.runPaletteCommand(target, () => this.pausePrint(), () => this.printerPrinting) })
      }
      if (this.printerPaused) {
        list.push({ id: 'resume', group: 'Do', label: 'Resume the print', keys: ['Shift', 'P'], icon: 'jobs', suggested: true, run: () => this.runPaletteCommand(target, () => this.resumePrint(), () => this.printerPaused) })
      }
      if (this.printerPrinting || this.printerPaused) {
        list.push({ id: 'cancel', group: 'Do', label: 'Stop the print', words: 'cancel abort', keys: ['Shift', 'C'], icon: 'x', run: () => this.cancelPalettePrint(target) })
      } else if (!this.printerBusy) {
        list.push({ id: 'home', group: 'Do', label: `Home all${on}`, words: 'axes g28', keys: ['Shift', 'H'], icon: 'control', suggested: true, run: () => this.runPaletteCommand(target, () => this.homeAll(), () => !this.printerBusy) })
      }
      const presets = (this.$store.getters['config/getTempPresets'] as TemperaturePreset[]) ?? []
      presets.forEach((preset, i) => list.push({
        id: `preheat-${preset.id}`,
        group: 'Do',
        label: `Preheat ${preset.name}${on}`,
        hint: presetSummary(preset) || undefined,
        words: 'heat temperature warm material',
        icon: 'control',
        suggested: i === 0 && !this.printerPrinting,
        run: () => presetCommands(preset).forEach(g => this.runPaletteCommand(target, () => this.sendGcode(g)))
      }))
      list.push({
        id: 'cool-down',
        group: 'Do',
        label: `Cool down${on}`,
        words: 'heaters off turn_off_heaters cold',
        icon: 'control',
        run: () => this.coolDown(target)
      })
    }
    if (this.inPrinter && !this.restartRefusal) {
      list.push({ id: 'restart-klipper', group: 'Do', label: 'Restart Klipper', words: 'restart reload config', icon: 'refresh', run: () => this.restartCommand(false) })
      list.push({ id: 'firmware-restart', group: 'Do', label: 'Firmware restart', words: 'firmware_restart mcu', icon: 'refresh', run: () => this.restartCommand(true) })
    }
    // Not `inPrinter`, which needs a live connection: a stop is offered for any printer that is open (KAN-12607).
    const printer = this.sectionContext.foreign ? null : openPrinter(this.$store)
    if (printer) {
      list.push({ id: 'estop', group: 'Do', label: 'Emergency stop', words: 'estop e-stop halt', keys: ['Ctrl', 'Shift', 'E'], icon: 'estop', printer: printer.name, run: () => { emergencyStop(this, printer) } })
    }
    if (this.inPrinter && this.commandControlAvailable) {
      if (!this.restartRefusal) {
        list.push({ id: 'reboot', group: 'Do', label: "Restart the printer's computer", words: 'reboot host power', icon: 'power', run: () => this.hostCommand('reboot', target) })
        list.push({ id: 'shutdown', group: 'Do', label: "Shut down the printer's computer", words: 'shutdown host power off', icon: 'power', run: () => this.hostCommand('shutdown', target) })
      }
    }
    list.push({ id: 'keys', group: 'Do', label: 'Keyboard shortcuts', words: 'keys cheat sheet help', keys: ['?'], icon: 'keyboard', run: () => { EventBus.bus.$emit('keyboard-shortcuts') } })
    return list
  }

  runPaletteCommand (target: string, send: () => void, available: () => boolean = () => true, klipperRequired = true): boolean {
    this.commandRefusal = target !== this.paletteTarget()
      ? 'Not sent. The selected printer changed. Try again.'
      : !this.inPrinter || !this.commandControlAvailable
          ? `Not sent. ${this.noControlReason}`
          : klipperRequired && (!this.klippyConnected || !this.klippyReady)
            ? 'Not sent. Klipper is not ready.'
            : !available()
                ? 'Not sent. The printer state changed. Try again.'
                : ''
    if (this.commandRefusal) return false
    send()
    return true
  }

  async cancelPalettePrint (target: string): Promise<boolean> {
    const ok = await this.$confirm(
      "The print stops and can't be picked up again. What has printed stays on the plate: take it off before the next print.",
      { title: 'Cancel this print?', buttonTrueText: 'Cancel the print', buttonFalseText: 'Keep printing', danger: true }
    )
    if (!ok) return false
    return this.runPaletteCommand(target, () => {
      SocketActions.printerPrintCancel()
      this.addConsoleEntry('CANCEL_PRINT')
    }, () => this.printerPrinting || this.printerPaused)
  }

  async coolDown (target: string): Promise<boolean> {
    if (this.printerPrinting && !(await this.$confirm('The printer is printing. With the heaters off, the print will most likely fail.', { title: 'Turn the heaters off?', buttonTrueText: 'Turn them off', buttonFalseText: 'Leave them on', danger: true }))) return false
    return this.runPaletteCommand(target, () => this.sendGcode('TURN_OFF_HEATERS'))
  }

  async restartCommand (firmware: boolean): Promise<boolean> {
    const target = this.paletteTarget()
    if (!await this.confirmCommandRestart()) return false
    if (target !== this.paletteTarget()) {
      this.commandRefusal = 'Not sent. The selected printer changed. Try again.'
      return false
    }
    // Send immediately after the final check. Moonraker's lifecycle notifications reset the UI.
    if (firmware) SocketActions.printerFirmwareRestart()
    else SocketActions.printerRestart()
    return true
  }

  async hostCommand (what: 'reboot' | 'shutdown', target = this.paletteTarget()) {
    this.commandRefusal = this.restartRefusal
    if (this.commandRefusal) return false
    const reboot = what === 'reboot'
    const ok = await this.$confirm(
      reboot ? 'The printer is out of reach for a minute or two while it restarts.' : 'It stays off until it is switched off and on again at the printer.',
      {
        title: reboot ? "Restart the printer's computer?" : "Shut down the printer's computer?",
        buttonTrueText: reboot ? 'Restart' : 'Shut down',
        danger: true
      }
    )
    if (!ok) return false
    this.commandRefusal = target !== this.paletteTarget() ? 'Not sent. The selected printer changed. Try again.' : this.restartRefusal
    if (this.commandRefusal) return false
    const refused = (error: { code?: number }) => {
      const way = updateWayOf(this.$store.state.config.apiUrl)
      if (!isRefusal(error) || way === 'plain') return
      markHostRefused(hostConnectionKey(this.$store.state.config.apiUrl, cloudState.activePrinterId, remoteRouteLabel(cloudState.activePrinterId)))
      EventBus.bus.$emit('flashMessage', { text: atPrinterLine(way), type: 'warning', open: true, timeout: 15000 })
    }
    if (reboot) SocketActions.machineReboot(refused)
    else SocketActions.machineShutdown(refused)
    return true
  }

  get jobCommands (): Command[] {
    if (!this.inPrinter || !this.commandControlAvailable || !this.klippyReady || this.printerBusy) return []
    const target = this.paletteTarget()
    const files = (this.$store.getters['files/getRootFiles']('gcodes') as MoonrakerRootFile[] | undefined) ?? []
    return [...files]
      .filter(f => /\.(gcode|g|gco|bgcode)$/i.test(f.path) && !f.path.split('/').some(part => part.startsWith('.')))
      .sort((a, b) => b.modified - a.modified)
      .slice(0, MAX_JOBS)
      .map(f => {
        const folder = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''
        return {
          id: `job-${f.path}`,
          group: 'Jobs' as const,
          label: jobName(f.path) ?? f.path,
          hint: folder || undefined,
          words: 'print',
          verb: 'Print',
          meta: ago(f.modified),
          icon: 'jobs',
          run: () => this.printJob(f.path, target)
        }
      })
  }

  async printJob (path: string, target = this.paletteTarget()) {
    const preprint = await preprintFor(this, path)
    const ok = await this.$confirm('', {
      buttonTrueText: 'Start print',
      width: 620,
      preprint,
      plateNotice: plateNoticeFor(this.$store.state)
    })
    if (!ok) return
    if (this.printerPrinting || this.printerPaused) {
      this.open = false
      sayPrintHeld(this)
      return false
    }
    const idle = () => !this.printerBusy
    if (!this.runPaletteCommand(target, () => {}, idle)) return false
    const spoolman = this.$store.getters['spoolman/getAvailable'] && this.$store.state.config.uiSettings.spoolman.autoSpoolSelectionDialog
    if (spoolman) {
      this.$store.commit('spoolman/setDialogState', { show: true, filename: path })
      return
    }
    // Closed before the printer is read: nothing covers the stop meanwhile.
    this.open = false
    const sent = await startPrintOnSelected(path, {
      printer: () => this.$store.state.config.apiUrl,
      still: () => this.runPaletteCommand(target, () => {}, idle)
    })
    if (sent) this.go(printerHomePath())
    return sent
  }

  get macroCommands (): Command[] {
    if (!this.inPrinter || !this.commandControlAvailable || !this.klippyReady) return []
    const target = this.paletteTarget()
    const printing = this.printerPrinting || this.printerPaused
    // Moving the toolhead is off while printing (KAN-2606): the macros that are plain moves are not offered.
    const macros = visibleMacros(this.$store.getters['macros/getVisibleMacros'] as MacroGroup[]).filter(m => !(printing && macroGroupOf(m.name) === 'moving'))
    return macros.map(m => ({
      id: `macro-${m.name}`,
      group: 'Quick commands' as const,
      label: m.name.toUpperCase(),
      hint: m.config?.description && m.config.description !== 'G-Code macro' ? m.config.description : undefined,
      words: 'macro run',
      verb: 'Run',
      icon: 'console',
      run: () => this.runPaletteCommand(target, () => this.sendGcode(m.name.toUpperCase()))
    }))
  }

  get goCommands (): Command[] {
    const list: Command[] = [{
      id: 'go-printers',
      group: 'Go to',
      label: 'All printers',
      words: 'home fleet printers',
      keys: ['G', ALL_PRINTERS_KEY.toUpperCase()],
      icon: 'printers',
      suggested: !this.printerFrame,
      to: '/',
      run: () => this.go('/')
    }, ...this.accountCommands]
    if (!activeSlug() && !this.sectionContext.foreign) return list
    for (const section of visibleSections(this.sectionContext)) {
      list.push({
        id: `go-${section.id}`,
        group: 'Go to',
        label: section.label,
        words: [section.group === 'tools' ? 'tools' : '', ...section.pages.map(p => p.label)].join(' '),
        keys: ['G', section.key.toUpperCase()],
        icon: section.icon,
        suggested: section.id === 'jobs' || section.id === 'overview',
        to: this.sectionTo(section),
        run: () => this.go(this.sectionTo(section))
      })
      for (const page of visiblePages(section, this.sectionContext).slice(1)) {
        list.push({
          id: `go-${section.id}-${page.path}`,
          group: 'Go to',
          label: `${section.label} › ${page.label}`,
          icon: section.icon,
          to: this.pageTo(page),
          run: () => this.go(this.pageTo(page))
        })
      }
    }
    return list
  }

  /** Your account and its sections (KAN-532): G A, then each by name. */
  get accountCommands (): Command[] {
    if (!cloudState.account) return []
    return accountSections().map(section => section.id === 'overview'
      ? {
          id: 'go-account',
          group: 'Go to' as const,
          label: 'Account',
          words: 'account profile me sign out',
          keys: ['G', ACCOUNT_KEY.toUpperCase()],
          icon: 'user',
          to: '/account',
          run: () => this.go('/account')
        }
      : {
          id: `go-account-${section.id}`,
          group: 'Go to' as const,
          label: `Account › ${section.label}`,
          words: 'account',
          icon: section.icon,
          to: `/account/${section.id}`,
          run: () => this.go(`/account/${section.id}`)
        })
  }

  /** Each printer this browser knows, once; on a printer's page, the same page of the other. */
  get printerCommands (): Command[] {
    const seen = new Set<string>()
    const current = this.sectionContext.foreign ? this.$route.params.printer : activeSlug()
    const list: Command[] = []
    for (const target of knownPrinters()) {
      if (seen.has(target.slug)) continue
      seen.add(target.slug)
      const raw = target.kind === 'local'
        ? savedName(target.instance)
        : target.kind === 'cloud'
          ? cloudState.printers.find(p => p.id === target.printerId)?.name ?? target.slug
          : foreignRecordForSlug(target.slug)?.name ?? target.slug
      const parts = printerNameParts(raw)
      const here = target.slug === current
      list.push({
        id: `printer-${target.slug}`,
        group: 'Printers',
        label: parts.name,
        hint: [parts.suffix, here ? 'open now' : target.kind === 'cloud' ? (remoteRouteIcon(target.printerId) === 'bluetooth' ? remoteRouteLabel(target.printerId).replace(/^Via /, 'via ') : 'over the cloud') : null].filter(Boolean).join(' · ') || undefined,
        words: `${target.slug} printer switch`,
        verb: 'Open',
        icon: 'printers',
        suggested: !here && list.length < 3,
        to: this.printerFrame ? samePageFor(this.$route, target.slug) : printerPath(target.slug),
        run: () => this.go(this.printerFrame ? samePageFor(this.$route, target.slug) : printerPath(target.slug))
      })
    }
    return list
  }
}
</script>

<style lang="scss" scoped>
  .command-bar {
    display: flex;
    flex-direction: column;
    max-height: min(640px, calc(100vh - 120px));
    overflow: hidden;
    border-radius: 22px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
    box-shadow: var(--m3d-shadow-float), inset 0 0 0 1px var(--m3d-border);
  }

  :deep(.command-bar__dialog.v-dialog--fullscreen) .command-bar {
    max-height: 100vh;
    height: 100%;
    border-radius: 0;
  }

  .command-bar__field {
    display: flex;
    flex: none;
    align-items: center;
    gap: 12px;
    padding: 18px 18px 14px 20px;
    border-bottom: 1px solid var(--m3d-border);
    color: var(--m3d-text-muted);

    input {
      flex: 1 1 0;
      min-width: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: var(--m3d-text);
      font: inherit;
      font-size: 20px;

      // The field is the whole bar; a ring round the text box marks nothing.
      &:focus-visible {
        outline: none;
      }
    }
  }

  .command-bar__chip {
    flex: none;
    height: 28px;
    padding: 0 12px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font-size: 12px;
    font-weight: 500;
    line-height: 28px;
  }

  .command-bar__close {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    min-width: 32px;
    height: 32px;
    border-radius: 8px;
    color: var(--m3d-text-muted);
  }

  .command-bar__list {
    flex: 1 1 auto;
    padding: 8px 10px 10px;
    overflow-y: auto;
  }

  .command-bar__group {
    padding: 12px 12px 6px;
    color: var(--m3d-text-muted);
    font-family: var(--m3d-font-mono);
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .command-bar__row {
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 48px;
    padding: 0 12px;
    border-radius: 12px;
    color: var(--m3d-text);
    font-size: 14px;
    text-align: left;
  }

  .command-bar__row--on {
    background: var(--m3d-surface-2);
  }

  .command-bar__icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 9px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
  }

  .command-bar__row--on .command-bar__icon {
    background: var(--m3d-accent-soft);
    color: var(--m3d-accent);
  }

  .command-bar__label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;

    b {
      color: var(--m3d-accent);
      font-weight: 700;
    }
  }

  .command-bar__hint {
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .command-bar__right {
    display: flex;
    align-items: center;
    gap: 4px;

    kbd {
      min-width: 22px;
      text-align: center;
    }
  }

  .command-bar__verb {
    color: var(--m3d-text-subtle);
    font-size: 12px;
  }

  .command-bar__empty {
    margin: 0;
    padding: 24px 12px;
    color: var(--m3d-text-muted);
    text-align: center;
  }

  .command-bar__foot {
    display: flex;
    flex: none;
    align-items: center;
    gap: 16px;
    padding: 12px 20px;
    border-top: 1px solid var(--m3d-border);
    color: var(--m3d-text-muted);
    font-size: 12px;

    kbd + kbd {
      margin-left: 2px;
    }

    kbd {
      margin-right: 4px;
    }

    span {
      white-space: nowrap;
    }
  }

  .command-bar__grow {
    flex: 1 1 auto;
  }

  .command-bar__meta,
  .command-bar__verb--on {
    color: var(--m3d-text-muted);
    font-family: var(--m3d-font-mono);
    font-size: 11px;
    white-space: nowrap;
  }

  .command-bar__try {
    min-width: 0;
    overflow: hidden;
    color: var(--m3d-text-subtle);
    text-overflow: ellipsis;
  }

  // Storyboard v3, frame 2.13: closer rows, the highlighted one tinted with the accent.
  .command-bar--v3 {
    .command-bar__field {
      height: 54px;
      padding-block: 0;
    }

    .command-bar__close kbd {
      display: inline-flex;
      align-items: center;
      height: 19px;
    }

    .command-bar__foot {
      height: 37px;
      padding-block: 0;
    }

    .command-bar__row {
      min-height: 38px;
      gap: 12px;
      grid-template-columns: 28px minmax(0, 1fr) auto;
    }

    .command-bar__icon {
      width: 28px;
      height: 28px;
      border-radius: 14px;
    }

    .command-bar__row--on {
      background: var(--m3d-accent-soft);
    }

    .command-bar__label {
      font-weight: 400;
    }

    .command-bar__hint {
      font-weight: 400;
    }

    .command-bar__group {
      padding: 10px 12px 4px;
      font-size: 10px;
      text-transform: none;
    }
  }
</style>

<style lang="scss">
  .v-dialog.command-bar__dialog:not(.v-dialog--fullscreen) {
    align-self: flex-start;
    margin-top: 12vh;
    overflow: visible;
    box-shadow: none;

    &.command-bar__dialog--v3 {
      margin-top: calc(var(--muon-safe-top, 0px) + 70px);
    }
  }
</style>
