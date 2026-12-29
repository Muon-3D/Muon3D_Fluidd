<template>
  <div
    class="ov-stage"
    data-tid="overview-stage"
  >
    <m1-live
      class="ov-stage__m1"
      :state="stageState"
      :shift="printLocked && jobThumbnail ? 0.12 : 0"
      parts
      @old="old = $event"
      @screen="screenOpen = $event"
      @parts-shown="partsShown = $event"
    >
      <template #status>
        <div
          v-if="chips.length && partsShown"
          class="ov-stage__chips"
        >
          <span
            v-for="chip in chips"
            :key="chip"
            class="ov-stage__chip"
          >{{ chip }}</span>
        </div>
      </template>
    </m1-live>
    <span
      v-if="badge"
      class="ov-stage__badge"
    >
      <span
        v-if="badgeDot"
        class="ov-stage__dot"
        :style="{ background: badgeDot }"
      />
      {{ badge }}
    </span>
    <div
      v-if="chips.length && !partsShown"
      class="ov-stage__chips"
    >
      <span
        v-for="chip in chips"
        :key="chip"
        class="ov-stage__chip"
      >{{ chip }}</span>
    </div>
    <div
      v-if="printLocked && jobThumbnail && !screenOpen"
      class="ov-stage__part"
    >
      <img
        :src="jobThumbnail"
        alt=""
      >
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Mixins } from 'vue-property-decorator'
import OverviewMixin from '@/mixins/overview'
import StageStill from '@/components/printers/StageStill.vue'
import { appPainted } from '@/services/startup/idle'

// Keep the still on screen throughout the fetch, including on an offline cache miss.
const M1Live = () => ({
  component: appPainted().then(() => import('@/components/m1/M1Live.vue')),
  loading: StageStill,
  error: StageStill,
  delay: 0
})

/**
 * The whole M1, live on the light stage, with what can be seen at a glance:
 * printing, the layer and the part's picture; idle, the material and
 * whether it is homed.
 */
@Component({ components: { M1Live } })
export default class OverviewStage extends Mixins(OverviewMixin) {
  /** What the live view shows is no longer now: it says so itself, and nothing here may call it live. */
  old = false

  /** The printer's own screen lies over the stage, with a line of its own at the top: what stands on the stage would show through. */
  screenOpen = false

  /** Whether M1Parts is mounted and owns the bottom chip stack. */
  partsShown = false

  /** Offline while the printer isn't there, so the live M1 lets go and the picture shows. */
  get stageState (): 'offline' | 'printing' | 'idle' {
    if (!this.socketConnected || !this.klippyReady) return 'offline'
    return this.printLocked ? 'printing' : 'idle'
  }

  get badge (): string | null {
    if (this.old || this.screenOpen || this.stageState === 'offline') return null
    if (this.printLocked) {
      if (this.printerPaused) return 'Paused'
      return this.layer && this.layers ? `Live · layer ${this.layer} of ${this.layers}` : 'Printing'
    }
    return this.material ? `${this.material.name} heat set` : null
  }

  get badgeDot (): string | null {
    if (this.printLocked) return null
    return this.material ? 'var(--m3d-warning)' : null
  }

  get chips (): string[] {
    if (this.printLocked || this.old || this.screenOpen || this.stageState === 'offline') return []
    return this.isHomed('XYZ') ? [] : ['Not homed']
  }
}
</script>

<style lang="scss" scoped>
  .ov-stage {
    position: relative;
    display: flex;
    min-height: 300px;
  }

  .ov-stage__m1 {
    flex: 1 1 auto;
    min-height: 100%;
  }

  .ov-stage__badge {
    position: absolute;
    top: 14px;
    left: 14px;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgb(255 255 255 / 92%);
    color: #1c1c1e;
    font-size: 12px;
    font-weight: 500;
  }

  .ov-stage__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }

  .ov-stage__chips {
    position: absolute;
    right: 14px;
    bottom: 14px;
    display: flex;
    gap: 6px;
  }

  .ov-stage__chip {
    padding: 4px 10px;
    border-radius: 999px;
    background: rgb(255 255 255 / 92%);
    color: #1c1c1e;
    font-size: 12px;
    font-weight: 500;
  }

  .ov-stage__part {
    position: absolute;
    right: 14px;
    bottom: 14px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32%;
    max-width: 190px;
    aspect-ratio: 1;
    border-radius: 16px;
    background: radial-gradient(90% 80% at 50% 45%, #1d2a2a 0%, #121516 75%);

    img {
      width: 86%;
      height: 86%;
      object-fit: contain;
    }
  }
</style>
