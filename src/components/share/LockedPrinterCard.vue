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
      <p class="lcard__text">
        The owner of this printer has to share it with you.
      </p>
      <button
        type="button"
        class="lcard__ask"
        :disabled="busy"
        data-tid="locked-ask"
        @click="$emit('ask')"
      >
        {{ asked ? 'Asked. Waiting for the owner' : 'Ask for access' }}
      </button>
    </div>
  </article>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import PrinterStill from '@/components/printers/PrinterStill.vue'

/**
 * A nearby printer this account cannot use yet (storyboard 2.15d, KAN-9365):
 * a muted picture with a lock, "Locked by its owner", and one full-width
 * "Ask for access". No temperatures and no progress: nothing about the
 * printer is shown beyond its name. Not wired into the grid yet; `ask` is
 * the only event, and the caller sends the access request.
 */
@Component({ components: { FrameIcon, PrinterStill } })
export default class LockedPrinterCard extends Vue {
  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: String, default: '' }) readonly printerKey!: string
  /** The request is being sent. */
  @Prop({ type: Boolean, default: false }) readonly busy!: boolean
  /** The request was sent: the button says so and stays off. */
  @Prop({ type: Boolean, default: false }) readonly asked!: boolean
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

  .lcard__text { margin: 6px 0 10px; color: var(--m3d-text-muted); font-size: 13px; }

  .lcard__ask {
    width: 100%;
    height: 40px;
    border-radius: var(--m3d-radius-pill);
    background: var(--m3d-accent);
    color: var(--m3d-on-accent, #fff);
    font-weight: 600;
  }

  .lcard__ask:disabled { opacity: 0.6; }
</style>
