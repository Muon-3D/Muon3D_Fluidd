<template>
  <div
    v-if="shared && shared.count > 0"
    class="shared-with"
    data-tid="shared-with"
  >
    <span class="shared-with__stack">
      <span
        v-for="person in shared.people"
        :key="person.id"
        class="shared-with__avatar"
        aria-hidden="true"
        :title="person.label"
        data-tid="shared-with-avatar"
      >
        {{ person.initial }}
        <span
          v-if="person.photo"
          class="shared-with__photo"
          :style="{ backgroundImage: `url(${JSON.stringify(person.photo)})` }"
        />
      </span>
      <span
        v-if="shared.more > 0"
        class="shared-with__avatar shared-with__avatar--more"
        aria-hidden="true"
        data-tid="shared-with-more"
      >+{{ shared.more }}</span>
    </span>
    <span data-tid="shared-with-label">Shared with {{ shared.count }}</span>
    <span
      class="d-sr-only"
      data-tid="shared-with-names"
    >{{ names }}</span>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { cloudState } from '@/services/muon-cloud/state'
import { sharedWith, type SharedWith } from '@/services/sharing/shared-with'
import { sharedWithChanges } from '@/services/sharing/shared-with-cache'

/**
 * "Shared with N" under an owner's printer card (storyboard v3 frames 2.16, 2.18, 2.20). Nothing is drawn until the
 * people are read, so the card's first paint never waits on it; and nothing when there are none, when it is not
 * yours to show, or when the console cannot list them.
 */
@Component
export default class SharedWithRow extends Vue {
  /** The account's printer id; absent for a printer that is not in the account. */
  @Prop({ type: String, default: '' }) readonly printerId!: string
  /** Signed in, and the account owns the printer. */
  @Prop({ type: Boolean }) readonly owner!: boolean

  private loadId = 0
  shared: SharedWith | null = null

  get accountId (): string {
    return cloudState.account?.id ?? ''
  }

  get changes (): number {
    return sharedWithChanges.rev
  }

  /** The names the avatars stand for, for a screen reader. */
  get names (): string {
    if (!this.shared) return ''
    const named = this.shared.people.map(person => person.label).join(', ')
    return this.shared.more > 0 ? `${named} and ${this.shared.more} more` : named
  }

  @Watch('printerId', { immediate: true })
  @Watch('owner')
  @Watch('accountId')
  @Watch('changes')
  async load () {
    const read = ++this.loadId
    const id = this.printerId
    const account = this.accountId
    this.shared = null
    if (!id || !account || !this.owner) return
    const people = await sharedWith(account, id)
    // Still the same printer, account and read: a sign-out or a change meanwhile starts its own.
    if (read === this.loadId && id === this.printerId && account === this.accountId && this.owner) this.shared = people
  }
}
</script>

<style lang="scss" scoped>
  .shared-with {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid var(--m3d-border);
    color: var(--m3d-text-muted);
    font-size: 12.5px;
  }

  .shared-with__stack { display: flex; }

  .shared-with__avatar {
    position: relative;
    display: grid;
    flex: none;
    width: 22px;
    height: 22px;
    place-items: center;
    overflow: hidden;
    border: 2px solid var(--m3d-surface);
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-accent-soft);
    color: var(--m3d-text);
    font-size: 11px;
    font-weight: 600;

    & + & { margin-left: -6px; }
  }

  .shared-with__avatar--more { font-size: 10px; }

  .shared-with__photo {
    position: absolute;
    inset: 0;
    background-position: center;
    background-size: cover;
  }
</style>
