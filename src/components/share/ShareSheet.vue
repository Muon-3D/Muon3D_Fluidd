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
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      tabindex="-1"
    >
      <header class="sshare__head">
        <div>
          <span class="sshare__eyebrow">Share</span>
          <h2
            :id="titleId"
            class="sshare__title"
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
        v-if="loading"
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
        <span class="sshare__pick">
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
          <frame-icon
            name="chevronDown"
            class="sshare__chev"
          />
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
        <h3 class="sshare__group">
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
        <h3 class="sshare__group">
          People · {{ shares.length }}
        </h3>
        <p
          v-if="!shares.length"
          class="sshare__note"
          data-tid="share-no-people"
        >
          No one else yet.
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
            <small v-if="s.name">{{ s.email }}</small>
          </span>
          <span
            v-if="canEditPeople"
            class="sshare__pick"
          >
            <select
              :key="`${s.id}-${s.role}-${levelRev}`"
              class="sshare__select sshare__select--bare"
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
              <option value="remove">
                Remove access
              </option>
            </select>
            <frame-icon
              name="chevronDown"
              class="sshare__chev"
            />
          </span>
          <span
            v-else
            class="sshare__role"
          >{{ labelOf(s.role) }}</span>
        </div>
      </section>

      <section v-if="invites && invites.length">
        <h3 class="sshare__group">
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
        </div>
      </section>

      <section
        v-if="links && canEditPeople"
        class="sshare__link"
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

      <footer class="sshare__legend">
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
import type { Result, Sharing } from '@/services/sharing/api'
import { publicAvatarUrl } from '@/services/account/avatar'
import type { InviteLink, PrinterInvite, PrinterShare } from '@/services/account/api'

let nextId = 0

/**
 * The share sheet (storyboard 2.20, KAN-9365): who a printer is shared with,
 * what each person can do, invites, and "anyone with the link". It reads and
 * writes only through `services/sharing/api`; a part whose route the console
 * does not have is hidden. Not yet opened from a card or menu (that waits for
 * the v3 home cards): open it with `value`, listen for `input` to close.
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
    if (this.value) this.load()
  }

  async load () {
    const generation = ++this.generation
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
    this.busy = label
    this.problem = ''
    this.message = ''
    const r = await call()
    this.busy = ''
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

  /** The role box also carries "Remove access", so a person is taken off from the same place their role is changed. */
  onLevel (s: PrinterShare, event: Event) {
    const value = (event.target as HTMLSelectElement).value
    if (value === 'remove') {
      this.levelRev++ // drawn again from what the console says until the removal is done
      return this.removePerson(s)
    }
    return this.changeLevel(s, value as ShareLevel)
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
    gap: 6px;
    width: min(460px, 100vw);
    height: 100%;
    padding: 20px 24px 24px;
    overflow-y: auto;
    border-radius: 28px 0 0 28px;
    background: var(--m3d-surface);
    color: var(--m3d-text);
  }

  .sshare__head { display: flex; align-items: flex-start; justify-content: space-between; }
  .sshare__eyebrow { color: var(--m3d-accent); font-size: 13px; }
  .sshare__title { margin: 2px 0 10px; font: 600 22px var(--m3d-font-title); }

  .sshare__close {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface-2);
    color: inherit;
  }

  .sshare__invite { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; }

  .sshare__email {
    flex: 1;
    min-width: 0;
    height: 40px;
    padding: 0 16px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-surface-2);
    color: inherit;
  }

  .sshare__pick { position: relative; display: inline-flex; flex: none; align-items: center; }

  .sshare__select {
    height: 36px;
    padding: 0 22px 0 4px;
    appearance: none;
    background: transparent;
    color: inherit;
    font-size: 14px;
    text-align: right;
    text-align-last: right;
  }

  .sshare__select option { background: var(--m3d-surface); color: var(--m3d-text); }
  .sshare__select--bare { max-width: 140px; }

  .sshare__chev {
    position: absolute;
    right: 2px;
    width: 16px;
    height: 16px;
    color: var(--m3d-text-muted);
    pointer-events: none;
  }

  .sshare__btn {
    height: 40px;
    padding: 0 18px;
    border-radius: var(--m3d-radius-pill);
    font-weight: 600;
  }

  .sshare__btn--primary { background: var(--m3d-accent); color: var(--m3d-bg); }
  .sshare__btn:disabled { opacity: 0.5; }

  .sshare__group {
    margin: 14px 0 4px;
    padding-bottom: 4px;
    border-bottom: 1px solid var(--m3d-border);
    color: var(--m3d-text-muted);
    font: 500 11px var(--m3d-font-mono);
  }

  .sshare__row { display: flex; align-items: center; gap: 12px; padding: 8px 0; }
  .sshare__row + .sshare__row { border-top: 1px solid var(--m3d-border); }

  .sshare__avatar {
    display: grid;
    flex: none;
    place-items: center;
    overflow: hidden;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--m3d-accent-soft);
    font-weight: 600;

    img { width: 100%; height: 100%; object-fit: cover; }
  }

  .sshare__avatar--mail { border: 1px solid var(--m3d-accent); background: transparent; color: var(--m3d-accent); }

  .sshare__who { display: flex; flex: 1; flex-direction: column; min-width: 0; }
  .sshare__who strong { overflow: hidden; font-size: 14px; text-overflow: ellipsis; white-space: nowrap; }
  .sshare__who small { overflow: hidden; color: var(--m3d-text-muted); font-size: 12.5px; text-overflow: ellipsis; white-space: nowrap; }
  .sshare__role { color: var(--m3d-text-muted); font-size: 14px; }

  .sshare__text { background: none; color: var(--m3d-text-muted); font-size: 14px; }
  .sshare__text--accent { color: var(--m3d-accent); font-weight: 600; }

  .sshare__note { margin: 4px 0; color: var(--m3d-text-muted); font-size: 13px; }
  .sshare__problem { margin: 4px 0; color: var(--m3d-danger); font-size: 13px; }

  .sshare__link { display: flex; gap: 12px; align-items: flex-start; margin-top: 18px; }

  .sshare__switch {
    position: relative;
    flex: none;
    width: 38px;
    height: 22px;
    margin-top: 2px;
    border-radius: 11px;
    background: var(--m3d-surface-2);
    box-shadow: inset 0 0 0 1px var(--m3d-border-strong);
  }

  .sshare__switch::after {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--m3d-text-muted);
    content: '';
    transition: transform 0.15s;
  }

  .sshare__switch[aria-checked='true'] { background: var(--m3d-accent); }
  .sshare__switch[aria-checked='true']::after { background: var(--m3d-bg); transform: translateX(16px); }
  .sshare__switch:disabled { cursor: default; }

  .sshare__legend { margin-top: 18px; color: var(--m3d-text-muted); font-size: 13px; line-height: 1.5; }
  .sshare__legend strong { color: var(--m3d-text); }
</style>
