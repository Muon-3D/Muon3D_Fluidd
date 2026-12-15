<template>
  <div
    v-if="value"
    class="sshare"
    data-tid="share-sheet"
  >
    <div
      class="sshare__scrim"
      @click="close"
    />
    <aside
      class="sshare__panel"
      data-tid="share-panel"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      tabindex="-1"
    >
      <header class="sshare__head">
        <div>
          <span
            class="sshare__eyebrow"
            data-tid="share-eyebrow"
          >Share</span>
          <h2
            :id="titleId"
            class="sshare__title"
            data-tid="share-title"
          >
            Share {{ printerName }}
          </h2>
        </div>
        <button
          type="button"
          class="sshare__close"
          aria-label="Close"
          data-tid="share-close"
          @click="close"
        >
          <frame-icon name="x" />
        </button>
      </header>

      <p
        v-if="!printerId"
        class="sshare__note"
        data-tid="share-unlinked"
      >
        Link {{ printerName }} to your account in Connection to share it.
      </p>
      <p
        v-else-if="loading"
        class="sshare__note"
        data-tid="share-loading"
      >
        Loading…
      </p>
      <p
        v-else-if="sharing && !sharing.shares.ok && !sharing.shares.unsupported"
        class="sshare__problem"
        role="alert"
        data-tid="share-load-problem"
      >
        {{ sharing.shares.message }}
      </p>

      <form
        v-if="canInvite"
        class="sshare__invite"
        data-tid="share-invite-form"
        @submit.prevent="sendInvite"
      >
        <input
          ref="emailInput"
          v-model="email"
          type="email"
          class="sshare__email"
          placeholder="Add people by email"
          aria-label="Add people by email"
          autocomplete="off"
          data-tid="share-email"
        >
        <span class="sshare__pill sshare__pill--add">
          <select
            v-model="level"
            class="sshare__select"
            aria-label="What they can do"
            data-tid="share-level"
          >
            <option
              v-for="l in levels"
              :key="l.id"
              :value="l.id"
            >
              {{ l.label }}
            </option>
          </select>
        </span>
        <button
          type="submit"
          class="sshare__btn sshare__btn--primary"
          :disabled="!validEmail || !!busy"
          data-tid="share-invite"
        >
          Invite
        </button>
      </form>

      <p
        v-if="message"
        class="sshare__note"
        role="status"
        data-tid="share-message"
      >
        {{ message }}
      </p>
      <p
        v-if="problem"
        class="sshare__problem"
        role="alert"
        data-tid="share-problem"
      >
        {{ problem }}
      </p>

      <section v-if="owner">
        <h3
          class="sshare__group"
          data-tid="share-group-owner"
        >
          Owner
        </h3>
        <div
          class="sshare__row"
          data-tid="share-owner"
        >
          <span class="sshare__avatar">{{ initial(owner.name || owner.email) }}</span>
          <span class="sshare__who">
            <strong>{{ owner.name || owner.email }} (you)</strong>
            <small>{{ owner.email }}</small>
          </span>
          <span class="sshare__role">Owner</span>
        </div>
      </section>

      <section v-if="shares">
        <h3
          class="sshare__group"
          data-tid="share-group-people"
        >
          People · {{ shares.length }}
        </h3>
        <p
          v-if="!shares.length"
          class="sshare__note"
          data-tid="share-no-people"
        >
          No one else yet. People you invite appear here.
        </p>
        <div
          v-for="s in shares"
          :key="s.id"
          class="sshare__row"
          :data-tid="`share-person-${s.id}`"
        >
          <span class="sshare__avatar">
            <img
              v-if="photo(s)"
              :src="photo(s) || ''"
              alt=""
            >
            <template v-else>{{ initial(s.name || s.email) }}</template>
          </span>
          <span class="sshare__who">
            <strong>{{ s.name || s.email }}</strong>
            <small>{{ s.name ? s.email : '' }}</small>
          </span>
          <span class="sshare__end">
            <button
              v-if="canEditPeople"
              type="button"
              class="sshare__text sshare__remove"
              :disabled="!!busy"
              :aria-label="`Remove ${s.name || s.email}`"
              :data-tid="`share-remove-${s.id}`"
              @click="removePerson(s)"
            >
              Remove
            </button>
            <span
              v-if="canEditPeople"
              class="sshare__pill"
            >
              <select
                :key="`${s.id}-${s.role}-${levelRev}`"
                class="sshare__select"
                :value="levelOf(s.role)"
                :aria-label="`What ${s.name || s.email} can do`"
                :disabled="!!busy"
                :data-tid="`share-level-${s.id}`"
                @change="onLevel(s, $event)"
              >
                <option
                  v-for="l in optionsFor(s)"
                  :key="l.id"
                  :value="l.id"
                >
                  {{ l.label }}
                </option>
              </select>
            </span>
            <span
              v-else
              class="sshare__role"
            >{{ labelOf(s.role) }}</span>
          </span>
        </div>
      </section>

      <section v-if="invites && invites.length">
        <h3
          class="sshare__group"
          data-tid="share-group-pending"
        >
          Pending invites · {{ invites.length }}
        </h3>
        <div
          v-for="i in invites"
          :key="i.id"
          class="sshare__row"
          :data-tid="`share-invite-${i.id}`"
        >
          <span class="sshare__avatar sshare__avatar--mail"><frame-icon name="mail" /></span>
          <span class="sshare__who">
            <strong>{{ i.email }}</strong>
            <small>{{ labelOf(i.role) }} · invited {{ ago(i.created_at) }}</small>
          </span>
          <span class="sshare__end sshare__end--links">
            <button
              v-if="canEditPeople"
              type="button"
              class="sshare__text sshare__text--accent"
              :disabled="!!busy"
              :data-tid="`share-resend-${i.id}`"
              @click="resend(i)"
            >
              Resend
            </button>
            <button
              v-if="canEditPeople"
              type="button"
              class="sshare__text"
              :disabled="!!busy"
              :data-tid="`share-cancel-${i.id}`"
              @click="cancel(i)"
            >
              Cancel
            </button>
          </span>
        </div>
      </section>

      <section
        v-if="links && canEditPeople"
        class="sshare__link"
        data-tid="share-link"
      >
        <!-- Printers are shared with named people only (KAN-9365): the switch is never turned on from here. It can turn an existing link off. -->
        <button
          type="button"
          role="switch"
          class="sshare__switch"
          :aria-checked="linkIsOn ? 'true' : 'false'"
          :aria-disabled="linkIsOn ? undefined : 'true'"
          :aria-describedby="`${titleId}-link-why`"
          aria-label="Anyone with the link"
          :disabled="!linkIsOn || !!busy"
          data-tid="share-link-switch"
          @click="turnLinkOff"
        />
        <div>
          <strong data-tid="share-link-state">Anyone with the link · {{ linkIsOn ? 'on' : 'off' }}</strong>
          <p
            :id="`${titleId}-link-why`"
            class="sshare__note"
            data-tid="share-link-why"
          >
            A link can be forwarded to anyone, so printers are shared with named people only.
          </p>
        </div>
      </section>

      <footer
        v-if="printerId"
        class="sshare__legend"
        data-tid="share-legend"
      >
        <template v-for="(l, i) in legend">
          <strong :key="`${l.id}-b`">{{ l.label }}</strong>{{ ' ' }}{{ l.legend }}{{ i < legend.length - 1 ? ' ' : '' }}
        </template>
      </footer>
    </aside>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import { SHARE_LEVELS, WRITABLE_SHARE_LEVELS, shareLevelLabel, shareLevelOf, type ShareLevel, type ShareLevelInfo } from '@/services/people-access/model'
import * as sharing from '@/services/sharing/api'
import { forgetSharedWith } from '@/services/sharing/shared-with-cache'
import type { Result, Sharing } from '@/services/sharing/api'
import { publicAvatarUrl } from '@/services/account/avatar'
import type { InviteLink, PrinterInvite, PrinterShare } from '@/services/account/api'

let nextId = 0

/**
 * The share sheet (storyboard 2.20, KAN-9365): who a printer is shared with,
 * what each person can do, invites, and "anyone with the link". It reads and
 * writes only through `services/sharing/api`; a part whose route the console
 * does not have is hidden. Open it with `value` and listen for `input` to close.
 */
@Component({ components: { FrameIcon } })
export default class ShareSheet extends Vue {
  @Prop({ type: Boolean, default: false }) readonly value!: boolean
  @Prop({ type: String, required: true }) readonly printerId!: string
  @Prop({ type: String, required: true }) readonly printerName!: string
  /** The signed-in account: shown as the owner row. */
  @Prop({ type: Object, default: null }) readonly owner!: { name?: string, email: string } | null
  /** False for a person who may look but not change who has access (the rows stay, the controls go). */
  @Prop({ type: Boolean, default: true }) readonly canManage!: boolean

  readonly titleId = `share-title-${++nextId}`
  sharing: Sharing | null = null
  loading = false
  email = ''
  level: ShareLevel = 'print'
  busy = ''
  message = ''
  problem = ''
  generation = 0
  /** Bumped when a role change fails, so the box is drawn again from what the console still says. */
  levelRev = 0

  get levels (): readonly ShareLevelInfo[] { return WRITABLE_SHARE_LEVELS }
  get legend (): readonly ShareLevelInfo[] { return SHARE_LEVELS }
  get shares (): PrinterShare[] | null { return this.sharing?.shares.ok ? this.sharing.shares.value : null }
  get invites (): PrinterInvite[] | null { return this.sharing?.invites.ok ? this.sharing.invites.value : null }
  get links (): InviteLink[] | null { return this.sharing?.links.ok ? this.sharing.links.value : null }
  get linkIsOn (): boolean { return !!this.links?.length }
  get canInvite (): boolean { return this.canManage && !!this.sharing && !(this.sharing.invites.ok === false && this.sharing.invites.unsupported) }
  get canEditPeople (): boolean { return this.canManage }
  get validEmail (): boolean { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.trim()) }

  @Watch('value', { immediate: true })
  onOpen (open: boolean) {
    if (!open) {
      document.removeEventListener('keydown', this.onKey)
      return
    }
    this.email = ''
    this.message = ''
    this.problem = ''
    this.load()
    // Escape works from anywhere while open, and focus goes into the sheet.
    document.addEventListener('keydown', this.onKey)
    this.$nextTick(() => this.focusIn())
  }

  /** The email box when there is one (it appears once the people are read), else the sheet itself; never steals focus from a control the person chose. */
  focusIn () {
    const panel = this.$el?.querySelector?.('.sshare__panel') as HTMLElement | null
    const input = this.$refs.emailInput as HTMLElement | undefined
    const now = document.activeElement
    if (!panel || (now && now !== document.body && now !== panel && panel.contains(now))) return
    ;(input ?? panel).focus()
  }

  onKey (event: KeyboardEvent) {
    if (event.key === 'Escape') this.close()
  }

  beforeDestroy () {
    document.removeEventListener('keydown', this.onKey)
  }

  @Watch('printerId')
  onPrinter () {
    this.sharing = null
    if (this.value) this.load()
  }

  async load () {
    const generation = ++this.generation
    if (!this.printerId) {
      this.loading = false
      return
    }
    this.loading = !this.sharing
    const loaded = await sharing.loadSharing(this.printerId)
    if (generation !== this.generation) return
    this.sharing = loaded
    this.loading = false
    this.$nextTick(() => this.value && this.focusIn())
  }

  close () { this.$emit('input', false) }

  initial (text: string) { return (text.trim().charAt(0) || '?').toUpperCase() }
  photo (s: PrinterShare) { return publicAvatarUrl(s.avatar_url) }
  levelOf (role: string) { return shareLevelOf(role) }
  labelOf (role: string) { return shareLevelLabel(role) }

  /** A person already at "Can manage" keeps that option so the box can show it; nobody can be given it from here. */
  optionsFor (s: PrinterShare): readonly ShareLevelInfo[] {
    return shareLevelOf(s.role) === 'manage' ? SHARE_LEVELS : WRITABLE_SHARE_LEVELS
  }

  ago (sec: number): string {
    const s = Math.max(0, Math.floor(Date.now() / 1000 - sec))
    if (s < 3600) return 'just now'
    if (s < 86400) return `${Math.round(s / 3600)} h ago`
    const d = Math.round(s / 86400)
    return d === 1 ? 'yesterday' : d < 14 ? `${d} days ago` : `${Math.round(d / 7)} weeks ago`
  }

  /** Runs one change, says what happened, and reads the list again so the sheet shows what the console now has. */
  async act<T> (label: string, call: () => Promise<Result<T>>, done: string): Promise<boolean> {
    if (this.busy) return false
    const printerId = this.printerId
    this.busy = label
    this.problem = ''
    this.message = ''
    const r = await call()
    this.busy = ''
    if (r.ok) forgetSharedWith(printerId)
    if (printerId !== this.printerId) return false
    if (!r.ok) {
      this.problem = r.unsupported ? "This printer's service can't do that yet." : r.message
      return false
    }
    this.message = done
    await this.load()
    this.$emit('changed')
    return true
  }

  async sendInvite () {
    if (!this.validEmail) return
    const to = this.email.trim()
    if (await this.act('invite', () => sharing.invite(this.printerId, to, this.level), `Invitation sent to ${to}.`)) this.email = ''
  }

  resend (i: PrinterInvite) {
    return this.act('resend', () => sharing.resendInvite(this.printerId, i), `Invitation sent again to ${i.email}.`)
  }

  cancel (i: PrinterInvite) {
    return this.act('cancel', () => sharing.cancelInvite(this.printerId, i.id), 'Invite cancelled.')
  }

  onLevel (s: PrinterShare, event: Event) {
    return this.changeLevel(s, (event.target as HTMLSelectElement).value as ShareLevel)
  }

  async changeLevel (s: PrinterShare, level: ShareLevel) {
    if (level === shareLevelOf(s.role)) return
    const label = SHARE_LEVELS.find(l => l.id === level)!.label.toLowerCase()
    const ok = await this.act('level', () => sharing.changeLevel(this.printerId, s, level), `${s.name || s.email}: ${label} now.`)
    if (!ok) this.levelRev++ // the box goes back to what the console still says
  }

  removePerson (s: PrinterShare) {
    return this.act('remove', () => sharing.removePerson(this.printerId, s.id), `${s.name || s.email} can't use ${this.printerName} any more.`)
  }

  /** A link made elsewhere can be turned off here. Nothing here turns one on. */
  turnLinkOff () {
    if (!this.linkIsOn) return
    return this.act('link', () => sharing.linkOff(this.printerId, this.links ?? []), 'The link is off. Nobody can use it now.')
  }
}
</script>

<style lang="scss" scoped>
  /* Storyboard 2.7 / 2.20: a 470 px sheet hung from the right edge, 26 px side padding, 12 px between its parts. */
  .sshare {
    position: fixed;
    z-index: 300;
    inset: 0;
  }

  .sshare__scrim {
    position: absolute;
    inset: 0;
    background: var(--m3d-overlay);
  }

  .sshare__panel {
    position: absolute;
    top: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: min(470px, 100vw);
    height: 100%;
    padding: 24px 26px;
    overflow-y: auto;
    border-radius: 28px 0 0 28px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
  }

  .sshare__head { display: block; }

  .sshare__eyebrow {
    display: block;
    margin-bottom: 12px;
    color: var(--m3d-text-muted);
    font: 500 12px/16px var(--m3d-font-mono);
    letter-spacing: 0.08em;
  }

  .sshare__title { margin: 0; padding-right: 40px; font: 600 19px/1.3 var(--m3d-font-title); }

  .sshare__close {
    position: absolute;
    top: 22px;
    right: 20px;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
  }

  .sshare__invite { display: flex; gap: 8px; align-items: center; }

  .sshare__email {
    flex: 1;
    min-width: 0;
    height: 40px;
    padding: 0 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    color: inherit;
    font-size: 15px;
  }

  /* The role as a quiet pill with a chevron: a real select under it, so the keyboard and screen readers keep it. */
  .sshare__pill {
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    height: 30px;
    border-radius: var(--m3d-radius-pill);
  }

  .sshare__pill::after {
    position: absolute;
    top: 50%;
    right: 12px;
    width: 5px;
    height: 5px;
    border-right: 1.5px solid var(--m3d-text-muted);
    border-bottom: 1.5px solid var(--m3d-text-muted);
    content: '';
    pointer-events: none;
    transform: translateY(-70%) rotate(45deg);
  }

  .sshare__pill--add { height: 40px; }

  .sshare__select {
    height: 100%;
    padding: 0 28px 0 10px;
    border-radius: inherit;
    appearance: none;
    background: transparent;
    color: var(--m3d-text);
    font-size: 12.5px;
  }

  .sshare__btn {
    height: 32px;
    padding: 0 13px;
    border-radius: var(--m3d-radius-pill);
    font-size: 13px;
    font-weight: 600;
  }

  .sshare__btn--primary { background: var(--m3d-accent); color: var(--m3d-bg); }
  .sshare__btn:disabled { opacity: 0.5; }

  .sshare__group {
    margin: 4px 0 2px;
    color: var(--m3d-text-muted);
    font: 500 10px/14px var(--m3d-font-mono);
  }

  .sshare__row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 49px;
    padding: 7px 0;
    border-top: 1px solid var(--m3d-border);
    font-size: 13px;
    line-height: 17px;
  }

  .sshare__avatar {
    display: grid;
    flex: none;
    place-items: center;
    overflow: hidden;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--m3d-accent-soft);
    font-size: 13px;
    font-weight: 600;

    img { width: 100%; height: 100%; object-fit: cover; }
  }

  .sshare__avatar--mail { background: var(--m3d-accent-soft); color: var(--m3d-accent); }
  .sshare__avatar--mail svg { width: 15px; height: 15px; }

  .sshare__who { display: flex; flex: 1; flex-direction: column; min-width: 0; }
  .sshare__who strong { overflow: hidden; font-size: 13px; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
  .sshare__who small { overflow: hidden; color: var(--m3d-text-muted); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
  .sshare__role { color: var(--m3d-text-muted); font-size: 12.5px; white-space: nowrap; }

  /* Right end of a row: the role, or Resend and Cancel. Remove (a person's access) appears beside the role on hover or focus. */
  .sshare__end { position: relative; display: flex; flex: none; align-items: center; }
  .sshare__end--links { gap: 12px; font-size: 12.5px; }

  .sshare__text { background: none; color: var(--m3d-text-muted); font-size: 12.5px; }
  .sshare__text--accent { color: var(--m3d-accent); font-weight: 500; }

  .sshare__remove {
    position: absolute;
    top: 50%;
    right: 100%;
    margin-right: 8px;
    padding: 4px 6px;
    background: var(--m3d-surface);
    opacity: 0;
    transform: translateY(-50%);
  }

  .sshare__row:hover .sshare__remove,
  .sshare__remove:focus-visible { opacity: 1; }

  @media (hover: none) {
    .sshare__remove { opacity: 1; }
  }

  .sshare__note { margin: 0; color: var(--m3d-text-muted); font-size: 13px; }
  .sshare__group + .sshare__note { padding: 7px 0; border-top: 1px solid var(--m3d-border); font-size: 12.5px; }
  .sshare__problem { margin: 0; color: var(--m3d-danger); font-size: 13px; }

  .sshare__link {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    padding: 12px;
    border: 1px solid transparent;
    border-radius: 22px;
    color: var(--m3d-text-muted);
    font-size: 12.5px;
    line-height: 17px;

    strong { display: block; color: var(--m3d-text); font-size: 13px; font-weight: 600; }
    .sshare__note { margin: 0; font-size: 12.5px; }
  }

  .sshare__switch {
    position: relative;
    flex: none;
    width: 34px;
    height: 20px;
    margin-top: 1px;
    border-radius: 22px;
    background: var(--m3d-surface-2);
    box-shadow: inset 0 0 0 1px var(--m3d-border-strong);
  }

  .sshare__switch::after {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--m3d-text-muted);
    content: '';
    transition: transform 0.15s;
  }

  .sshare__switch[aria-checked='true'] { background: var(--m3d-accent); }
  .sshare__switch[aria-checked='true']::after { background: var(--m3d-bg); transform: translateX(14px); }
  .sshare__switch:disabled { cursor: default; }

  .sshare__legend { margin: 0; color: var(--m3d-text-muted); font-size: 11.5px; line-height: 16px; }
  .sshare__legend strong { color: var(--m3d-text); font-weight: 600; }
</style>
