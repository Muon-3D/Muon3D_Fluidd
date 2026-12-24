<template>
  <div
    id="versions"
    class="soft"
    data-tid="software-settings"
  >
    <section
      class="soft__panel soft__hero"
      data-tid="software-hero"
    >
      <header class="soft__head">
        <span
          class="soft__hero-ico"
          :class="`soft__hero-ico--${chip.tone}`"
        >
          <frame-icon :name="heroIcon" />
        </span>
        <div class="soft__titles">
          <span
            class="soft__eyebrow"
            :class="`soft__chip--${chip.tone}`"
            data-tid="software-state"
          >{{ chip.text }}</span>
          <h2 data-tid="software-hero-title">
            {{ heroTitle }}
          </h2>
          <p data-tid="software-hero-sub">
            {{ heroSub }}
          </p>
        </div>
        <button
          type="button"
          class="cbtn cbtn--sm soft__check"
          :disabled="checking || active"
          data-tid="software-check"
          @click="check"
        >
          <frame-icon
            name="refresh"
            small
          />
          {{ checking ? 'Checking…' : 'Check now' }}
        </button>
      </header>

      <p
        v-if="!status"
        class="soft__note"
      >
        {{ unavailableText }}
      </p>

      <template v-else>
        <div
          v-if="active"
          class="soft__progress"
          data-tid="software-progress"
        >
          <span class="soft__bar"><i :style="{ width: `${progress ?? 0}%` }" /></span>
          <router-link
            :to="updatingTo"
            class="soft__link"
          >
            See progress
          </router-link>
        </div>

        <p
          v-if="outcomeText"
          class="soft__note soft__note--warn"
          data-tid="software-outcome"
        >
          {{ outcomeText }}
        </p>

        <div
          v-for="p in problems"
          :key="p.tid"
          class="soft__problem"
          :data-tid="p.tid"
        >
          <p class="soft__note soft__note--warn">
            <b>{{ p.title }}</b> {{ p.reason }}<template v-if="p.when">
              {{ p.when }}
            </template>
          </p>
          <button
            v-if="p.again"
            type="button"
            class="cbtn cbtn--sm"
            :disabled="checking"
            :data-tid="`${p.tid}-again`"
            @click="check"
          >
            {{ p.again }}
          </button>
          <small
            class="soft__code"
            :data-tid="`${p.tid}-code`"
          >For support: {{ p.code }}</small>
        </div>

        <details
          v-if="available && status.release_notes"
          class="soft__notes"
          data-tid="software-whats-new"
        >
          <summary>
            <b>What's new</b>
            <span>{{ notesTeaser }}</span>
          </summary>
          <p>{{ status.release_notes }}</p>
        </details>

        <p
          v-if="restartReady"
          class="soft__note"
          data-tid="software-staged"
        >
          {{ stagedText }}
        </p>

        <p
          v-else-if="available && !active"
          class="soft__note"
          data-tid="software-how-long"
        >
          {{ estimateText }}
        </p>

        <div
          v-if="queued"
          class="soft__queued"
          data-tid="software-queued"
        >
          <frame-icon
            name="clock"
            small
          />
          <span>{{ queuedText }}</span>
          <button
            type="button"
            class="cbtn cbtn--sm cbtn--ghost"
            data-tid="software-queued-cancel"
            @click="cancelQueued"
          >
            Cancel
          </button>
        </div>

        <div
          v-if="restartOffered && !mayRestartUpdate && !active && !knob"
          class="soft__actions"
        >
          <span
            class="soft__why"
            data-tid="software-restart-elsewhere"
          >{{ restartElsewhere }}</span>
        </div>
        <div
          v-else-if="mayDo('update_install') && !active && !knob && (restartReady || (available && !queued))"
          class="soft__actions"
        >
          <button
            v-if="restartReady"
            type="button"
            class="cbtn cbtn--primary soft__go"
            :disabled="starting || !!restartWhy"
            :title="restartWhy"
            data-tid="software-restart"
            @click="restartToUpdate"
          >
            {{ restartOffered ? 'Restart now' : 'Restart now to update' }}
          </button>
          <button
            v-else
            type="button"
            class="cbtn cbtn--primary soft__go"
            :disabled="starting || !canAskInstall"
            :title="askBlocked"
            data-tid="software-install"
            @click="openInstall"
          >
            {{ installProblem && installProblem.code !== 'no_slot_record' ? 'Try again' : 'Install…' }}
          </button>
          <span
            v-if="restartReady && restartWhy"
            class="soft__why"
            data-tid="software-restart-why"
          >{{ restartWhy }}</span>
          <span
            v-else-if="!restartReady && askBlocked"
            class="soft__why"
            data-tid="software-install-why"
          >{{ askBlocked }}</span>
        </div>
        <p
          v-if="installRefusal"
          class="soft__note soft__note--warn"
          role="status"
          data-tid="software-install-refusal"
        >
          {{ installRefusal }}
        </p>
        <div
          v-if="knob"
          class="soft__actions"
        >
          <button
            type="button"
            class="cbtn cbtn--primary"
            :disabled="knobBusy"
            data-tid="software-knob-pressed"
            @click="knobPressed"
          >
            I pressed it
          </button>
        </div>
      </template>
    </section>

    <h3 class="soft__section">
      How updates arrive
    </h3>
    <section
      class="soft__panel"
      data-tid="software-policy"
    >
      <template v-if="autoInstall !== null">
        <div class="soft__row">
          <div class="soft__titles">
            <h3>Automatic updates</h3>
            <p data-tid="software-auto-text">
              {{ autoText }}
            </p>
          </div>
          <toggle-switch
            :value="autoInstall"
            :disabled="saving !== ''"
            label="Automatic updates"
            data-tid="software-auto"
            @input="setFlag('auto', $event)"
          />
        </div>
        <div
          v-if="presence !== null"
          class="soft__row"
        >
          <div class="soft__titles">
            <h3>Confirm on the printer before installing</h3>
            <p>Someone presses the knob on the printer before a new version installs.</p>
          </div>
          <toggle-switch
            :value="presence"
            :disabled="saving !== ''"
            label="Confirm on the printer before installing"
            data-tid="software-presence"
            @input="setFlag('presence', $event)"
          />
        </div>
        <p
          v-if="policyNote"
          class="soft__note soft__note--warn"
          data-tid="software-policy-note"
        >
          {{ policyNote }}
        </p>
      </template>
      <p
        v-else
        class="soft__note"
        data-tid="software-policy-unknown"
      >
        {{ policyLoaded ? "This printer doesn't report its update settings yet." : 'Asking the printer…' }}
      </p>
      <div class="soft__row">
        <div class="soft__titles">
          <h3>Tell me when one is ready</h3>
          <p>A notice in the bell at the top.</p>
        </div>
        <toggle-switch
          :value="enableNotifications"
          label="Tell me when an update is ready"
          @input="enableNotifications = $event"
        />
      </div>
      <div
        class="soft__row"
        data-tid="software-channel"
      >
        <div class="soft__titles">
          <h3>Channel</h3>
          <p>{{ channelText }}</p>
        </div>
        <span
          class="soft__value"
          data-tid="software-channel-value"
        >{{ channelName }}<small
          v-if="channelHint"
          data-tid="software-channel-legacy"
        > ({{ channelHint }})</small></span>
      </div>
    </section>

    <h3 class="soft__section">
      History
    </h3>
    <section
      class="soft__panel"
      data-tid="software-history"
    >
      <div
        v-for="(entry, i) in history"
        :key="`${entry.at}-${i}`"
        class="soft__row soft__hist"
        :data-outcome="entry.outcome"
        data-tid="software-history-row"
      >
        <span
          class="soft__hist-ico"
          :class="`soft__hist-ico--${entry.outcome}`"
        >
          <frame-icon
            :name="entry.outcome === 'updated' ? 'check' : 'refresh'"
            small
          />
        </span>
        <div class="soft__titles">
          <h3>{{ entryVersion(entry) }}</h3>
          <p>{{ entryLine(entry) }}</p>
        </div>
      </div>
      <p
        v-if="!history.length"
        class="soft__note"
        data-tid="software-history-empty"
      >
        {{ installed !== 'unknown' ? `On ${installed}. ` : '' }}No completed updates to show.
      </p>
    </section>

    <template v-if="others.length">
      <h3 class="soft__section">
        Developer mode only
      </h3>
      <locked-row
        v-if="othersLocked"
        label="Other software"
        reason-text="Update Klipper, Moonraker or system packages on their own. On a Muon printer this can break the matched set."
        data-tid="software-others-locked"
      />
      <task-fold
        v-else
        v-model="otherSoftwareOpen"
        fold-id="settings-other-software"
        title="Other software"
        summary="What else this printer's updater looks after"
        class="soft__panel"
        data-tid="software-others"
      >
        <div
          v-for="c in others"
          :key="c.key"
          class="soft__row"
        >
          <div class="soft__titles">
            <h3>{{ c.title }}</h3>
            <p>{{ c.text }}</p>
          </div>
          <button
            v-if="c.update"
            type="button"
            class="cbtn"
            :disabled="busy || !!otherUpdateBlocked"
            :title="otherUpdateBlocked"
            @click="updateOther(c.key)"
          >
            Update
          </button>
        </div>
      </task-fold>
    </template>

    <router-link
      :to="accessTo"
      class="soft__link"
      data-tid="software-access-link"
    >
      <frame-icon
        name="user"
        small
      />
      <span><b>Who may install updates</b>, and from where, is in People and access.</span>
      <span class="soft__link-go">People and access ›</span>
    </router-link>

    <v-dialog
      v-model="installDialog"
      max-width="460"
    >
      <div
        v-if="installDialog"
        class="soft__dialog"
        data-tid="software-install-dialog"
      >
        <h3>Install {{ heroTitle }}?</h3>
        <p>{{ estimateText }} Everyone using it sees "Updating".</p>
        <div
          class="soft__when"
          role="radiogroup"
          aria-label="When to install"
        >
          <button
            v-for="w in whenOptions"
            :key="w.value"
            type="button"
            role="radio"
            class="soft__when-row"
            :aria-checked="when === w.value"
            :disabled="!!w.why"
            :data-tid="`software-install-${w.value}`"
            @click="when = w.value"
          >
            <span class="soft__titles">
              <b>{{ w.label }}</b>
              <small>{{ w.why || w.line }}</small>
            </span>
            <span class="soft__tick">
              <frame-icon
                v-if="when === w.value"
                name="check"
                small
              />
            </span>
          </button>
        </div>
        <div class="soft__dialog-buttons">
          <button
            type="button"
            class="cbtn cbtn--ghost"
            data-tid="software-install-cancel"
            @click="installDialog = false"
          >
            Not now
          </button>
          <button
            type="button"
            class="cbtn cbtn--primary"
            :disabled="!when"
            data-tid="software-install-go"
            @click="confirmWhen"
          >
            Install
          </button>
        </div>
      </div>
    </v-dialog>
  </div>
</template>

<script lang="ts">
import { Component, Mixins, Watch } from 'vue-property-decorator'
import TypedCommandsMixin from '@/mixins/typed-commands'
import { SocketActions } from '@/api/socketActions'
import { ACTIVE_PHASES, bannerVisible, channelLabel, channelOf, channelSourceOf, commitPending, installEstimate, isStaged, stagedUnverified, versionLabel, type AuxUpdateStatus } from '@/services/updates/model'
import { awaitLegacyStart, legacyPending } from '@/services/updates/legacy'
import { currentOutcome, installStarted, poll, updateWatch } from '@/services/updates/watch'
import { scopedPath } from '@/router/printerPagePaths'
import { activeSlug } from '@/services/printer-pages'
import { printerNameParts } from '@/util/printer-name'
import ToggleSwitch from '@/components/control/ToggleSwitch.vue'
import TaskFold from '@/components/control/TaskFold.vue'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import LockedRow from '@/components/settings/gates/LockedRow.vue'
import MuonGatesMixin from '@/mixins/muon-gates'
import { afterPrint, cancelAfterPrint, loadAfterPrint, otaComponent, queueAfterPrint, type QueuedInstall } from '@/services/updates/after-print'
import { RESTART_ELSEWHERE, RESTART_PATH, startInstall, type StartResult } from '@/services/updates/start'
import { agoText, checkAnswered, installProblem, standingOf, type Problem, type Standing } from '@/services/updates/standing'
import { CHECK_FAILED } from '@/services/updates/reasons'
import { fetchPrinterHistory, historyLine, loadHistory, historyAuditKey, printerHistory, updateHistory, type HistoryEntry } from '@/services/updates/history'
import {
  AUTO_INSTALL_PATH, AUTO_OFF_TEXT, AUTO_ON_TEXT, KNOB_TEXT, PRESENCE_PATH, RESTART_READY_TEXT, STAGED_TEXT,
  anyHot, flagOf, needsKnob, restartBlocked, restartOffered, stagedReady, type PolicyStatus
} from '@/services/updates/policy'
import { classifyRefusal, isPanelOnlyRefusal, panelOnlyMessage, permissionMessage } from '@/services/wifi/panel-only'
import { cloudState } from '@/services/muon-cloud/state'
import type { Heater } from '@/store/printer/types'

interface InstallSnapshot {
  target: unknown;
  component: string;
  from: string | null;
  to: string | null;
  restart?: boolean;
  /** The printer's own restart route, for an update that is written and armed. */
  path?: string;
}

/** A problem as the page shows it. */
interface ShownProblem extends Problem {
  tid: string;
  when: string;
  /** The button beside it; empty when Install… already says it. */
  again: string;
}

/** How long a check may take: up to 30 s before it may start, and a minute for the answer. */
const CHECK_WAIT_MS = 100 * 1000
const CHECK_LOOK_MS = 2000

type When = 'now' | 'after'

interface OtherComponent {
  key: string;
  title: string;
  text: string;
  update: boolean;
}

/**
 * Settings › Updates: the printer's own software (MuonOS) as the printer's
 * Aux API reports it: what's installed, what's ready, when it last looked,
 * and Install, which opens the Updating page. Moonraker's update row for
 * MuonOS shows "?" for its versions (OtaDeploy), so this reads the Aux API.
 * Whatever else the updater looks after is available in a nearby fold.
 *
 * Automatic updates (KAN-1925): new versions always download in the
 * background; with the switch on, the printer installs a staged one the next
 * time it restarts, and "Restart now to update" does that now. Control never
 * restarts the printer on its own.
 */
@Component({ components: { ToggleSwitch, TaskFold, FrameIcon, LockedRow } })
export default class SoftwareSettings extends Mixins(TypedCommandsMixin, MuonGatesMixin) {
  checking = false
  otherSoftwareOpen = false
  installRefusal = ''
  autoInstall: boolean | null = null
  presence: boolean | null = null
  policyLoaded = false
  policyNote = ''
  saving = ''
  installDialog = false
  when: When | null = null
  pending: InstallSnapshot | null = null

  /** The printer's own list from /update/history, for firmware that does not put it on /update/status. */
  fetchedHistory: HistoryEntry[] | null = null

  async mounted () {
    await poll()
    this.loadPolicy()
    this.loadKept()
    this.historyReady = true
  }

  beforeDestroy () {
    this.gone = true
    if (this.knobTimer) clearTimeout(this.knobTimer)
  }

  historyReady = false
  historyRequest = 0

  get auditKey (): string | null {
    return this.historyReady ? historyAuditKey(this.watchedPrinter, this.status) : null
  }

  @Watch('auditKey')
  async loadPrinterHistory (key: string | null) {
    const request = ++this.historyRequest
    this.fetchedHistory = null
    if (key === null) return
    const list = await fetchPrinterHistory(url => this.$httpClient.get(url, { validateStatus: () => true }))
    if (request === this.historyRequest && key === this.auditKey) this.fetchedHistory = list
  }

  @Watch('active')
  onActive (active: boolean) {
    if (active) {
      this.clearKnob()
      this.installRefusal = ''
    }
  }

  @Watch('watchedPrinter')
  loadKept () {
    this.unanswered = null
    this.clearKnob()
    this.installRefusal = ''
    loadAfterPrint(this.watchedPrinter)
    loadHistory(this.watchedPrinter)
  }

  get watchedPrinter (): string {
    return updateWatch.printer
  }

  // -- the hero ---------------------------------------------------------------

  get heroIcon (): string {
    if (this.chip.tone === 'ok') return 'check'
    if (this.outcomeText) return 'alert'
    return 'download'
  }

  /** "MuonOS 6 November 2026": the one ready, else the one it has. */
  get heroTitle (): string {
    const v = this.available ? this.status?.target_version : this.status?.current_version
    return v ? `MuonOS ${versionLabel(v).text.split(' · ')[0]}` : 'MuonOS'
  }

  get heroSub (): string {
    if (!this.status) return "The printer's system, Klipper, its screen and Control, updated together."
    const have = versionLabel(this.status.current_version).text.split(' · ')[0]
    return `${this.standing.upToDate && !this.looking ? 'Up to date' : `You have ${have}`} · ${this.checkedText}`
  }

  // -- what may be said about it --------------------------------------------------

  /** The printer didn't finish a check asked for here in the time it may take. */
  unanswered: { problem: Problem, before: AuxUpdateStatus | null } | null = null
  gone = false

  /** Gone as soon as the printer has finished a newer check after all. */
  get noAnswer (): Problem | null {
    return this.unanswered && !checkAnswered(this.unanswered.before, this.status) ? this.unanswered.problem : null
  }

  get standing (): Standing {
    return standingOf(this.status)
  }

  /** A check is running: the last answer is not shown as the new one. */
  get looking (): boolean {
    return this.checking || this.standing.checking
  }

  get installProblem (): Problem | null {
    if (this.active) return null
    // Printers with a session say there how the install ended.
    return currentOutcome() === 'failed' ? installProblem(this.status, this.status?.session?.error ?? this.status?.install?.error ?? {}) : this.standing.install
  }

  get problems (): ShownProblem[] {
    if (this.active) return []
    const shown = (p: Problem | null, tid: string, again: string): ShownProblem[] => {
      const ago = agoText(p?.at)
      return p ? [{ ...p, tid, again, when: ago && `Tried ${ago}.` }] : []
    }
    return [
      ...shown(this.installProblem, 'software-install-problem', this.available ? '' : 'Try again'),
      ...(this.looking ? [] : shown(this.noAnswer ?? this.standing.check, 'software-check-problem', 'Check again'))
    ]
  }

  get notesTeaser (): string {
    const notes = (this.status?.release_notes ?? '').replace(/\s+/g, ' ').trim()
    return notes.length > 110 ? `${notes.slice(0, 107)}…` : notes
  }

  // -- install now or after this print ------------------------------------------

  get queued (): QueuedInstall | null {
    return afterPrint.printer === this.watchedPrinter ? afterPrint.queued : null
  }

  get queuedText (): string {
    const file = this.queued?.file ? ` (${this.queued.file.replace(/\.gcode$/i, '')})` : ''
    return `Installs after this print${file}. ${this.printerName} keeps printing until then.`
  }

  get printFile (): string | null {
    return this.$store.state.printer?.printer?.print_stats?.filename || null
  }

  /** Install… opens: everything but "printing", which offers "after this print" instead. */
  get askBlocked (): string {
    if (this.waitingForStart) return this.waitingForStart
    if (this.printerJobRunning && this.available && this.commandControlAvailable && this.klippyConnected && !this.active) return ''
    return this.installBlocked
  }

  get canAskInstall (): boolean {
    return this.available && !this.askBlocked
  }

  get whenOptions (): Array<{ value: When, label: string, line: string, why: string }> {
    const busy = this.printerJobRunning
    return [
      { value: 'now', label: 'Install now', line: 'Starts the update now.', why: busy ? 'Not while printing.' : this.printerBusyOnly ? 'Not while the printer is busy.' : '' },
      { value: 'after', label: 'Install after this print', line: this.printFile ? `When ${this.printFile.replace(/\.gcode$/i, '')} ends.` : 'When the print ends.', why: busy ? '' : 'Nothing is printing.' }
    ]
  }

  snapshot (): InstallSnapshot {
    return { target: this.commandTarget, component: this.otaKey, from: this.status?.current_version ?? null, to: this.status?.target_version ?? null }
  }

  openInstall () {
    this.installRefusal = this.askBlocked
    if (!this.canAskInstall) return
    this.pending = this.snapshot()
    this.when = this.printerJobRunning ? 'after' : 'now'
    this.installDialog = true
  }

  async confirmWhen () {
    const pending = this.pending
    const when = this.when
    this.installDialog = false
    if (!pending || !when) return
    if (when === 'now') await this.install(pending)
    else this.queueInstall(pending)
  }

  /** "After this print": kept until the print is over, then App sends it (services/updates/after-print). */
  queueInstall (pending: InstallSnapshot) {
    this.installRefusal = ''
    if (pending.target !== this.commandTarget) this.installRefusal = 'Not kept. The selected printer or account changed. Try again.'
    else if (pending.to !== (this.status?.target_version ?? null)) this.installRefusal = 'Not kept. The available version changed. Check again.'
    else if (!this.printerJobRunning) this.installRefusal = 'The print has ended: install it now instead.'
    else if (this.askBlocked) this.installRefusal = `Not kept. ${this.askBlocked}`
    if (this.installRefusal) return
    queueAfterPrint(this.watchedPrinter, { from: pending.from, to: pending.to, file: this.printFile, at: Date.now() })
  }

  cancelQueued () {
    cancelAfterPrint()
  }

  // -- history ------------------------------------------------------------------

  get history (): HistoryEntry[] {
    return printerHistory(this.status, this.fetchedHistory) ?? this.fetchedHistory ?? (updateHistory.printer === this.watchedPrinter ? updateHistory.entries : [])
  }

  entryVersion (entry: HistoryEntry): string {
    return entry.version ? versionLabel(entry.version).text.split(' · ')[0] : 'An update'
  }

  entryLine (entry: HistoryEntry): string {
    const date = new Date(entry.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
    return [historyLine(entry, this.printerName), channelLabel(entry.channel ?? null), date].filter(Boolean).join(' · ')
  }

  /** On a Muon printer the parts are updated together; one at a time is for developer mode. */
  get othersLocked (): boolean {
    return this.isMuonPrinter === true && !this.devModeEnabled
  }

  async loadPolicy () {
    const get = async (url: string) => {
      try {
        const r = await this.$httpClient.get(url, { validateStatus: () => true })
        return r.status >= 200 && r.status < 300 ? r.data : null
      } catch {
        return null
      }
    }
    const [auto, presence] = await Promise.all([get(AUTO_INSTALL_PATH), get(PRESENCE_PATH)])
    const status = this.status as PolicyStatus | null
    this.autoInstall = flagOf(auto, 'enabled') ?? (typeof status?.auto_install === 'boolean' ? status.auto_install : null)
    this.presence = flagOf(presence, 'required') ?? (typeof status?.install_presence_required === 'boolean' ? status.install_presence_required : null)
    this.policyLoaded = true
  }

  get autoText (): string {
    return this.autoInstall ? AUTO_ON_TEXT : AUTO_OFF_TEXT
  }

  /** Send the owner's choice; the printer keeps what it accepts and refuses the rest. */
  async setFlag (which: 'auto' | 'presence', value: boolean) {
    if (this.saving) return
    this.saving = which
    this.policyNote = ''
    const url = which === 'auto' ? AUTO_INSTALL_PATH : PRESENCE_PATH
    const body = which === 'auto' ? { enabled: value } : { required: value }
    try {
      const r = await this.$httpClient.post(url, body, { validateStatus: () => true })
      if (r.status === 202 || needsKnob(r.data)) {
        this.policyNote = `${KNOB_TEXT}. The setting changes when you do.`
      } else if (r.status >= 200 && r.status < 300) {
        const kept = flagOf(r.data, which === 'auto' ? 'enabled' : 'required') ?? value
        if (which === 'auto') this.autoInstall = kept
        else this.presence = kept
      } else if (isPanelOnlyRefusal({ response: r })) {
        this.policyNote = panelOnlyMessage('change how it updates')
      } else if (classifyRefusal({ response: r }).kind === 'permission') {
        this.policyNote = permissionMessage(classifyRefusal({ response: r }) as Extract<ReturnType<typeof classifyRefusal>, { kind: 'permission' }>, !!cloudState.account)
      } else {
        this.policyNote = "The printer didn't take that change. Try again."
      }
    } catch {
      this.policyNote = "The printer didn't answer. Try again."
    } finally {
      this.saving = ''
    }
  }

  /** Staged, checked, and the printer installs it on its next restart. */
  get restartReady (): boolean {
    return this.restartOffered || this.restartStaged
  }

  readonly restartElsewhere = RESTART_ELSEWHERE

  get restartOffered (): boolean {
    return this.available && restartOffered(this.status)
  }

  get restartStaged (): boolean {
    return !!this.autoInstall && this.available && stagedReady(this.status)
  }

  get stagedText (): string {
    return this.restartOffered ? RESTART_READY_TEXT : STAGED_TEXT
  }

  get hot (): boolean {
    return anyHot((this.$store.getters['printer/getHeaters'] as Heater[]) ?? [])
  }

  get restartWhy (): string {
    if (this.waitingForStart) return this.waitingForStart
    return restartBlocked({
      status: this.status,
      canControl: this.commandControlAvailable,
      noControl: this.noControlReason,
      klippyConnected: this.klippyConnected,
      printerState: this.printerState,
      hot: this.hot,
      active: this.active
    })
  }

  async restartToUpdate () {
    this.installRefusal = this.restartWhy
    if (!this.restartReady || this.restartWhy || (this.restartOffered && !this.mayRestartUpdate)) return
    const target = this.commandTarget
    const component = this.otaKey
    const fromVersion = this.status?.current_version ?? null
    const toVersion = this.status?.target_version ?? null
    const ok = await this.$confirm(
      `${this.printerName} restarts into the new version now, which takes a few minutes. Don't turn it off until it is back.`,
      { title: 'Restart now to update?', buttonTrueText: 'Restart', buttonFalseText: 'Not now' }
    )
    if (!ok) return
    if (target !== this.commandTarget) this.installRefusal = 'Not sent. The selected printer or account changed. Try again.'
    else if (component !== this.otaKey) this.installRefusal = 'Not sent. The update component changed. Check again.'
    else if (toVersion !== (this.status?.target_version ?? null)) this.installRefusal = 'Not sent. The staged update changed. Check again.'
    else if (!this.restartReady || this.restartWhy) this.installRefusal = `Not sent. ${this.restartWhy || 'The update is no longer staged.'}`
    if (this.installRefusal) return
    // The printer's own install route: it activates the staged slot and
    // restarts, and keeps its presence gate (a knob press) when that is on.
    const snapshot = { target, component, from: fromVersion, to: toVersion, restart: true, ...(this.restartOffered ? { path: RESTART_PATH } : {}) }
    const result = await this.begin(snapshot)
    if (!result) return
    if (result.kind === 'refused') {
      this.installRefusal = result.message === RESTART_ELSEWHERE ? result.message : `Not started. ${result.message}`
      return
    }
    if (result.kind === 'knob') {
      this.waitForKnob(result.challengeId, snapshot, result.expiresAt)
      return
    }
    installStarted(fromVersion, toVersion)
    this.$router.push(this.updatingTo).catch(() => undefined)
  }

  get accessTo (): string {
    return `${scopedPath('/settings', activeSlug())}#access`
  }

  get printerName (): string {
    return printerNameParts(this.$store.getters['config/getDisplayName'] as string).name
  }

  get status () {
    return updateWatch.status
  }

  get locked (): boolean {
    return this.$store.getters['protection/isLocked'] as boolean
  }

  get unavailableText (): string {
    if (this.locked) return 'Network protection is on, so updates are only managed from the printer\'s panel or a device paired with it.'
    return 'Asking the printer…'
  }

  /** What was remembered, but an install "under way" only if the printer has confirmed it in this page and it is within its time: a stale entry never blocks or badges anything. */
  get remembered () {
    const r = updateWatch.remembered
    if (r && ACTIVE_PHASES.includes(r.phase) && !bannerVisible(r, updateWatch.now, !!updateWatch.answered)) return null
    return r
  }

  get active (): boolean {
    return !!this.remembered && ACTIVE_PHASES.includes(this.remembered.phase)
  }

  get progress (): number | null {
    const p = this.remembered?.progress ?? this.status?.progress ?? null
    return typeof p === 'number' ? Math.round(Math.max(0, Math.min(100, p))) : null
  }

  get available (): boolean {
    return !!this.status?.update_available && !!this.status.target_version && this.status.target_version !== this.status.current_version
  }

  get channelName (): string {
    return channelLabel(channelOf(this.status)) ?? 'Not reported'
  }

  /** A legacy printer still reports its channel; only the way it holds it differs. */
  get channelHint (): string {
    return channelOf(this.status) && channelSourceOf(this.status) === 'legacy' ? 'legacy' : ''
  }

  get channelText (): string {
    const c = channelOf(this.status)
    return c ? `${this.printerName} follows the ${c} channel.` : `${this.printerName} did not say which channel it follows.`
  }

  get estimateText (): string {
    return installEstimate(this.status, this.printerName)
  }

  get waitingForStart (): string {
    return legacyPending(this.watchedPrinter, this.status?.target_version ?? null)
      ? 'Update requested. The printer has not confirmed the start yet. Use Check now to refresh its status.'
      : ''
  }

  starting = false

  canSend (snapshot: InstallSnapshot): boolean {
    const { target, component, from, to, restart, path } = snapshot
    return target === this.commandTarget && component === this.otaKey &&
      from === (this.status?.current_version ?? null) && to === (this.status?.target_version ?? null) &&
      this.mayDo('update_install') && (restart ? this.restartReady && !this.restartWhy && !!path === this.restartOffered && (!path || this.mayRestartUpdate) : this.canInstall)
  }

  /** Check the destination and conditions again before each command, including the legacy fallback. */
  async begin (snapshot: InstallSnapshot, challengeId?: string): Promise<StartResult | null> {
    if (this.starting) return null
    if (!this.canSend(snapshot)) {
      this.clearKnob()
      this.installRefusal = 'Not sent. The printer or the update changed. Try again.'
      return null
    }
    this.starting = true
    try {
      const result = await startInstall((url, body, config) => this.$httpClient.post(url, body, config), challengeId, snapshot.path)
      if (snapshot.target !== this.commandTarget) return null
      if (result.kind !== 'fallback') return result
      // A challenge proves the route exists. Never retry it as an unrelated socket command.
      if (challengeId || !this.canSend(snapshot)) {
        return { kind: 'refused', status: 409, message: 'The printer could not confirm this update.' }
      }
      SocketActions.machineUpdateClient(snapshot.component)
      awaitLegacyStart(this.watchedPrinter, snapshot.to)
      await poll()
      if (snapshot.target !== this.commandTarget) return null
      if (this.active) {
        this.$router.push(this.updatingTo).catch(() => undefined)
      }
      return null
    } finally {
      this.starting = false
    }
  }

  /** The knob press the printer asked for before it installs: its challenge, and the install it was asked for. */
  knob: { id: string, snapshot: InstallSnapshot } | null = null
  knobBusy = false
  knobTimer: ReturnType<typeof setTimeout> | null = null

  clearKnob () {
    this.knob = null
    if (this.knobTimer) clearTimeout(this.knobTimer)
    this.knobTimer = null
  }

  waitForKnob (id: string | null, snapshot: InstallSnapshot, expiresAt: number | null = null) {
    this.clearKnob()
    this.knob = id ? { id, snapshot } : null
    this.installRefusal = id
      ? `${KNOB_TEXT}, then press "I pressed it" here. Nothing starts until you do.`
      : `${KNOB_TEXT}. The printer did not give a confirmation to send back, so start it again afterwards.`
    if (id) {
      // The printer drops the confirmation when it expires: drop the prompt with it.
      // A printer clock far off ours must not drop the prompt at once or never: outside 0 to 10 minutes, wait 2.
      const left = expiresAt ? expiresAt - Date.now() : 0
      this.knobTimer = setTimeout(() => {
        this.clearKnob()
        this.installRefusal = 'The confirmation at the printer ran out. Press Install again.'
      }, left > 0 && left <= 10 * 60 * 1000 ? left : 120 * 1000)
    }
  }

  /** After the press: send the challenge back. The printer opens a new one for every plain ask, so asking again would never get past the knob. */
  async knobPressed () {
    const knob = this.knob
    if (!knob || this.knobBusy) return
    const { from, to } = knob.snapshot
    this.knobBusy = true
    let result: StartResult | null
    try {
      result = await this.begin(knob.snapshot, knob.id)
    } finally {
      this.knobBusy = false
    }
    if (!result) return
    if (result.kind === 'refused') {
      // Only "not been accepted at the printer yet" (a 409, MuonOS dev_mode_consent.py:317) or a dropped connection keeps the button:
      // the same challenge can still be sent. Anything else (403, a busy or changed 409, 429, 503) ends it: press Install again.
      const notYet = (result.status === 409 && /not been accepted/i.test(result.message)) || result.status === 0
      if (!notYet) this.clearKnob()
      this.installRefusal = notYet ? `Not yet. ${result.message}` : `Not started. ${result.message} Press Install again.`
      return
    }
    if (result.kind === 'knob') {
      this.waitForKnob(result.challengeId, knob.snapshot, result.expiresAt)
      return
    }
    this.clearKnob()
    this.installRefusal = ''
    installStarted(from, to)
    this.$router.push(this.updatingTo).catch(() => undefined)
  }

  get installed (): string {
    return versionLabel(this.status?.current_version).text
  }

  get availableText (): string {
    return versionLabel(this.status?.target_version).text
  }

  get checkedText (): string {
    if (this.looking) return 'checking now'
    // last_checked is when a check began, also one that failed; only firmware that reports nothing else is read by it.
    const ago = agoText(this.status?.check ? this.standing.checkedAt : this.status?.last_checked)
    if (!ago) return 'not checked yet'
    return this.status?.check ? `checked ${ago}` : `last asked ${ago}`
  }

  get chip (): { text: string, tone: string } {
    if (!this.status) return { text: '…', tone: 'muted' }
    const phase = this.remembered?.phase
    if (phase === 'installing') return { text: this.progress !== null ? `Updating · ${this.progress}%` : 'Updating', tone: 'busy' }
    if (phase === 'preparing') return { text: 'Starting the update', tone: 'busy' }
    if (phase === 'rebooting') return { text: 'Restarting', tone: 'busy' }
    if (phase === 'verifying' || commitPending(this.status as never)) return { text: 'Checking the update', tone: 'busy' }
    if (this.installProblem) return { text: this.installProblem.title.replace(/\.$/, ''), tone: 'warn' }
    // Staged on the spare slot and waiting for a person: a quiet badge, never "checking".
    if (this.restartReady) return { text: this.stagedText.replace(/\.$/, ''), tone: 'warn' }
    if (isStaged(this.status as never)) return { text: 'Update ready to install', tone: 'warn' }
    if (this.available) return { text: 'Update ready', tone: 'warn' }
    if (this.looking) return { text: 'Checking for updates…', tone: 'busy' }
    const problem = this.noAnswer ?? this.standing.check
    if (problem) return { text: problem.title.replace(/\.$/, ''), tone: 'warn' }
    if (this.standing.upToDate) return { text: 'Up to date', tone: 'ok' }
    return { text: this.standing.neverChecked ? 'Not checked yet' : 'No update shown', tone: 'muted' }
  }

  get outcomeText (): string {
    const o = currentOutcome()
    return o === 'rolled_back' ? "The last update didn't complete, so the printer went back to the version it had." : ''
  }

  get installBlocked (): string {
    if (this.waitingForStart) return this.waitingForStart
    if (!this.commandControlAvailable) return this.noControlReason
    if (!this.klippyConnected) return 'Klipper is not connected.'
    if (this.printerBusyOnly) return 'Not while the printer is busy.'
    if (this.printerBusy) return 'Not while printing.'
    if (this.active) return 'An update is already under way.'
    if (commitPending(this.status as never)) return 'The printer is still checking the last update.'
    // The staged record cannot prove the spare slot still holds that version (empty slot fingerprint, KAN-1364).
    if (stagedUnverified(this.status as never)) return "An update is staged, but it can't be checked from here yet. Install it from the printer's screen."
    return ''
  }

  get canInstall (): boolean {
    return this.available && !this.installBlocked && this.klippyConnected
  }

  get updatingTo (): string {
    return scopedPath('/updating', activeSlug())
  }

  /** The updater's name for MuonOS: the component of type ota. */
  get otaKey (): string {
    return otaComponent(this.$store.state.version.version_info)
  }

  /** Install now. From the Install dialog its snapshot is the confirmation; called alone, it asks first. */
  async install (asked?: InstallSnapshot) {
    this.installRefusal = this.installBlocked
    if (!this.canInstall) return
    this.installRefusal = ''
    const { target, component, from: fromVersion, to: toVersion } = asked ?? this.snapshot()
    if (!asked) {
      const ok = await this.$confirm(
        `${this.estimateText} Don't turn it off until it is back.`,
        { title: 'Install the update now?', buttonTrueText: 'Install', buttonFalseText: 'Not now' }
      )
      if (!ok) return
    }
    if (target !== this.commandTarget) this.installRefusal = 'Not sent. The selected printer or account changed. Try again.'
    else if (component !== this.otaKey) this.installRefusal = 'Not sent. The update component changed. Check again.'
    else if (fromVersion !== (this.status?.current_version ?? null) || toVersion !== (this.status?.target_version ?? null)) this.installRefusal = 'Not sent. The available version changed. Check again.'
    else if (!this.available || this.installBlocked) this.installRefusal = `Not sent. ${this.installBlocked || 'The update is no longer available.'}`
    if (this.installRefusal) return
    const result = await this.begin({ target, component, from: fromVersion, to: toVersion })
    if (!result) return
    if (result.kind === 'refused') {
      this.installRefusal = `Not started. ${result.message}`
      return
    }
    if (result.kind === 'knob') {
      this.waitForKnob(result.challengeId, { target, component, from: fromVersion, to: toVersion }, result.expiresAt)
      return
    }
    installStarted(fromVersion, toVersion)
    this.$router.push(this.updatingTo).catch(() => undefined)
  }

  async check () {
    if (this.checking) return
    this.checking = true
    this.unanswered = null
    const before = this.status
    const printer = this.watchedPrinter
    try {
      SocketActions.machineUpdateRefresh(this.otaKey)
      if (!(await this.answerAfter(before, printer)) && printer === this.watchedPrinter && !this.gone) {
        this.unanswered = {
          before,
          problem: { title: CHECK_FAILED, reason: "The printer hasn't finished the check yet. Try again in a few minutes.", code: 'no_answer', at: new Date().toISOString() }
        }
      }
    } finally {
      this.checking = false
    }
  }

  /** Reads the printer until it has the answer to a check asked for after `before`: it answers the request itself with its old status. */
  async answerAfter (before: AuxUpdateStatus | null, printer: string): Promise<boolean> {
    // Firmware that doesn't report its checks gives nothing to wait for: one look, after a moment.
    const reports = !!before?.check
    for (let waited = 0; waited < CHECK_WAIT_MS;) {
      const step = reports ? CHECK_LOOK_MS : 3000
      await new Promise(resolve => setTimeout(resolve, step))
      waited += step
      if (this.gone || printer !== this.watchedPrinter) return false
      await poll()
      if (!reports || checkAnswered(before, this.status)) return true
    }
    return false
  }

  get enableNotifications (): boolean {
    return this.$store.state.config.uiSettings.general.enableVersionNotifications
  }

  set enableNotifications (value: boolean) {
    this.$store.dispatch('config/saveByPath', { path: 'uiSettings.general.enableVersionNotifications', value, server: true })
  }

  get busy (): boolean {
    return !!this.$store.state.version.busy
  }

  get otherUpdateBlocked (): string {
    if (!this.commandControlAvailable) return this.noControlReason
    if (!this.klippyConnected) return 'Klipper is not connected.'
    if (this.printerBusyOnly) return 'Not while the printer is busy.'
    if (this.printerBusy) return 'Not while printing.'
    return ''
  }

  /** Everything else the updater lists: the OS packages and any other client. */
  get others (): OtherComponent[] {
    const info = (this.$store.state.version.version_info ?? {}) as Record<string, Record<string, unknown>>
    const hasUpdate = this.$store.getters['version/hasUpdate'] as (key: string) => boolean
    return Object.entries(info)
      .filter(([, c]) => c.configured_type !== 'ota')
      .map(([key, c]) => {
        const update = hasUpdate(key)
        if (key === 'system') {
          const n = Number(c.package_count ?? 0)
          return { key, title: 'The system\'s packages', text: n ? `${n} to update` : 'Up to date', update }
        }
        const version = String(c.version ?? c.full_version_string ?? '')
        const remote = String(c.remote_version ?? '')
        return { key, title: key, text: update ? `${version} → ${remote}` : version || 'Up to date', update }
      })
  }

  async updateOther (key: string) {
    if (this.otherUpdateBlocked) return
    const target = this.commandTarget
    const ok = await this.$confirm('The printer must be idle. It may restart after this component is updated.', {
      title: `Update ${key}?`, buttonTrueText: 'Update', buttonFalseText: 'Not now'
    })
    if (!ok || target !== this.commandTarget || this.otherUpdateBlocked) return
    this.$store.dispatch('version/onUpdateStatus', { busy: true })
    if (key === 'system') SocketActions.machineUpdateSystem()
    else SocketActions.machineUpdateClient(key)
  }
}
</script>

<style lang="scss" scoped>
  .soft__link {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 14px 18px;
    border-radius: 18px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
    font-size: 14px;
    text-decoration: none;

    .soft__link-go {
      margin-left: auto;
      color: var(--m3d-accent, #7fd6cf);
      white-space: nowrap;
    }
  }

  .soft {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .soft__panel {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 20px;
    border-radius: 22px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
  }

  .soft__head,
  .soft__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .soft__row + .soft__row {
    padding-top: 12px;
    border-top: 1px solid var(--m3d-border);
  }

  .soft__titles {
    min-width: 0;

    h2 {
      margin: 0;
      font-size: 17px;
      font-weight: 600;
    }

    h3 {
      margin: 0;
      font-size: 15px;
      font-weight: 600;
    }

    p {
      margin: 2px 0 0;
      color: var(--m3d-text-muted);
      font-size: 13px;
    }
  }

  .soft__chip {
    flex: none;
    padding: 4px 12px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    font-size: 13px;
    font-weight: 600;
  }

  .soft__chip--ok { color: var(--m3d-success, #57c08a); }
  .soft__chip--warn { color: var(--m3d-warning, #e8963c); }
  .soft__chip--busy { color: var(--m3d-accent); }
  .soft__chip--muted { color: var(--m3d-text-subtle); }

  .soft__facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 10px;
    margin: 0;

    div {
      padding: 10px 12px;
      border-radius: 14px;
      background: var(--m3d-surface-2);
    }

    dt {
      color: var(--m3d-text-muted);
      font-size: 12px;
    }

    dd {
      margin: 2px 0 0;
      font-size: 15px;
      font-weight: 600;
    }
  }

  .soft__progress {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .soft__bar {
    flex: 1 1 auto;
    height: 8px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--m3d-surface-2);

    i {
      display: block;
      height: 100%;
      border-radius: inherit;
      background: var(--m3d-accent);
      transition: width 0.6s var(--m3d-ease, ease);
    }
  }

  .soft__link {
    color: var(--m3d-accent) !important;
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;
  }

  .soft__note {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 14px;
  }

  .soft__note--warn {
    color: var(--m3d-warning, #e8963c);
  }

  .soft__problem {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;

    .soft__note {
      flex: 1 1 260px;
    }
  }

  .soft__code {
    flex: 1 0 100%;
    color: var(--m3d-text-subtle);
    font-size: 12px;
  }

  .soft__notes {
    padding: 10px 12px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    font-size: 14px;

    summary {
      cursor: pointer;
      font-weight: 600;
    }

    p {
      margin: 8px 0 0;
      white-space: pre-wrap;
    }
  }

  .soft__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .soft__why {
    color: var(--m3d-text-subtle);
    font-size: 13px;
  }
  .soft__section {
    margin: 6px 4px -6px;
    color: var(--m3d-text-muted);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .soft__hero .soft__head {
    align-items: flex-start;
    justify-content: flex-start;
  }

  .soft__hero .soft__titles {
    flex: 1 1 auto;

    h2 {
      font-size: 20px;
    }
  }

  .soft__hero-ico {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    color: var(--m3d-accent);
  }

  .soft__hero-ico--ok { color: var(--m3d-success, #57c08a); }

  .soft__eyebrow {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .soft__check {
    flex: none;
  }

  .soft__go {
    flex: 1 1 auto;
    min-height: 44px;
  }

  .soft__value {
    color: var(--m3d-text-muted);
    font-size: 14px;
    font-weight: 600;
  }

  .soft__queued {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    font-size: 14px;

    span {
      flex: 1 1 auto;
    }
  }

  .soft__hist {
    justify-content: flex-start;
  }

  .soft__hist-ico {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 10px;
    background: var(--m3d-surface-2);
    color: var(--m3d-success, #57c08a);
  }

  .soft__hist-ico--rolled_back,
  .soft__hist-ico--failed { color: var(--m3d-warning, #e8963c); }

  .soft__dialog {
    padding: 22px;
    border-radius: 22px;
    background: var(--m3d-surface);
    color: var(--m3d-text);

    h3 {
      margin: 0 0 6px;
      font-size: 19px;
    }

    p {
      margin: 0 0 14px;
      color: var(--m3d-text-muted);
      font-size: 14px;
    }
  }

  .soft__when {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 14px;
    background: var(--m3d-surface-2);
  }

  .soft__when-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 56px;
    padding: 10px 14px;
    color: var(--m3d-text);
    text-align: left;

    & + & {
      border-top: 1px solid var(--m3d-border);
    }

    small {
      display: block;
      color: var(--m3d-text-muted);
      font-size: 12px;
    }

    &:disabled {
      opacity: 0.55;
    }
  }

  .soft__tick {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border: 1px solid var(--m3d-border);
    border-radius: 6px;
    color: var(--m3d-accent);
  }

  .soft__dialog-buttons {
    display: flex;
    gap: 10px;
    margin-top: 16px;

    .cbtn {
      min-height: 44px;
    }

    .cbtn--primary {
      flex: 1 1 auto;
    }
  }
</style>
