<template>
  <m3-dialog
    :value="true"
    title="Share printers"
    max-width="560"
    data-tid="sharing-centre"
    @close="$emit('close')"
  >
    <form
      class="scentre__invite"
      data-tid="centre-invite-form"
      @submit.prevent="sendInvite"
    >
      <div class="scentre__line">
        <input
          v-model="email"
          type="email"
          class="scentre__email"
          placeholder="Add people by email"
          aria-label="Add people by email"
          autocomplete="off"
          data-tid="centre-email"
        >
        <select
          v-model="level"
          class="scentre__level"
          aria-label="What they can do"
          data-tid="centre-level"
        >
          <option
            v-for="l in levels"
            :key="l.id"
            :value="l.id"
          >
            {{ l.label }}
          </option>
        </select>
        <button
          type="submit"
          class="scentre__send"
          data-tid="centre-invite"
          :disabled="!canInvite"
        >
          Invite
        </button>
      </div>
      <fieldset
        v-if="printers.length > 1"
        class="scentre__pick"
      >
        <legend>To these printers</legend>
        <label
          v-for="p in printers"
          :key="p.id"
        >
          <input
            type="checkbox"
            :checked="!skipped[p.id]"
            :data-tid="`centre-pick-${p.id}`"
            @change="toggle(p.id)"
          >
          {{ p.name }}
        </label>
      </fieldset>
    </form>

    <p
      v-if="message"
      class="scentre__note"
      role="status"
      data-tid="centre-message"
    >
      {{ message }}
    </p>
    <p
      v-if="problem"
      class="scentre__problem"
      role="alert"
      data-tid="centre-problem"
    >
      {{ problem }}
    </p>

    <section
      v-for="p in printers"
      :key="p.id"
      class="scentre__printer"
      :data-tid="`centre-printer-${p.id}`"
    >
      <header>
        <h3>{{ p.name }}</h3>
        <button
          type="button"
          class="scentre__link"
          :aria-label="`Change sharing of ${p.name}`"
          :data-tid="`centre-manage-${p.id}`"
          @click="$emit('manage', p)"
        >
          Change
        </button>
      </header>
      <p
        v-if="!loaded[p.id]"
        class="scentre__note"
      >
        Loading…
      </p>
      <p
        v-else-if="loadProblem(p.id)"
        class="scentre__problem"
      >
        {{ loadProblem(p.id) }}
      </p>
      <p
        v-else-if="!people(p.id).length && !pending(p.id).length"
        class="scentre__note"
      >
        Only you.
      </p>
      <ul v-else>
        <li
          v-for="s in people(p.id)"
          :key="s.id"
        >
          <span class="scentre__who">{{ s.name || s.email }}</span>
          <span class="scentre__role">{{ labelOf(s.role) }}</span>
          <button
            type="button"
            class="scentre__link"
            :disabled="busy"
            :aria-label="`Remove ${s.name || s.email} from ${p.name}`"
            :data-tid="`centre-remove-${s.id}`"
            @click="remove(p, s)"
          >
            Remove
          </button>
        </li>
        <li
          v-for="i in pending(p.id)"
          :key="i.id"
        >
          <span class="scentre__who">{{ i.email }}</span>
          <span class="scentre__role">{{ labelOf(i.role) }} · invited</span>
          <button
            type="button"
            class="scentre__link"
            :disabled="busy"
            :aria-label="`Cancel the invite of ${i.email} to ${p.name}`"
            :data-tid="`centre-cancel-${i.id}`"
            @click="cancel(p, i)"
          >
            Cancel
          </button>
        </li>
      </ul>
    </section>
  </m3-dialog>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import M3Dialog from '@/components/ui/M3Dialog.vue'
import { cloudState } from '@/services/muon-cloud/state'
import type { CloudPrinter } from '@/services/muon-cloud/api'
import type { PrinterInvite, PrinterShare } from '@/services/account/api'
import { WRITABLE_SHARE_LEVELS, shareLevelLabel, type ShareLevel } from '@/services/people-access/model'
import * as sharing from '@/services/sharing/api'
import type { Sharing } from '@/services/sharing/api'
import { forgetSharedWith } from '@/services/sharing/shared-with-cache'

/** Share printers, all at once: who each of your printers is shared with, and one invite for as many as you tick. */
@Component({ components: { M3Dialog } })
export default class SharingCentre extends Vue {
  readonly levels = WRITABLE_SHARE_LEVELS
  loaded: Record<string, Sharing> = {}
  /** Unticked printers: a printer is offered ticked. */
  skipped: Record<string, boolean> = {}
  email = ''
  level: ShareLevel = 'print'
  busy = false
  message = ''
  problem = ''

  /** The printers you own (not the ones shared with you). */
  get printers (): CloudPrinter[] {
    return cloudState.printers.filter(p => !p.shared)
  }

  get chosen (): CloudPrinter[] {
    return this.printers.filter(p => !this.skipped[p.id])
  }

  get canInvite (): boolean {
    return !this.busy && !!this.chosen.length && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.trim())
  }

  labelOf (role: string) { return shareLevelLabel(role) }

  people (id: string): PrinterShare[] {
    const r = this.loaded[id]?.shares
    return r?.ok ? r.value : []
  }

  pending (id: string): PrinterInvite[] {
    const r = this.loaded[id]?.invites
    return r?.ok ? r.value : []
  }

  loadProblem (id: string): string {
    const r = this.loaded[id]?.shares
    return r && !r.ok && !r.unsupported ? r.message : ''
  }

  toggle (id: string) {
    this.$set(this.skipped, id, !this.skipped[id])
  }

  @Watch('printers', { immediate: true })
  onPrinters () {
    for (const p of this.printers) if (!this.loaded[p.id]) this.load(p.id)
  }

  async load (id: string) {
    this.$set(this.loaded, id, await sharing.loadSharing(id))
  }

  async sendInvite () {
    if (!this.canInvite) return
    const to = this.email.trim()
    this.busy = true
    this.message = ''
    this.problem = ''
    const sent: string[] = []
    const failed: string[] = []
    for (const p of this.chosen) {
      const r = await sharing.invite(p.id, to, this.level)
      if (r.ok) {
        sent.push(p.name)
        forgetSharedWith(p.id)
        await this.load(p.id)
      } else failed.push(`${p.name}: ${r.message}`)
    }
    this.busy = false
    if (sent.length) this.message = `Invitation sent to ${to} for ${sent.join(', ')}.`
    if (failed.length) this.problem = failed.join(' ')
    else this.email = ''
  }

  async change (p: CloudPrinter, call: () => Promise<sharing.Result<void>>, done: string) {
    if (this.busy) return
    this.busy = true
    this.message = ''
    this.problem = ''
    const r = await call()
    if (r.ok) {
      forgetSharedWith(p.id)
      this.message = done
      await this.load(p.id)
    } else this.problem = r.message
    this.busy = false
  }

  remove (p: CloudPrinter, s: PrinterShare) {
    return this.change(p, () => sharing.removePerson(p.id, s.id), `${s.name || s.email} can't use ${p.name} any more.`)
  }

  cancel (p: CloudPrinter, i: PrinterInvite) {
    return this.change(p, () => sharing.cancelInvite(p.id, i.id), 'Invite cancelled.')
  }
}
</script>

<style lang="scss" scoped>
.scentre__line {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.scentre__email {
  flex: 1 1 200px;
  min-width: 0;
}

.scentre__email,
.scentre__level {
  height: 40px;
  padding: 0 14px;
  border-radius: 14px;
  background: var(--m3d-surface-2);
  color: var(--m3d-text);
  font-size: 15px;
}

.scentre__send {
  height: 40px;
  padding: 0 18px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-accent);
  color: var(--m3d-bg);
  font-size: 14px;
  font-weight: 600;

  &:disabled { opacity: 0.5; }
}

.scentre__pick {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 12px 0 0;
  padding: 0;
  border: 0;
  font-size: 13px;

  legend { color: var(--m3d-text-muted); }
  label { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; }
}

.scentre__note,
.scentre__problem { margin: 8px 0 0; font-size: 13px; }
.scentre__note { color: var(--m3d-text-muted); }
.scentre__problem { color: var(--m3d-danger); }

.scentre__printer {
  margin-top: 16px;
  border-top: 1px solid var(--m3d-border);

  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 12px; }
  h3 { margin: 0; font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; min-height: 40px; font-size: 13px; }
}

.scentre__who { flex: 1 1 160px; min-width: 0; overflow-wrap: anywhere; }
.scentre__role { color: var(--m3d-text-muted); }

.scentre__link {
  min-height: 32px;
  color: var(--m3d-accent-text);
  font-size: 13px;
  font-weight: 600;
}
</style>
