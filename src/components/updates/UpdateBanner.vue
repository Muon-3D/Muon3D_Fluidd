<template>
  <div
    v-if="!unknown && background === 'quiet'"
    class="upbar upbar--background"
    data-tid="update-background"
    role="status"
  >
    {{ $t('app.version.status.background_in_progress') }}
  </div>
  <router-link
    v-else-if="unknown || background === 'waiting'"
    :to="settings"
    class="upbar upbar--background"
    :data-tid="unknown ? 'update-state-unknown' : 'update-background'"
  >
    {{ $t(unknown ? 'app.version.status.unknown' : 'app.version.status.ready') }}
  </router-link>
  <router-link
    v-else
    :to="to"
    class="upbar"
    data-tid="update-banner"
  >
    <span
      v-if="!failure"
      class="upbar__dot"
    />
    <span class="upbar__text">{{ text }}</span>
    <span
      v-if="percent !== null"
      class="upbar__bar"
    ><i :style="{ width: `${percent}%` }" /></span>
    <span class="upbar__go">{{ failure || stale ? 'Details' : 'See progress' }}</span>
  </router-link>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { currentCommitStateUnknown, currentOutcome, updateWatch } from '@/services/updates/watch'
import { verifyStale, versionLabel } from '@/services/updates/model'
import { scopedPath } from '@/router/printerPagePaths'
import { activeSlug } from '@/services/printer-pages'

/** On every page while the printer installs an update: how far it is, and the way to the Updating page. */
@Component({})
export default class UpdateBanner extends Vue {
  @Prop({ type: String, default: null })
  readonly background!: 'quiet' | 'waiting' | null

  get unknown (): boolean {
    return currentCommitStateUnknown()
  }

  get failure (): string | null {
    const outcome = currentOutcome()
    if (outcome === 'rolled_back') return 'Previous version restored'
    if (outcome === 'failed') return 'Update failed'
    return null
  }

  get percent (): number | null {
    if (this.failure) return null
    const p = updateWatch.remembered?.phase === 'installing' ? updateWatch.remembered.progress : null
    return typeof p === 'number' ? Math.round(Math.max(0, Math.min(100, p))) : null
  }

  get stale (): boolean {
    return verifyStale(updateWatch.remembered, updateWatch.now)
  }

  get text (): string {
    if (this.failure) return this.failure
    const r = updateWatch.remembered
    if (this.stale) return "Couldn't confirm the update"
    const to = r?.to ? ` (${versionLabel(r.to).text.split(' · ')[0]})` : ''
    if (r?.phase === 'verifying') return 'Verifying update'
    if (r?.phase === 'rebooting') return 'Restarting'
    return `Installing update${to}${this.percent !== null ? `: ${this.percent}%` : ''}`
  }

  get to (): string {
    return scopedPath('/updating', activeSlug())
  }

  get settings (): string {
    return scopedPath('/settings', activeSlug()) + '#versions'
  }
}
</script>

<style lang="scss" scoped>
  .upbar {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 0 0 16px;
    padding: 10px 16px;
    border-radius: 14px;
    background: var(--m3d-accent-soft, rgb(128 214 209 / 14%));
    color: var(--m3d-text) !important;
    font-size: 14px;
    text-decoration: none;
  }

  .upbar__dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--m3d-accent);
    animation: upbar-pulse 1.2s ease-in-out infinite;
  }

  .upbar--background {
    padding: 6px 12px;
    font-size: 13px;
  }

  @keyframes upbar-pulse {
    50% { opacity: 0.35; }
  }

  .upbar__text {
    flex: 1 1 auto;
    min-width: 0;
    font-weight: 600;
  }

  .upbar__bar {
    flex: 0 0 160px;
    height: 6px;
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

  .upbar__go {
    color: var(--m3d-accent);
    font-size: 13px;
    font-weight: 600;
  }
</style>
