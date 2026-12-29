<template>
  <div
    v-if="state.signIn || state.opening || state.error || state.confirm"
    class="library-link"
    role="status"
    data-tid="library-link"
  >
    <template v-if="state.error">
      <span data-tid="library-link-error">{{ state.error }}</span>
      <router-link
        class="cbtn"
        data-tid="library-link-back"
        to="/library"
      >
        Back to Library
      </router-link>
    </template>
    <template v-else-if="state.confirm">
      <span>Open the Library model even if it replaces your current work?</span>
      <button
        type="button"
        class="cbtn cbtn--primary"
        data-tid="library-link-accept"
        @click="$emit('accept')"
      >
        Open model
      </button>
    </template>
    <template v-else-if="state.signIn">
      <span>Sign in to open this model here.</span>
      <button
        type="button"
        class="cbtn cbtn--primary"
        data-tid="library-link-sign-in"
        @click="accountDialog = true"
      >
        Sign in
      </button>
    </template>
    <span v-else>Getting the model from the Library…</span>
    <button
      type="button"
      class="cbtn"
      data-tid="library-link-dismiss"
      @click="$emit('dismiss')"
    >
      {{ state.error ? 'Close' : state.confirm ? 'Keep current work' : 'Cancel' }}
    </button>
    <cloud-account-dialog
      v-if="accountDialog && state.signIn"
      v-model="accountDialog"
    />
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { LibraryLinkOpener } from '@/services/slicer-bridge/libraryLink'
import CloudAccountDialog from '@/components/muon-cloud/CloudAccountDialog.vue'

/**
 * Over the slicer on /slice while the Library model its address names is
 * fetched, or waits for a sign-in (services/slicer-bridge/libraryLink.ts).
 * The sign-in comes back to this same address, so the model then opens by
 * itself.
 */
@Component({ components: { CloudAccountDialog } })
export default class LibraryLinkBar extends Vue {
  @Prop({ type: Object, required: true }) readonly state!: LibraryLinkOpener['state']

  accountDialog = false
}
</script>

<style scoped>
.library-link {
  position: absolute;
  top: 12px;
  left: 50%;
  z-index: 2;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  width: max-content;
  max-width: calc(100% - 24px);
  padding: 10px 14px;
  border: 1px solid var(--m3d-border);
  border-radius: 14px;
  background: var(--m3d-surface);
  color: var(--m3d-text);
  font-size: 14px;
  transform: translateX(-50%);
}
</style>
