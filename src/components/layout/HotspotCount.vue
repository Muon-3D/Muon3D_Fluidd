<template>
  <button
    v-if="count !== null && count > 0"
    type="button"
    class="hotspot-count"
    data-tid="hotspot-count"
    :title="title"
    :aria-label="title"
    @click="openHotspot"
  >
    <i class="hotspot-count__dot" />
    <span data-tid="hotspot-count-n">{{ count }}</span>
    <span
      v-if="!compact"
      class="hotspot-count__word"
    >connected</span>
  </button>
</template>

<script lang="ts">
import Vue from 'vue'
import Component from 'vue-class-component'
import { Prop } from 'vue-property-decorator'
import { hotspotCountTitle, hotspotDeviceCount, hotspotState } from '@/services/hotspot/model'
import { startHotspotPoll } from '@/services/hotspot/poller'
import { scopedPath } from '@/router/printerPagePaths'
import { activeSlug } from '@/services/printer-pages'

/**
 * How many devices are on the printer's hotspot (KAN-4297), whatever route
 * Control reaches the printer by. It runs the shared light poll while it is on
 * screen, and shows nothing when the hotspot is down, nobody is on it, or the
 * printer can't say. It is the small green "3 connected" tab that sits on top of
 * the connection item, bottom-left (KAN-4354), and a button into the hotspot
 * card in Wi-Fi and network settings (KAN-9222).
 */
@Component
export default class HotspotCount extends Vue {
  /** Just the number, for a rail that is only icons. */
  @Prop({ type: Boolean, default: false }) readonly compact!: boolean

  private stop: (() => void) | null = null

  mounted () {
    this.stop = startHotspotPoll()
  }

  beforeDestroy () {
    this.stop?.()
    this.stop = null
  }

  get count (): number | null {
    return hotspotDeviceCount(hotspotState.stations)
  }

  get title (): string {
    return hotspotCountTitle(this.count ?? 0)
  }

  /** The count is a way in (KAN-9222): Wi-Fi and network settings, at the Hotspot card and its devices. */
  async openHotspot () {
    const to = `${scopedPath('/wifi', activeSlug())}#hotspot`
    if (this.$route.fullPath === to || this.$route.path === scopedPath('/wifi', activeSlug())) {
      document.getElementById('hotspot')?.scrollIntoView({ behavior: 'smooth' })
      return
    }
    await this.$router.push(to).catch(() => undefined)
  }
}
</script>

<style lang="scss" scoped>
  .hotspot-count {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 10px;
    border: 0;
    border-radius: 10px 10px 0 0;
    background: color-mix(in srgb, var(--m3d-success) 22%, var(--m3d-surface-2));
    color: var(--m3d-success);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid var(--m3d-accent);
      outline-offset: 2px;
    }
  }

  .hotspot-count__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentcolor;
  }
</style>
