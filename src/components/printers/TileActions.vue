<template>
  <v-menu
    left
    offset-y
    @input="onMenu"
  >
    <template #activator="{ on, attrs }">
      <button
        type="button"
        :class="[buttonClass, 'printer-more']"
        :aria-label="label || `Options for ${name}`"
        v-bind="attrs"
        @click.stop
        v-on="on"
      >
        <frame-icon name="more" />
      </button>
    </template>
    <v-list dense>
      <v-list-item
        v-for="a in actions"
        :key="a.id"
        :disabled="a.disabled"
        :data-action="a.id"
        @click="$emit('action', a.id)"
      >
        <v-list-item-icon class="mr-3">
          <v-icon
            small
            :color="a.danger ? 'error' : undefined"
          >
            {{ a.icon }}
          </v-icon>
        </v-list-item-icon>
        <v-list-item-content>
          <v-list-item-title :class="{ 'error--text': a.danger }">
            {{ a.label }}
          </v-list-item-title>
          <v-list-item-subtitle v-if="a.hint">
            {{ a.hint }}
          </v-list-item-subtitle>
        </v-list-item-content>
      </v-list-item>
      <template v-if="entry && entry.section !== 'foreign'">
        <v-divider v-if="actions.length" />
        <!-- Never disabled and never asked about: one press sends it (KAN-12956). -->
        <v-list-item
          class="menu-estop"
          data-action="estop"
          data-tid="menu-estop"
          draggable="true"
          :aria-label="`Emergency stop ${name}`"
          @click="stop"
          @dragstart.native.stop.prevent
          @mousedown.native.stop
          @pointerdown.native="hold"
        >
          <v-list-item-icon class="mr-3">
            <frame-icon
              name="estop"
              small
            />
          </v-list-item-icon>
          <v-list-item-content>
            <v-list-item-title>Emergency stop</v-list-item-title>
          </v-list-item-content>
        </v-list-item>
      </template>
    </v-list>
  </v-menu>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'
import { holdPointer, pressCardStop, pressedTooSoon } from '@/services/control/card-stop'

@Component({ components: { FrameIcon } })
export default class TileActions extends Vue {
  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: Array, required: true }) readonly actions!: CardAction[]

  /** The printer this menu is of. With it the menu ends in "Emergency stop", for that printer. */
  @Prop({ type: Object, default: null }) readonly entry!: DirectoryEntry | null

  @Prop({ type: String, default: 'tile__menu' }) readonly buttonClass!: string

  /** The button's name, where "Options for" is taken by another menu of the same printer. */
  @Prop({ type: String, default: '' }) readonly label!: string

  openedAt = 0

  hold = holdPointer

  onMenu (open: boolean) {
    if (open) this.openedAt = Date.now()
  }

  stop (event?: MouseEvent) {
    // Too soon: the menu stays open, so nothing seems sent that was not.
    if (pressedTooSoon(event, this.openedAt)) return event!.stopPropagation()
    if (this.entry) return pressCardStop(this.entry, this.name, this.$store)
  }
}
</script>

<style lang="scss">
  // The way to the stop: never squeezed, and finger-sized on a touch screen (KAN-12956).
  .v-application .printer-more { flex: none; }

  @media (max-width: 599px), (pointer: coarse) {
    .v-application .printer-more {
      min-width: 44px !important;
      min-height: 44px !important;
    }
  }

  // Red, and apart from the rest of the menu. Not scoped: the menu is drawn outside the card.
  // !important: Vuetify's theme and dense rules use it, or out-rank a single class.
  .v-application .v-list-item.menu-estop {
    min-height: 44px !important;
    background: var(--m3d-estop, #e0241f);
    color: #fff !important;
    font-weight: 700;

    .v-list-item__title,
    .v-list-item__icon,
    .frame-icon { color: #fff !important; }
  }
</style>
