<template>
  <span class="stop-menu">
    <!-- Above the panels, the dialogs and the notice of the last stop (10000): nothing lies over the entry. -->
    <v-menu
      v-model="open"
      left
      offset-y
      :nudge-left="BESIDE"
      z-index="10001"
      transition="fade-transition"
      :close-on-content-click="false"
    >
      <template #activator="{ on, attrs }">
        <button
          v-stop-on-landing.opener
          type="button"
          class="stop-menu__button"
          :class="{ 'app-header__estop--point': point }"
          aria-label="More actions"
          title="More actions"
          data-tid="estop-menu"
          data-stop-menu
          v-bind="attrs"
          v-on="openerListeners(on)"
          @mousedown.prevent
        >
          <frame-icon name="more" />
        </button>
      </template>
      <!-- No padding: the whole menu is the entry, so no press beside it closes it with nothing sent. -->
      <v-list
        dense
        class="py-0"
      >
        <!-- First, red, never disabled and never asked about (KAN-13126). -->
        <v-list-item
          v-stop-on-landing
          v-stop-press="aimStop"
          class="stop-menu__stop"
          :aria-label="words"
          data-tid="estop"
          data-stop-row
          @click="enterPress"
          @mousedown.native.prevent
        >
          <v-list-item-icon class="mr-3">
            <frame-icon
              name="estop"
              small
            />
          </v-list-item-icon>
          <v-list-item-content>
            <v-list-item-title class="stop-menu__title">
              {{ words }}
            </v-list-item-title>
          </v-list-item-content>
        </v-list-item>
      </v-list>
    </v-menu>
  </span>
</template>

<script lang="ts">
import { closeOnStop } from '@/components/layout/close-on-stop'
import { stopOnLanding } from '@/directives/stop-on-landing'
import stopPress, { enterPress, type Shot } from '@/directives/stop-press'
import { Component, Prop, Vue } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import { BESIDE_DOTS_PX, openingPress } from '@/services/control/card-stop'
import { dropSecondPress } from '@/services/control/second-press'

/**
 * The three-dot menu that holds the emergency stop on the screen that says this browser has no access (KAN-13126).
 * A printer's own pages have HeaderStop instead. Nothing here waits for anything to load.
 */
@Component({ components: { FrameIcon }, directives: { stopOnLanding, stopPress } })
export default class StopMenu extends Vue {
  /** The printer's name, asked as the menu opens: it may have been learned since. */
  @Prop({ type: Function, default: () => '' }) readonly nameOf!: () => string

  /** The send for the printer of this moment, taken as the entry is pressed (stop-press.ts). */
  @Prop({ type: Function, required: true }) readonly aim!: () => Shot

  /** Pointed at for a moment, when a press elsewhere could not stop anything (KAN-13515): the way to the stop here. */
  @Prop({ type: Boolean, default: false }) readonly point!: boolean

  open = false

  /** Told of a press on the stop: the menu closes a moment after the last one (close-on-stop.ts). */
  holdOpen: () => void = () => {}

  created () { this.holdOpen = closeOnStop(() => this.open, () => { this.open = false }) }

  /** The menu opens beside its button, not over it: the stop is never under the press that opened it (KAN-13215). */
  readonly BESIDE = BESIDE_DOTS_PX

  /** The menu closes only after the stop has gone: no press beside the entry closes it with nothing sent. */
  aimStop () {
    const send = this.aim()
    return Object.assign(() => {
      try {
        return send()
      } finally {
        this.holdOpen()
      }
    }, { printer: send.printer })
  }

  openerListeners (on: Record<string, (event: MouseEvent) => void>): Record<string, (event: MouseEvent) => void> {
    return { ...on, click: event => this.opener(event, on.click) }
  }

  /** The second click of a double click leaves the menu open, as on a card. */
  opener (event: MouseEvent, toggle?: (event: MouseEvent) => void) {
    if (!this.open) dropSecondPress(openingPress(event), event.currentTarget as HTMLElement, () => this.open)
    toggle?.(event)
  }

  enterPress = enterPress

  /** Read while the menu is open, so that it names the printer a press goes to now. */
  get words (): string {
    const name = this.open && this.$route?.fullPath !== undefined ? this.nameOf() : ''
    return name ? `Emergency stop, ${name}` : 'Emergency stop'
  }
}
</script>

<style lang="scss">
  .stop-menu { display: inline-flex; flex: none; }

  .stop-menu__button {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: var(--m3d-radius-pill);
    color: var(--m3d-text);
    // Its press shows at once: nothing of it eases in.
    transition-property: background-color;

    &:hover { background: var(--m3d-hover); }
    &:focus-visible { outline: 3px solid var(--m3d-focus-ring); outline-offset: 2px; }
  }

  // Not scoped: the menu is drawn outside the bar. !important: Vuetify's theme and dense rules out-rank one class.
  .v-application .v-list-item.stop-menu__stop {
    min-height: 44px !important;
    background: var(--m3d-estop, #e0241f);
    color: #fff !important;
    font-weight: 700;

    .stop-menu__title { white-space: normal; }

    .v-list-item__title,
    .v-list-item__icon,
    .frame-icon { color: #fff !important; }
  }
</style>
