<template>
  <section
    v-if="isMuonPrinter === true"
    id="security"
    class="sec"
    data-tid="security-settings"
  >
    <header class="sec__head">
      <h2>Who can do what</h2>
      <p>{{ printerName }} decides each of these for every phone and computer, and keeps to it.</p>
      <p
        v-if="claimed !== null"
        class="sec__claimed"
        data-tid="security-claimed"
      >
        {{ claimedLine }}
      </p>
    </header>

    <div
      v-if="presetNow !== null"
      class="sec__presets"
      data-tid="security-presets"
    >
      <div class="sec__titles">
        <h3>How open this printer is</h3>
        <p data-tid="security-preset-current">
          {{ presetWords }}
        </p>
        <p
          v-if="presetBlurb"
          data-tid="security-preset-blurb"
        >
          {{ presetBlurb }}
        </p>
      </div>
      <can-manage-access v-if="mayEdit">
        <span
          class="sec__seg"
          role="group"
          aria-label="Open, Protected or Locked-down"
        >
          <button
            v-for="p in presets"
            :key="p.id"
            type="button"
            :class="{ 'sec__seg--on': presetNow === p.id }"
            :aria-pressed="presetNow === p.id ? 'true' : 'false'"
            :disabled="locked"
            :data-tid="`security-preset-${p.id}`"
            @click="stagePreset(p.id)"
          >{{ p.label }}</button>
        </span>
      </can-manage-access>
    </div>

    <div
      v-if="printerPage"
      class="sec__row"
      data-tid="security-auto-switch"
    >
      <div class="sec__titles">
        <h3>Switch to the secure address automatically</h3>
        <p>On this browser. When this printer has a secure address that works here, Control opens it by itself.</p>
      </div>
      <toggle-switch
        :value="autoSwitch"
        label="Switch to the secure address automatically"
        @input="onAutoSwitch"
      />
    </div>

    <p
      v-if="knobs === null"
      class="sec__note"
      data-tid="security-unknown"
    >
      {{ loaded ? "This printer doesn't report its security settings yet." : 'Asking the printer…' }}
    </p>

    <div
      v-for="k in rows"
      :key="k.id"
      class="sec__row"
      data-tid="security-row"
      :data-knob="k.id"
    >
      <div class="sec__titles">
        <h3 data-tid="security-label">
          {{ k.label }}
        </h3>
        <p v-if="k.description">
          {{ k.description }}
        </p>
        <p
          v-if="k.defaultValue"
          class="sec__default"
          :class="{ 'sec__default--changed': k.value !== k.defaultValue }"
          data-tid="security-default"
        >
          {{ defaultLine(k) }}
        </p>
      </div>
      <can-manage-access v-if="!k.readOnly && mayEdit">
        <select
          class="sec__select"
          :value="k.value"
          :aria-label="k.label"
          :disabled="locked"
          data-tid="security-value"
          @change="onSelect(k, $event)"
        >
          <option
            v-for="v in k.values"
            :key="v"
            :value="v"
          >
            {{ valueLabel(v) }}
          </option>
        </select>
      </can-manage-access>
      <locked-row
        v-if="k.readOnly || !mayEdit"
        lock="muon"
        :label="valueLabel(k.value)"
        :reason-text="reasonFor(k)"
      />
    </div>

    <div
      v-if="shownSwitches.length"
      class="sec__block"
      data-tid="security-switches"
    >
      <h3>Switches</h3>
      <div
        v-for="sw in shownSwitches"
        :key="sw.id"
        class="sec__row"
        data-tid="security-switch-row"
        :data-switch="sw.id"
      >
        <div class="sec__titles">
          <h3>{{ sw.label }}</h3>
          <p v-if="sw.description">
            {{ sw.description }}
          </p>
          <p
            v-if="sw.defaultValue !== null"
            class="sec__default"
            data-tid="security-switch-default"
          >
            {{ sw.defaultValue ? 'On by default.' : 'Off by default.' }}
          </p>
        </div>
        <can-manage-access v-if="!sw.readOnly && mayEdit">
          <toggle-switch
            :value="sw.value"
            :label="sw.label"
            :disabled="locked"
            @input="onSwitch(sw, $event)"
          />
        </can-manage-access>
        <locked-row
          v-if="sw.readOnly || !mayEdit"
          lock="muon"
          :label="sw.value ? 'On' : 'Off'"
          :reason-text="switchReason(sw)"
        />
      </div>
    </div>

    <div
      v-if="fixedRows.length"
      class="sec__block"
      data-tid="security-printer-only"
    >
      <h3>Confirmed at the printer</h3>
      <p>These need the person at the printer to confirm on its screen, whoever asks and whatever route they use.</p>
      <div
        v-for="k in fixedRows"
        :key="k.id"
        class="sec__row"
        data-tid="security-printer-only-row"
        :data-knob="k.id"
      >
        <div class="sec__titles">
          <h3>{{ k.label }}</h3>
          <p v-if="k.description">
            {{ k.description }}
          </p>
        </div>
        <locked-row
          lock="muon"
          label="Confirmed at the printer"
          reason-text="Confirmed on the printer's screen."
        />
      </div>
    </div>

    <div
      v-if="mayEdit && (pending.length || waiting)"
      class="sec__save"
      data-tid="security-save-bar"
    >
      <p
        v-if="!waiting"
        data-tid="security-save-count"
      >
        {{ pending.length }} {{ pending.length === 1 ? 'change' : 'changes' }} not saved. {{ printerName }} may ask you to confirm on its screen.
      </p>
      <p
        v-else
        class="sec__note--warn"
        data-tid="security-confirming"
      >
        Confirm on {{ printerName }}'s screen. The settings change when you do.
        <span
          v-if="slowNote"
          data-tid="security-slow-note"
        >{{ slowNote }}</span>
      </p>
      <span class="sec__actions">
        <button
          v-if="!waiting"
          type="button"
          class="sec__btn"
          :disabled="saving !== ''"
          data-tid="security-discard"
          @click="discard"
        >Discard</button>
        <button
          v-if="!waiting"
          type="button"
          class="sec__btn sec__btn--primary"
          :disabled="saving !== '' || held"
          data-tid="security-save"
          @click="save"
        >{{ saving === 'save' ? 'Saving…' : 'Save' }}</button>
        <button
          v-else
          type="button"
          class="sec__btn"
          data-tid="security-stop-waiting"
          @click="stopWaiting"
        >Stop waiting</button>
      </span>
    </div>
    <p
      v-if="saveNote"
      class="sec__note sec__note--warn"
      data-tid="security-save-note"
    >
      {{ saveNote }}
    </p>

    <p
      v-if="knobs !== null"
      class="sec__note"
      data-tid="security-reset"
    >
      Reset to the defaults at the printer's screen.
    </p>
  </section>
</template>

<script lang="ts">
import { Component, Mixins, Watch } from 'vue-property-decorator'
import MuonGatesMixin from '@/mixins/muon-gates'
import CanManageAccess from '@/components/settings/gates/CanManageAccess.vue'
import LockedRow from '@/components/settings/gates/LockedRow.vue'
import ToggleSwitch from '@/components/control/ToggleSwitch.vue'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { printerNameParts } from '@/util/printer-name'
import { couldHaveSecureAddress, setSwitchesAutomatically, switchesAutomatically } from '@/services/secure-origin'
import {
  parsePermissions, permissionsPath, valueLabel,
  type PermissionKnob, type PermissionSwitch
} from '@/services/permissions/api'
import { PRESETS, currentPreset, planFor, presetLabel, type PresetId } from '@/services/permissions/presets'
import { keep } from '@/services/gates/state'
import { emptyStaged, pendingChanges, stageKnob, stageSwitch, withStaged, type Change, type Staged } from '@/services/permissions/staging'
import { applyChanges, pollChallenge, saveNoteFor, type ApplyOutcome, type ApplyResult, type PendingAsk } from '@/services/permissions/apply'
import { accessViewer, type AccessViewer } from '@/services/people-access/model'
import { currentPrinterAccess, type AccessState } from '@/services/muon-access/api'
import { cloudState } from '@/services/muon-cloud/state'
import { activeSlug } from '@/services/printer-pages'

/**
 * Settings > Security (KAN-1926, KAN-2189): one row for each setting the
 * printer reports, never a list kept here, so a new one shows as the printer
 * names it. A row the printer reports as read-only for this session, or as
 * fixed, has no control; only a client the printer lets manage access
 * (canManageAccess) gets one on the others. The printer enforces every value;
 * this page only shows it and asks. Over a managed session the same routes
 * are under /muon-link/.
 */
const PANEL_POLL_MS = 2000
const HELD_NOTE = "Save is off, and so are these settings, until the printer's prompt is answered or runs out (about two minutes)."

@Component({ components: { CanManageAccess, LockedRow, ToggleSwitch } })
export default class SecuritySettings extends Mixins(MuonGatesMixin) {
  knobs: PermissionKnob[] | null = null
  switches: PermissionSwitch[] = []
  claimed: boolean | null = null
  loaded = false
  saving = ''
  staged: Staged = emptyStaged()
  waiting = false
  waitToken = 0
  /** A challenge we stopped waiting for may still be live at the printer until then (ms epoch). A second Save would open another and count against its cap. */
  heldUntil = 0
  holdTimer: ReturnType<typeof setTimeout> | null = null
  slowNote = ''
  loadSeq = 0
  /** The printer's prompt for the request in flight, so Stop waiting can keep checking on it. */
  lastAsk: PendingAsk | null = null
  /** Set by Stop waiting: which Save it stopped, and the token its quiet check runs under. */
  stopped: { saveToken: number, checkToken: number, ask: PendingAsk | null } | null = null
  saveNote = ''
  access: AccessState | null = null
  readonly valueLabel = valueLabel
  readonly presets = PRESETS
  /** This browser's choice, not the printer's: it means nothing on a page the console serves. */
  printerPage = couldHaveSecureAddress()
  autoSwitch = switchesAutomatically()

  onAutoSwitch (on: boolean) {
    setSwitchesAutomatically(on)
    this.autoSwitch = switchesAutomatically()
  }

  /**
   * What the printer reports as its defaults, in a sentence: said only when
   * the settings that report one agree (train 12 printers report
   * owner_and_shared, train 13 anyone); mixed or missing says nothing.
   */
  get defaultsLine (): string {
    // A setting that reports no default (one Control doesn't know) says nothing either way.
    const defaults = this.rows.map(k => k.defaultValue).filter(d => !!d)
    if (!defaults.length || new Set(defaults).size !== 1) return ''
    return defaults[0] === 'anyone' ? 'Anyone may do each of these by default.' : `${valueLabel(defaults[0])} by default.`
  }

  /** Which preset the printer's settings are, worked out from them each time. */
  get presetNow () {
    return currentPreset(this.shownKnobs.length ? this.shownKnobs : this.knobs)
  }

  get presetWords (): string {
    return this.presetNow ? presetLabel(this.presetNow) : ''
  }

  get presetBlurb (): string {
    if (this.presetNow === 'custom') return 'The settings below are not one of the three presets.'
    return PRESETS.find(p => p.id === this.presetNow)?.blurb ?? ''
  }

  /**
   * A preset stages every setting it names that differs; nothing is sent
   * until Save. What shows is the staged choice over what the printer reports.
   */
  stagePreset (id: PresetId) {
    if (this.locked || !this.knobs) return
    this.saveNote = ''
    for (const change of planFor(id, this.knobs)) this.staged = stageKnob(this.staged, this.knobs, change.id, change.value)
  }

  /** Only the printer's owner changes these (hide, don't grey: others see the lock line). A printer with no owner counts its admin. */
  get viewer (): AccessViewer | null {
    if (!this.access) return null
    const printer = { owner: this.access.owner, level: this.access.you.level, role: this.access.you.role }
    const record = this.managed ? cloudState.printers.find(p => p.id === cloudState.activePrinterId) ?? null : null
    const cloud = record ? { shared: !!(record as { shared?: boolean }).shared, role: (record as { role?: string }).role } : null
    return accessViewer(printer, cloud as never, cloudState.account?.email ?? null)
  }

  /** The printer lets this browser manage access AND it is the owner: a clear yes from both, else nothing to edit. */
  get mayEdit (): boolean {
    return this.canManageAccess === true && this.viewer === 'owner'
  }

  /** Controls are off while a save or a panel confirmation is in flight. */
  get held (): boolean {
    return this.heldUntil > 0
  }

  /** Save stays off until the printer's own prompt is answered or has run out (KAN-9435). */
  hold (until: number | undefined) {
    this.clearHold()
    if (!until || until <= Date.now()) return
    this.heldUntil = until
    this.holdTimer = setTimeout(() => {
      this.heldUntil = 0
      this.holdTimer = null
      if (this.saveNote.endsWith(HELD_NOTE)) this.saveNote = this.saveNote.slice(0, -HELD_NOTE.length).trim()
      this.load()
    }, until - Date.now() + 250)
  }

  clearHold () {
    if (this.holdTimer) clearTimeout(this.holdTimer)
    this.holdTimer = null
    this.heldUntil = 0
  }

  get locked (): boolean {
    // While a prompt may still be live at the printer nothing can be re-staged: an edit made now would be lost when its result lands.
    return this.saving !== '' || this.waiting || this.held
  }

  get shownKnobs (): PermissionKnob[] {
    return withStaged(this.knobs ?? [], this.staged)
  }

  get shownSwitches (): PermissionSwitch[] {
    return this.switches.map(s => (s.id in this.staged.switches ? { ...s, value: this.staged.switches[s.id] } : s))
  }

  get pending (): Change[] {
    return pendingChanges(this.knobs ?? [], this.switches, this.staged)
  }

  discard () {
    this.staged = emptyStaged()
    if (!this.held) this.saveNote = ''
  }

  /**
   * Save sends every staged change as one request (or one per change to a
   * printer without the batch). The printer asks for a confirmation on its
   * own screen and applies nothing until someone gives it; this page
   * re-sends with the printer's challenge every 2 s until that is answered
   * (see services/permissions/apply). A refusal is said and kept staged so
   * nothing is lost; a printer that applies at once is simply saved.
   */
  async save () {
    if (this.saving || this.waiting || this.held) return
    const changes = this.pending
    if (!changes.length) return
    const token = ++this.waitToken
    this.saving = 'save'
    this.saveNote = ''
    this.slowNote = ''
    this.lastAsk = null
    this.stopped = null
    let result: ApplyResult
    try {
      result = await applyChanges({
        post: async (path, body) => {
          const r = await this.$httpClient.post(path, body, { validateStatus: () => true })
          return { status: r.status, data: r.data }
        },
        managed: this.managed,
        changes,
        labelOf: c => (c.kind === 'knob' ? this.knobs?.find(k => k.id === c.id)?.label : this.switches.find(s => s.id === c.id)?.label) ?? c.id,
        onAsk: () => { if (token === this.waitToken) this.waiting = true },
        onChallenge: ask => { if (token === this.waitToken) this.lastAsk = ask },
        cancelled: () => token !== this.waitToken,
        onSlow: m => { if (token === this.waitToken) this.slowNote = m },
        pollMs: PANEL_POLL_MS
      })
    } catch {
      result = { saved: [], refused: ["The printer didn't answer. Try again."], expired: false, stopped: false }
    }
    if (token !== this.waitToken) {
      // A printer switch or leaving the page took over: drop it. Stop waiting did not drop what the printer had already
      // answered: a request in flight when the person stopped may have applied the change (KAN-9435).
      const stop = this.takeStopped()
      if (!stop || stop.saveToken !== token || stop.checkToken !== this.waitToken) return
      if (result.stopped) {
        if (stop.ask) {
          this.keepChecking(stop.ask, stop.checkToken, result.saved, changes)
        } else {
          // Stopped between two requests, or before the printer asked: no prompt of ours to check. Hold until it
          // would have run out, then read the printer.
          await this.settle({ ...result, expired: true, holdUntil: result.holdUntil ?? Date.now() + 120000 }, changes, stop.checkToken)
        }
        return
      }
      await this.settle(result, changes, stop.checkToken)
      return
    }
    await this.settle(result, changes, token)
  }

  /** What Stop waiting recorded, once (read through a method so the compiler does not assume it is still null after an await). */
  takeStopped () {
    const stop = this.stopped
    this.stopped = null
    return stop
  }

  /** Whether the printer now shows this change's value (read after a load). */
  isApplied (c: Change): boolean {
    return c.kind === 'knob'
      ? this.knobs?.find(k => k.id === c.id)?.value === c.value
      : this.switches.find(s => s.id === c.id)?.value === c.value
  }

  /**
   * What a Save did, in the printer's words. A request that ran out may have been applied a moment before: the printer says,
   * so the settings are re-read first; if that read fails nothing is claimed either way.
   */
  async settle (result: ApplyResult, changes: Change[], token: number, quiet = false, checkFailed = false) {
    this.saving = ''
    this.waiting = false
    this.slowNote = ''
    this.hold(result.holdUntil)
    const read = await this.load()
    if (token !== this.waitToken) return
    if (result.expired && read) {
      const done = changes.filter(c => !result.saved.includes(c) && this.isApplied(c))
      result = { ...result, saved: [...result.saved, ...done] }
      if (changes.every(c => result.saved.includes(c))) result.expired = false
    }
    if (!result.expired && !result.refused.length) this.clearHold() // everything is accounted for: nothing is waiting at the printer
    // What was saved is no longer staged (and edits made meanwhile stay). A refusal, or a change nobody confirmed, stays staged.
    const next = emptyStaged()
    const saved = (kind: Change['kind'], id: string) => result.saved.some(c => c.kind === kind && c.id === id)
    for (const [id, v] of Object.entries(this.staged.knobs)) if (!saved('knob', id)) next.knobs[id] = v
    for (const [id, v] of Object.entries(this.staged.switches)) if (!saved('switch', id)) next.switches[id] = v
    this.staged = next
    let note = saveNoteFor(result)
    if (result.expired && !read) {
      note = `${result.saved.length ? `${result.saved.length} saved. ` : ''}Couldn't check the printer, so it isn't known whether the rest was applied. Look at its screen, then reload this page.`
    } else if (result.expired && checkFailed) {
      note = `${result.saved.length ? `${result.saved.length} saved. ` : ''}Stopped checking: the printer didn't answer. Your edits are still here; check the printer's screen, then Save again.`
    } else if (quiet && note === 'Saved.') {
      note = 'Confirmed on the printer. The change was applied.'
    }
    this.saveNote = note + (this.held ? ` ${HELD_NOTE}` : '')
  }

  /** The person stops waiting: nothing is thrown away. Their edits stay staged; the printer may still be confirmed on its screen. */
  stopWaiting () {
    const ask = this.lastAsk
    const saveToken = this.waitToken
    const token = ++this.waitToken
    this.stopped = { saveToken, checkToken: token, ask }
    this.saving = ''
    this.waiting = false
    this.slowNote = ''
    this.lastAsk = null
    this.hold(ask?.lives ?? Date.now() + 120000)
    this.saveNote = ask
      ? `Stopped waiting. Your edits are still here. This page keeps checking quietly: if someone confirms on the printer in time, the change is applied and you will see it here. ${HELD_NOTE}`
      : `Stopped waiting. Your edits are still here. ${HELD_NOTE}`
    this.load()
    // The quiet check starts once the request in flight has answered (save() above), so one challenge is never polled twice.
  }

  /**
   * A knob press only accepts the prompt: the change applies when this page
   * sends the same body with its challenge_id. So after Stop waiting we keep
   * doing that, quietly, until the prompt runs out (KAN-9435). A printer
   * switch or leaving the page ends it (waitToken moves on).
   */
  async keepChecking (ask: PendingAsk, token: number, saved: Change[], changes: Change[]) {
    let outcome: ApplyOutcome
    let checkFailed = false
    try {
      outcome = await pollChallenge(ask.path, ask.body, ask.challengeId, {
        post: async (path, body) => {
          const r = await this.$httpClient.post(path, body, { validateStatus: () => true })
          return { status: r.status, data: r.data }
        },
        pollMs: PANEL_POLL_MS,
        sleep: ms => new Promise<void>(resolve => setTimeout(resolve, ms)),
        now: Date.now,
        cancelled: () => token !== this.waitToken
      }, ask.lives, ask.lives)
    } catch {
      outcome = { kind: 'expired', holdUntil: ask.lives } // keep the hold until its end, then read the printer
      checkFailed = true
    }
    if (token !== this.waitToken || outcome.kind === 'stopped') return
    // What this request settled, plus what an earlier one of the same Save had already applied (a printer without the batch route).
    const result: ApplyResult = { saved: [...saved], refused: [], expired: false, stopped: false }
    if (outcome.kind === 'saved') result.saved.push(...ask.covers)
    else if (outcome.kind === 'refused') {
      // A mismatch: its prompt is still up, so the hold stays until then.
      result.refused.push(outcome.message)
      result.holdUntil = outcome.holdUntil
    } else {
      result.expired = true
      result.holdUntil = outcome.holdUntil
    }
    await this.settle(result, changes, token, true, checkFailed)
  }

  /** Which printer these answers belong to; a switch drops everything read, staged or being saved. */
  get printerKey (): string {
    return `${this.$store.state.config.apiUrl ?? ''}|${cloudState.activePrinterId ?? ''}`
  }

  @Watch('printerKey')
  onPrinterChange () {
    this.waitToken++ // a Save in flight stops: its next request would go to the other printer
    this.saving = ''
    this.waiting = false
    this.slowNote = ''
    this.clearHold()
    this.staged = emptyStaged()
    this.saveNote = ''
    this.access = null
    this.knobs = null
    this.switches = []
    this.claimed = null
    if (this.isMuonPrinter === true) this.load()
  }

  beforeDestroy () {
    this.waitToken++
    this.waiting = false
    this.clearHold()
  }

  get claimedLine (): string {
    const head = this.claimed ? 'A claimed printer' : 'An open printer'
    return `${this.defaultsLine ? `${head}: ${this.defaultsLine}` : `${head}.`} The owner can restrict each one.`
  }

  mounted () {
    if (this.isMuonPrinter === true) this.load()
  }

  @Watch('isMuonPrinter')
  onMuon (muon: boolean | null) {
    if (muon === true && !this.loaded) this.load()
  }

  get managed (): boolean {
    return isManagedApiUrl(this.$store.state.config.apiUrl as string | null)
  }

  get printerName (): string {
    return printerNameParts(this.$store.getters['config/getDisplayName'] as string).name
  }

  /** The settings a session may change or look at, in the printer's order; the fixed ones are under "Confirmed at the printer". */
  get rows (): PermissionKnob[] {
    return this.shownKnobs.filter(k => !k.fixed)
  }

  get fixedRows (): PermissionKnob[] {
    return (this.knobs || []).filter(k => k.fixed)
  }

  defaultLine (k: PermissionKnob): string {
    const base = k.defaultValue === 'anyone' ? 'Open by default.' : `Default: ${valueLabel(k.defaultValue)}.`
    return k.value === k.defaultValue ? base : `${base} Now set to ${valueLabel(k.value)}.`
  }

  /** Reads the printer's settings. False when they could not be read, or when the printer was switched meanwhile (a late answer from A must not land in B's view). */
  async load (): Promise<boolean> {
    const printer = this.printerKey
    const seq = ++this.loadSeq
    // Only the latest read lands; an older answer that arrives late is dropped (and says what the page now holds).
    const mine = () => printer === this.printerKey && seq === this.loadSeq
    if (this.access === null) currentPrinterAccess().get().then(a => { if (mine()) this.access = a }).catch(() => { /* no access settings: nobody is shown as owner */ })
    try {
      const r = await this.$httpClient.get(permissionsPath(this.managed), { validateStatus: () => true })
      if (!mine()) return this.knobs !== null && printer === this.printerKey
      const list = r.status >= 200 && r.status < 300 ? parsePermissions(r.data) : null
      this.knobs = list ? list.knobs : null
      this.switches = list ? list.switches : []
      this.claimed = list ? list.claimed : null
      // The rest of Control hides what a non-owner may not do from these same values.
      const key = activeSlug()
      if (key !== null && list) keep('perms', key, Object.fromEntries(list.knobs.map(k => [k.id, k.value])))
      return !!list
    } catch {
      if (!mine()) return false
      this.knobs = null
      return false
    } finally {
      if (mine()) this.loaded = true
    }
  }

  reasonFor (k: PermissionKnob): string {
    if (k.generic) return 'Shown as the printer reports it. Change it at the printer.'
    if (k.readOnly) return "You can't change this one."
    if (this.canManageAccess === false || (this.viewer !== null && this.viewer !== 'owner')) return "Only the printer's owner can change this."
    return 'Checking whether you can change this…'
  }

  switchReason (sw: PermissionSwitch): string {
    if (sw.readOnly || this.canManageAccess === false || (this.viewer !== null && this.viewer !== 'owner')) return "Only the printer's owner can change this."
    return 'Checking whether you can change this…'
  }

  onSelect (k: PermissionKnob, e: Event) {
    if (this.locked || !this.mayEdit || !this.knobs) return
    this.saveNote = ''
    this.staged = stageKnob(this.staged, this.knobs, k.id, (e.target as HTMLSelectElement).value)
  }

  onSwitch (sw: PermissionSwitch, value: boolean) {
    if (this.locked || !this.mayEdit) return
    this.saveNote = ''
    this.staged = stageSwitch(this.staged, this.switches, sw.id, value)
  }
}
</script>

<style lang="scss" scoped>
  .sec {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 20px;
    border-radius: 22px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
  }

  .sec__head {
    h2 {
      margin: 0;
      font-size: 17px;
      font-weight: 600;
    }

    p {
      margin: 2px 0 0;
      color: var(--m3d-text-muted);
      font-size: 13px;
    }
  }

  .sec__presets {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
  }

  .sec__seg {
    display: inline-flex;
    border: 1px solid var(--m3d-border-strong);
    border-radius: 12px;
    overflow: hidden;

    button {
      min-height: 40px;
      padding: 0 14px;
      border: 0;
      background: transparent;
      color: var(--m3d-text);
      font-size: 14px;
      cursor: pointer;

      & + button {
        border-left: 1px solid var(--m3d-border-strong);
      }

      &:disabled {
        opacity: 0.6;
        cursor: default;
      }
    }
  }

  .sec__seg--on {
    background: var(--m3d-accent, #3b82f6) !important;
    color: var(--m3d-on-accent, #fff) !important;
  }

  .sec__row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding-top: 12px;
    border-top: 1px solid var(--m3d-border);
  }

  .sec__titles {
    flex: 1 1 220px;
    min-width: 0;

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

  .sec__select {
    min-height: 40px;
    max-width: 100%;
    padding: 0 12px;
    border: 1px solid var(--m3d-border-strong);
    border-radius: 12px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text);
    font-size: 14px;
  }

  .sec__default {
    color: var(--m3d-text-muted);
    font-size: 12px;
  }

  .sec__default--changed {
    color: var(--m3d-warning, #e8963c);
  }

  .sec__block {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-top: 14px;
    border-top: 1px solid var(--m3d-border);

    > h3 {
      margin: 0;
      font-size: 15px;
      font-weight: 600;
    }

    > p {
      margin: 0 0 6px;
      color: var(--m3d-text-muted);
      font-size: 13px;
    }
  }

  .sec__note {
    flex: 1 1 100%;
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 14px;
  }

  .sec__save {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);

    p {
      margin: 0;
      flex: 1 1 220px;
      font-size: 14px;
    }
  }

  .sec__actions {
    display: inline-flex;
    gap: 8px;
  }

  .sec__btn {
    min-height: 40px;
    padding: 0 16px;
    border: 1px solid var(--m3d-border-strong);
    border-radius: 12px;
    background: transparent;
    color: var(--m3d-text);
    font-size: 14px;
    cursor: pointer;

    &:disabled {
      opacity: 0.6;
      cursor: default;
    }
  }

  .sec__btn--primary {
    border-color: transparent;
    background: var(--m3d-accent, #3b82f6);
    color: var(--m3d-on-accent, #fff);
  }

  .sec__note--warn {
    color: var(--m3d-warning, #e8963c);
  }
</style>
