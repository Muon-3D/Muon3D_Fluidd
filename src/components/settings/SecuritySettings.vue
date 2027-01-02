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
      <p
        v-if="refusedLine"
        data-tid="security-read-only"
      >
        {{ refusedLine }}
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
        <p>On this browser. When this printer has a secure address that works here, {{ product }} opens it by itself.</p>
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
        <span>{{ waiting.instruction || `Confirm on ${printerName}'s screen.` }}</span>
        <span v-if="waiting.total > 1"> Confirmation {{ waiting.index }} of {{ waiting.total }}.</span>
        <span> {{ secondsLeft }} seconds left.</span>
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
          :disabled="saving !== ''"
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
      role="status"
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
import { settingsPrinter } from '@/services/settings/printer'
import { Component, Mixins, Watch } from 'vue-property-decorator'
import MuonGatesMixin from '@/mixins/muon-gates'
import CanManageAccess from '@/components/settings/gates/CanManageAccess.vue'
import LockedRow from '@/components/settings/gates/LockedRow.vue'
import ToggleSwitch from '@/components/control/ToggleSwitch.vue'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { printerNameParts } from '@/util/printer-name'
import { couldHaveSecureAddress, setSwitchesAutomatically, switchesAutomatically } from '@/services/secure-origin'
import {
  changeRefusalLine, parsePermissions, permissionsPath, valueLabel,
  type PermissionKnob, type PermissionSwitch
} from '@/services/permissions/api'
import { PRESETS, currentPreset, planFor, presetLabel, type PresetId } from '@/services/permissions/presets'
import { keep } from '@/services/gates/state'
import { allApplied, emptyStaged, pendingChanges, stageKnob, stageSwitch, withStaged, type Change, type Staged } from '@/services/permissions/staging'
import { applyChanges, saveNoteFor, type ApplyResult, type ConfirmationInfo } from '@/services/permissions/apply'
import { accessViewer, type AccessViewer } from '@/services/people-access/model'
import { currentPrinterAccess, type AccessState } from '@/services/muon-access/api'
import { cloudState } from '@/services/muon-cloud/state'
import { PRODUCT_FULL } from '@/services/suite/product-name'

/**
 * Settings > Security (KAN-1926, KAN-2189): one row for each setting the
 * printer reports, never a list kept here, so a new one shows as the printer
 * names it. A row the printer reports as read-only for this session, or as
 * fixed, has no control; only a client the printer lets manage access
 * (canManageAccess) gets one on the others. The printer enforces every value;
 * this page only shows it and asks. Over a managed session the same routes
 * are under /muon-link/.
 */
@Component({ components: { CanManageAccess, LockedRow, ToggleSwitch } })
export default class SecuritySettings extends Mixins(MuonGatesMixin) {
  readonly product = PRODUCT_FULL

  knobs: PermissionKnob[] | null = null
  switches: PermissionSwitch[] = []
  claimed: boolean | null = null
  /** KAN-12835: the printer's own reason this caller may change nothing, or empty. */
  refusedLine = ''
  loaded = false
  saving = ''
  staged: Staged = emptyStaged()
  waiting: ConfirmationInfo | null = null
  secondsLeft = 0
  private waitTimer: ReturnType<typeof setInterval> | null = null
  waitToken = 0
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
    return !this.refusedLine && this.canManageAccess === true && this.viewer === 'owner'
  }

  /** Controls are off while a save or a panel confirmation is in flight. */
  get locked (): boolean {
    return this.saving !== '' || this.waiting !== null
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
    this.saveNote = ''
  }

  /**
   * Save sends every staged change as one request (or one per change to a
   * printer without the batch). The printer asks for a confirmation on its
   * own screen and applies the changes when this page redeems the confirmed
   * challenge. It re-sends with the challenge every 2 s until that is answered
   * (see services/permissions/apply). A refusal is said and kept staged so
   * nothing is lost; a printer that applies at once is simply saved.
   */
  async save () {
    if (!this.mayEdit || this.locked) return
    const changes = this.pending
    if (!changes.length) return
    const key = this.printerKey
    const token = ++this.waitToken
    const cancelled = () => token !== this.waitToken || key !== this.printerKey || !this.mayEdit
    this.saving = 'save'
    this.saveNote = ''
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
        onAsk: info => { if (!cancelled()) this.showConfirmation(info) },
        cancelled
      })
    } catch {
      result = { saved: [], refused: ["The printer didn't answer. Try again."], expired: false, stopped: false }
    }
    if (token !== this.waitToken || key !== this.printerKey) return // Stop waiting, Discard or leaving the page took over
    this.clearConfirmation()
    await this.load()
    if (token !== this.waitToken || key !== this.printerKey) return
    this.saving = ''
    if (result.stopped || !this.mayEdit) return
    if (result.expired && this.knobs && allApplied(this.knobs, this.switches, changes)) {
      result = { saved: changes, refused: [], expired: false, stopped: false }
    }
    // What was saved is no longer staged. A refusal, or a change nobody confirmed, stays staged so nothing is lost.
    const next = emptyStaged()
    for (const c of changes.filter(c => !result.saved.includes(c))) {
      if (c.kind === 'knob') next.knobs[c.id] = c.value
      else next.switches[c.id] = c.value
    }
    this.staged = next
    this.saveNote = saveNoteFor(result)
  }

  private showConfirmation (info: ConfirmationInfo) {
    this.clearConfirmation()
    this.waiting = info
    const update = () => { this.secondsLeft = Math.max(0, Math.ceil((info.deadline - Date.now()) / 1000)) }
    update()
    this.waitTimer = setInterval(update, 1000)
  }

  private clearConfirmation () {
    if (this.waitTimer !== null) clearInterval(this.waitTimer)
    this.waitTimer = null
    this.waiting = null
  }

  /** Stop redeeming the challenge and leave the edits staged for another Save. */
  stopWaiting () {
    this.waitToken++
    this.saving = ''
    this.clearConfirmation()
    this.saveNote = 'Stopped waiting. Nothing changed on the printer. Your edits are still here: Save again to ask again.'
    this.load()
  }

  /** Which printer these answers belong to; a switch drops everything read, staged or being saved. */
  get printerKey (): string {
    return settingsPrinter(this.$store).key
  }

  @Watch('printerKey')
  onPrinterChange () {
    this.loadSeq++
    this.loaded = false
    this.waitToken++ // a Save in flight stops: its next request would go to the other printer
    this.saving = ''
    this.clearConfirmation()
    this.staged = emptyStaged()
    this.saveNote = ''
    this.access = null
    this.knobs = null
    this.switches = []
    this.claimed = null
    this.refusedLine = ''
    if (this.isMuonPrinter === true) this.load()
  }

  beforeDestroy () {
    this.loadSeq++
    this.waitToken++
    this.clearConfirmation()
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

  private loadSeq = 0

  async load () {
    const seq = ++this.loadSeq
    const printer = this.printerKey
    const current = () => seq === this.loadSeq && printer === this.printerKey
    if (this.access === null) currentPrinterAccess().get().then(a => { if (current()) this.access = a }).catch(() => { /* no access settings: nobody is shown as owner */ })
    try {
      const r = await this.$httpClient.get(permissionsPath(this.managed), { validateStatus: () => true })
      if (!current()) return
      const list = r.status >= 200 && r.status < 300 ? parsePermissions(r.data) : null
      this.knobs = list ? list.knobs : null
      this.switches = list ? list.switches : []
      this.claimed = list ? list.claimed : null
      this.refusedLine = list?.canChange === false ? changeRefusalLine(list.changeRefusal) : ''
      // The rest of Control hides what a non-owner may not do from these same values.
      if (this.gatePrinter !== null && list) keep('perms', this.gatePrinter, Object.fromEntries(list.knobs.map(k => [k.id, k.value])))
    } catch {
      if (current()) this.knobs = null
    } finally {
      if (current()) this.loaded = true
    }
  }

  reasonFor (k: PermissionKnob): string {
    if (this.refusedLine) return this.refusedLine
    if (k.generic) return 'Shown as the printer reports it. Change it at the printer.'
    if (k.readOnly) return "You can't change this one."
    if (this.canManageAccess === false || (this.viewer !== null && this.viewer !== 'owner')) return "Only the printer's owner can change this."
    return 'Checking whether you can change this…'
  }

  switchReason (sw: PermissionSwitch): string {
    if (this.refusedLine) return this.refusedLine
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
