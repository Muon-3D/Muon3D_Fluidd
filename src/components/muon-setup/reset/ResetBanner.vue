<template>
  <p
    v-if="visible && note"
    class="reset-banner"
    role="status"
    data-tid="reset-banner"
  >
    <b>{{ text.lead }}</b> {{ text.rest }}
  </p>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { activeReset, bannerText, loadResetNotes, noteFor, type ResetNote } from '@/services/muon-setup/reset'

/**
 * Frame 2.22g, the set-up page of a printer that was yours: "This was Newt. It
 * was reset today at 14:20, so its name, Wi-Fi and files were cleared. Only you
 * and people it was shared with can see this."
 *
 * The printer is found by the endpoint id it answered with. Without one (not
 * on the printer's network, or software without the field) nothing shows. While
 * the set-up page is open the old name is kept in `activeReset`, so "Name it"
 * does not offer it.
 */
@Component({})
export default class ResetBanner extends Vue {
  /** The printer's own id from /server/muon/identity; '' while unknown. */
  @Prop({ type: String, default: '' })
  readonly endpointId!: string

  /** False once the walk is on: the banner goes, the old name stays out of the suggestions. */
  @Prop({ type: Boolean, default: true })
  readonly visible!: boolean

  get note (): ResetNote | null {
    return noteFor(this.endpointId)
  }

  get text () {
    return this.note ? bannerText(this.note) : { lead: '', rest: '' }
  }

  @Watch('note', { immediate: true })
  keepOldName (note: ResetNote | null) {
    activeReset.note = note
  }

  created () {
    loadResetNotes()
  }
}
</script>

<style lang="scss" scoped>
.reset-banner {
  align-self: stretch;
  margin: 8px 0;
  padding: 12px 16px;
  border: 1px solid var(--m3d-border);
  border-radius: 12px;
  background: var(--m3d-surface-2);
  color: var(--m3d-text);
  font-size: 13.5px;
  line-height: 20px;
}
</style>
