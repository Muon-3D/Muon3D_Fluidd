<template>
  <div
    v-if="line"
    class="cert-line"
    role="status"
    aria-live="polite"
    data-tid="cert-line"
  >
    <frame-icon
      name="lock"
      class="cert-line__icon"
    />
    <span class="cert-line__text">{{ line }}</span>
  </div>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import { cloudState } from '@/services/muon-cloud/state'
import { certLine } from '@/services/muon-cloud/cert-line'
import { localSession } from '@/services/muon-cloud/local-session'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { entryAt } from '@/store/config/entry-at'
import type { InstanceConfig } from '@/store/config/types'

/**
 * One quiet line while the printer is offline to the cloud and its certificate expired, or it has never
 * had one (KAN-12663). Informational only: nothing is blocked and nothing is stored. It goes by itself
 * once the printer is online and renews.
 */
@Component({})
export default class CertExpiredBanner extends Vue {
  /**
   * The printer on screen. Its own address is the usual way to a printer that is offline to the cloud, and no
   * cloud printer is active then: the saved entry (or the session) says which one this is.
   */
  get printerId (): string | null {
    const apiUrl: string = this.$store.state.config.apiUrl
    if (isManagedApiUrl(apiUrl)) return cloudState.activePrinterId
    const instances: InstanceConfig[] = this.$store.state.config.instances ?? []
    return entryAt(instances, apiUrl)?.endpointId ?? localSession.instance?.endpointId ?? null
  }

  get line (): string | null {
    const id = this.printerId?.toLowerCase()
    return certLine(id ? cloudState.printers.find(p => p.id.toLowerCase() === id) : null)
  }
}
</script>

<style lang="scss" scoped>
  .cert-line {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 0 0 16px;
    padding: 10px 16px;
    border-radius: 16px;
    font-size: 14px;
    color: var(--m3d-text-muted);
    background: var(--m3d-surface);
  }

  .cert-line__icon {
    flex: none;
  }

  .cert-line__text {
    flex: 1;
    min-width: 0;
  }
</style>
