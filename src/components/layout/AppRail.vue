<template>
  <v-navigation-drawer
    app
    permanent
    clipped
    class="app-rail"
    :class="{ 'app-rail--compact': compact }"
    :width="compact ? $globals.RAIL_WIDTH_COMPACT : $globals.RAIL_WIDTH"
    color="transparent"
  >
    <nav
      class="app-rail__body"
      aria-label="Pages"
    >
      <app-rail-link
        to="/"
        icon="printers"
        label="All printers"
        :keys="keysFor(allPrintersKey)"
        :compact="compact"
        data-tid="rail-all-printers"
      />

      <div class="app-rail__rule" />

      <template v-for="section in mainSections">
        <app-rail-link
          :key="section.id"
          :to="sectionTo(section)"
          :icon="section.icon"
          :label="section.label"
          :keys="keysFor(section.key)"
          :active="currentSection === section"
          :compact="compact"
          :data-tid="`rail-${section.id}`"
        />
        <app-rail-link
          v-if="section.id === 'control' && designTo"
          :key="`${section.id}-design`"
          :href="designTo"
          icon="design"
          label="Design"
          :compact="compact"
          data-tid="rail-design"
        />
      </template>

      <div
        v-if="toolSections.length"
        class="app-rail__tools"
        role="group"
        aria-label="Tools"
      >
        <div
          v-if="!compact"
          class="app-rail__label"
        >
          Tools
        </div>
        <div
          v-else
          class="app-rail__rule"
        />
        <app-rail-link
          v-for="section in toolSections"
          :key="section.id"
          :to="sectionTo(section)"
          :icon="section.icon"
          :label="section.label"
          :keys="keysFor(section.key)"
          :active="currentSection === section"
          :compact="compact"
          :data-tid="`rail-${section.id}`"
        />
      </div>

      <p
        v-if="sectionContext.foreign"
        class="app-rail__foreign-note"
      >
        The printer's own screen does the rest.
      </p>

      <div class="app-rail__spacer" />

      <div
        v-if="!pageWaiting"
        class="app-rail__net"
      >
        <hotspot-count
          class="app-rail__hotspot"
          :compact="compact"
        />
        <network-quick-menu
          :title="routeTitle"
          :detail="routeDetail"
          :remote="remote"
          :icon="routeIcon"
          :compact="compact"
        >
          <span class="app-rail__route">
            <span class="app-rail__route-title">
              <frame-icon
                :name="routeIcon"
                data-tid="route-icon"
                :data-route-icon="routeIcon"
                small
                :class="[remote ? 'app-rail__route-icon--remote' : 'app-rail__route-icon', { 'app-rail__route-icon--dim': routeIconDim }]"
              />
              <span
                v-if="!compact"
                class="app-rail__route-name"
              >{{ routeTitle }}</span>
              <frame-icon
                v-if="!compact"
                name="chevronUp"
                small
                class="app-rail__route-more"
              />
            </span>
            <span
              v-if="!compact && wifiLine"
              class="app-rail__route-detail"
              data-tid="rail-wifi"
            ><frame-icon
              :name="wifiLine.icon"
              small
              :data-wifi-icon="wifiLine.icon"
            />{{ wifiLine.text }}</span>
          </span>
        </network-quick-menu>
      </div>
    </nav>
  </v-navigation-drawer>
</template>

<script lang="ts">
import { Component, Mixins } from 'vue-property-decorator'
import FrameMixin from '@/mixins/frame'
import BrowserMixin from '@/mixins/browser'
import { ALL_PRINTERS_KEY, type Section } from '@/router/printerSections'
import { cloudState } from '@/services/muon-cloud/state'
import { pageWaitsFor } from '@/router/printerSlugSource'
import { remoteRouteIcon } from '@/services/muon-ble/link'
import { networkRouteIcon, networkRouteLabel } from '@/services/hotspot/model'
import { NOT_CONNECTED, routeLabel } from '@/services/connection/route-label'
import { isActiveSlug } from '@/services/printer-pages'
import { railWifiLine, wifiCurrentState, type RailWifiLine } from '@/services/wifi/current'
import { startWifiCurrentPoll } from '@/services/wifi/current-poller'
import { probeSlicer } from '@/services/slicer-bridge/slicerUrl'
import AppRailLink from './AppRailLink.vue'
import NetworkQuickMenu from './NetworkQuickMenu.vue'
import HotspotCount from './HotspotCount.vue'

/**
 * The pages of the printer you're on, named, with their keys. Console and
 * Files sit under Tools for everyone. At the bottom, how this
 * browser reaches the printer, which opens to its Wi-Fi and hotspot
 * (NetworkQuickMenu). Below the lg breakpoint it keeps the icons.
 */
@Component({ components: { AppRailLink, NetworkQuickMenu, HotspotCount } })
export default class AppRail extends Mixins(FrameMixin, BrowserMixin) {
  allPrintersKey = ALL_PRINTERS_KEY

  created () {
    probeSlicer()
  }

  get compact (): boolean {
    return this.$vuetify.breakpoint.mdAndDown
  }

  get mainSections (): Section[] {
    return this.sections.filter(s => s.group !== 'tools')
  }

  get toolSections (): Section[] {
    return this.sections.filter(s => s.group === 'tools')
  }

  get enableKeyboardShortcuts (): boolean {
    return this.$store.state.config.uiSettings.general.enableKeyboardShortcuts
  }

  keysFor (key: string): string | undefined {
    return this.enableKeyboardShortcuts ? `G ${key.toUpperCase()}` : undefined
  }

  /**
   * The corner says how the open printer is reached and what network it is on. On the page of another one it would read
   * as that page's printer being connected, so it is not shown there (KAN-13817).
   */
  get pageWaiting (): boolean {
    return !!pageWaitsFor(this.$route)
  }

  /** Through Muon3D's service, rather than straight to the printer. */
  get remote (): boolean {
    return !!cloudState.activePrinterId
  }

  /** The transport's own icon: Bluetooth while that is the route, the cloud through Muon3D, the LAN on this network — Wi-Fi only through the printer's own hotspot (KAN-7833, KAN-9221). */
  get routeIcon (): 'bluetooth' | 'cloud' | 'wifi' | 'lan' {
    return this.remote ? remoteRouteIcon(cloudState.activePrinterId) : networkRouteIcon()
  }

  /** The shared current-network poll (KAN-9221), running while the rail is up. */
  private stopWifiPoll: (() => void) | null = null

  mounted () {
    this.stopWifiPoll = startWifiCurrentPoll()
  }

  beforeDestroy () {
    this.stopWifiPoll?.()
    this.stopWifiPoll = null
  }

  /** Under the route: the printer's Wi-Fi network, or nothing when it is not known (KAN-9221). */
  get wifiLine (): RailWifiLine | null {
    // Reading both fields makes the line follow the shared poll.
    const { ssid, known } = wifiCurrentState
    return railWifiLine(this.remote, { ssid, known })
  }

  get routeTitle (): string {
    // A printer of another make has its own connection, and its own words (its page says how it is reached).
    if (this.sectionContext.foreign) return networkRouteLabel()
    const slug = this.$route.params.printer
    return routeLabel(this.$store.state, this.remote, !!slug && !isActiveSlug(slug))
  }

  get routeIconDim (): boolean {
    return this.routeTitle === NOT_CONNECTED
  }

  /** What the quick menu's head and a compact rail's title say under the route. The printer's address lives in Networking information (KAN-9221). */
  get routeDetail (): string {
    if (this.remote) return 'Some settings are locked away from home'
    return this.wifiLine?.text ?? ''
  }
}
</script>

<style lang="scss" scoped>
  .app-rail {
    border-right: 1px solid var(--m3d-border);

    :deep(.v-navigation-drawer__border) {
      display: none;
    }

    :deep(.v-navigation-drawer__content) {
      overflow-y: auto;
      overflow-x: hidden;
    }
  }

  .app-rail__body {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-height: 100%;
    padding: 16px 12px;
  }

  .app-rail--compact .app-rail__body {
    padding: 16px 10px;
  }

  .app-rail__rule {
    height: 1px;
    margin: 10px 8px;
    background: var(--m3d-border);
  }

  .app-rail__label {
    padding: 18px 12px 6px;
    color: var(--m3d-text-subtle);
    font-family: var(--m3d-font-mono);
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .app-rail__tools {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .app-rail__spacer {
    flex: 1 1 auto;
    min-height: 16px;
  }

  .app-rail__foreign-note {
    margin: 12px 8px;
    color: var(--m3d-text-muted);
    font-size: 12px;
  }

  .app-rail__net {
    display: flex;
    flex-direction: column;
    // The tab sits flush on the item's left edge, so that corner is square.
    &:has(.app-rail__hotspot) .app-rail__route {
      border-top-left-radius: 0;
    }
  }

  .app-rail__hotspot {
    align-self: flex-start;
  }

  .app-rail__route {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--m3d-surface-2);
    transition: background var(--m3d-duration-base, 0.15s) var(--m3d-ease, ease);

    &:hover {
      background: var(--m3d-hover);
    }
  }

  .app-rail__route-more {
    margin-left: auto;
    color: var(--m3d-text-subtle);
  }

  .app-rail--compact .app-rail__route {
    align-items: center;
    padding: 12px 0;
  }

  .app-rail__route-title {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--m3d-text);
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
  }

  // "Connected on your network, without encryption" is a sentence: it wraps, and the short labels stay on one line.
  .app-rail__route-name {
    min-width: 0;
    line-height: 1.3;
    white-space: normal;
  }

  .app-rail__route-icon {
    color: var(--m3d-success);
  }

  .app-rail__route-icon--remote {
    color: var(--m3d-accent);
  }

  // Never the green of a connection while there is none (KAN-13413).
  .app-rail__route-icon--dim {
    color: var(--m3d-text-subtle);
  }

  .app-rail__route-detail {
    display: flex;
    align-items: center;
    gap: 6px;
    overflow: hidden;
    color: var(--m3d-text-subtle);
    font-family: var(--m3d-font-mono);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
