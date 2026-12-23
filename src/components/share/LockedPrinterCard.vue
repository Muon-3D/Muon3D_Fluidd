<template>
  <article
    class="lcard"
    :data-tid="`locked-card-${printerKey}`"
  >
    <div
      class="lcard__media"
      aria-hidden="true"
    >
      <printer-still
        class="lcard__still"
        offline
      />
      <span class="lcard__lock"><frame-icon name="lock" /></span>
    </div>
    <div class="lcard__meta">
      <div class="lcard__title">
        <h3 :title="name">
          {{ name }}
        </h3>
        <span
          class="lcard__chip"
          data-tid="locked-chip"
        ><frame-icon name="lock" /> Locked by its owner</span>
      </div>
      <printer-access-request
        :printer-id="printerId"
        @sign-in="$emit('sign-in')"
      />
      <div
        v-if="actions.length || entry"
        class="lcard__actions"
      >
        <button
          v-for="a in actions"
          :key="a.id"
          type="button"
          class="btn btn--sm"
          :disabled="a.disabled"
          :data-tid="`locked-${a.id}`"
          @click="$emit('action', a.id)"
        >
          {{ a.label }}
        </button>
        <!-- Locked or not: the printer decides who may stop it (KAN-12440). -->
        <stop-mark
          :entry="entry"
          :printer-key="printerKey"
        />
        <tile-actions
          v-if="entry"
          button-class="icon-btn lcard__menu"
          :entry="entry"
          :name="name"
          :actions="[]"
        />
      </div>
    </div>
  </article>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import PrinterStill from '@/components/printers/PrinterStill.vue'
import PrinterAccessRequest from './PrinterAccessRequest.vue'
import TileActions from '@/components/printers/TileActions.vue'
import StopMark from '@/components/printers/StopMark.vue'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'

@Component({ components: { FrameIcon, PrinterStill, PrinterAccessRequest, TileActions, StopMark } })
export default class LockedPrinterCard extends Vue {
  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: String, default: '' }) readonly printerKey!: string
  @Prop({ default: null }) readonly printerId!: string | null
  /** Details and the link state, as every other nearby card has them (KAN-12447, KAN-12457). */
  @Prop({ type: Array, default: () => [] }) readonly actions!: CardAction[]
  @Prop({ type: Object, default: null }) readonly entry!: DirectoryEntry | null
}
</script>

<style lang="scss" scoped>
  .lcard { min-width: 0; padding: 8px 8px 16px; border-radius: var(--m3d-radius-md); background: var(--m3d-surface); }

  .lcard__media {
    position: relative;
    aspect-ratio: 5 / 4;
    overflow: hidden;
    border-radius: var(--m3d-radius-float);
    background: var(--m3d-surface-2);
  }

  .lcard__still { opacity: 0.45; }

  .lcard__lock {
    position: absolute;
    top: 50%;
    left: 50%;
    display: grid;
    place-items: center;
    width: 52px;
    height: 52px;
    border-radius: 50%;
    background: var(--m3d-surface);
    color: var(--m3d-text);
    transform: translate(-50%, -50%);
  }

  .lcard__meta { padding: 8px 8px 0; }
  .lcard__title { display: flex; align-items: center; justify-content: space-between; gap: 6px; min-width: 0; }
  .lcard__title h3 { overflow: hidden; margin: 0; font: 600 17px var(--m3d-font-title); text-overflow: ellipsis; white-space: nowrap; }

  .lcard__chip {
    display: inline-flex;
    flex: none;
    gap: 6px;
    align-items: center;
    height: 24px;
    padding: 0 10px;
    border-radius: 999px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
    font-size: 12px;
    font-weight: 600;
  }

  .lcard__meta ::v-deep .access-request__button { width: 100%; }
  .lcard__actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
</style>
