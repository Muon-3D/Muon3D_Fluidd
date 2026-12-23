<template>
  <span class="stop-menu">
    <v-menu
      left
      offset-y
      @input="onMenu"
    >
      <template #activator="{ on, attrs }">
        <button
          type="button"
          class="stop-menu__button"
          :aria-label="label"
          title="More actions"
          data-tid="estop-menu"
          v-bind="attrs"
          v-on="on"
          @mousedown.prevent
        >
          <frame-icon name="more" />
        </button>
      </template>
      <v-list dense>
        <!-- First, red, never disabled and never asked about (KAN-13126). -->
        <v-list-item
          class="stop-menu__stop"
          data-tid="estop"
          @click="$emit('stop')"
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

/**
 * The three-dot menu that holds the emergency stop where one printer is shown: its pages' top bar, and the screen that
 * says this browser has no access (KAN-13126). No STOP button outside a menu anywhere. Nothing here waits for anything
 * to load, and no connection, role or setting changes it.
 */
@Component({ components: { FrameIcon } })
export default class StopMenu extends Vue {
  /** The printer's name, asked as the menu opens: it may have been learned since. */
  @Prop({ type: Function, default: () => '' }) readonly nameOf!: () => string

  name = ''

  get words (): string {
    return this.name ? `Emergency stop, ${this.name}` : 'Emergency stop'
  }

  get label (): string {
    return 'More actions'
  }

  onMenu (open: boolean) {
    if (open) this.name = this.nameOf()
  }

  created () {
    this.name = this.nameOf()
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
