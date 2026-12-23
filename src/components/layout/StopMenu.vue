<template>
  <span class="stop-menu">
    <!-- Above the panels, the dialogs and the notice of the last stop (10000): nothing lies over the entry. -->
    <v-menu
      v-model="open"
      left
      offset-y
      z-index="10001"
      :close-on-content-click="false"
    >
      <template #activator="{ on, attrs }">
        <button
          type="button"
          class="stop-menu__button"
          aria-label="More actions"
          title="More actions"
          data-tid="estop-menu"
          data-stop-menu
          v-bind="attrs"
          v-on="on"
          @mousedown.prevent
          @click="onOpener"
        >
          <frame-icon name="more" />
        </button>
      </template>
      <!-- No padding: the whole menu is the entry, so no press beside it closes it with nothing sent. -->
      <v-list
        dense
        class="py-0"
        @click.capture.native="guard"
      >
        <!-- First, red, never disabled and never asked about (KAN-13126). -->
        <v-list-item
          class="stop-menu__stop"
          data-tid="estop"
          @click="press"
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
import { Component, Prop, Vue } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import { openingPress, secondClick, type OpeningPress } from '@/services/control/card-stop'

/**
 * The three-dot menu that holds the emergency stop on the screen that says this browser has no access (KAN-13126).
 * A printer's own pages have HeaderStop instead. Nothing here waits for anything to load.
 */
@Component({ components: { FrameIcon } })
export default class StopMenu extends Vue {
  /** The printer's name, asked as the menu opens: it may have been learned since. */
  @Prop({ type: Function, default: () => '' }) readonly nameOf!: () => string

  open = false

  opened: OpeningPress = null

  onOpener (event: MouseEvent) {
    this.opened = openingPress(event)
  }

  /** Where the menu lies over its own button, the second half of the opening double tap does nothing (KAN-13215). */
  guard (event: MouseEvent) {
    if (!secondClick(event, this.opened)) return
    event.stopPropagation()
    event.preventDefault()
  }

  /** The menu closes only as the stop goes: no press beside the entry closes it with nothing sent. */
  press () {
    this.open = false
    this.$emit('stop')
  }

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
