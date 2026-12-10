<template>
  <span
    v-if="note"
    class="reset-note"
    :data-tid="`reset-note-${printerId}`"
  >{{ text }}</span>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { cardNote, loadResetNotes, noteFor, type ResetNote as Note } from '@/services/muon-setup/reset'

/**
 * Frame 2.22c, the New card of a printer that was yours: "This was Newt. Reset
 * today, 14:20." Nothing for a printer with no note for this account, so a
 * reset printer is plain "New" to everyone else (2.22d).
 */
@Component({})
export default class ResetNote extends Vue {
  @Prop({ type: String, default: '' })
  readonly printerId!: string

  get note (): Note | null {
    return noteFor(this.printerId)
  }

  get text (): string {
    return this.note ? cardNote(this.note) : ''
  }

  created () {
    loadResetNotes()
  }
}
</script>

<style lang="scss" scoped>
.reset-note {
  display: block;
  color: var(--m3d-text-muted);
  font-size: 12.5px;
  line-height: 18px;
}
</style>
