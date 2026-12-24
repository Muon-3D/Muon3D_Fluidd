<template>
  <v-menu
    v-model="open"
    :left="!toRight"
    :right="toRight"
    offset-y
    :nudge-left="toRight ? 0 : aside"
    :nudge-right="toRight ? aside : 0"
    :min-width="width || undefined"
    :max-width="width || 'auto'"
    z-index="10001"
    :transition="entry ? 'fade-transition' : 'v-menu-transition'"
    :close-on-content-click="false"
  >
    <template #activator="{ on, attrs }">
      <button
        v-stop-on-landing.opener="!!entry"
        type="button"
        :class="[buttonClass, 'printer-more']"
        :aria-label="label || `Options for ${name}`"
        v-bind="attrs"
        @click.stop="onOpener"
        v-on="on"
      >
        <frame-icon name="more" />
      </button>
    </template>
    <!-- No padding below: a press on the edge beside Emergency stop must not close the menu with nothing sent. -->
    <v-list
      dense
      class="pb-0"
      :class="{ 'pt-0': !actions.length }"
      @click.capture.native="guard"
    >
      <v-list-item
        v-for="a in actions"
        :key="a.id"
        :disabled="a.disabled"
        :data-action="a.id"
        @click="choose(a.id)"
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
          v-stop-on-landing
          class="menu-estop"
          data-action="estop"
          data-tid="menu-estop"
          draggable="true"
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
            <v-list-item-title class="menu-estop__title">
              Emergency stop, {{ name }}
            </v-list-item-title>
          </v-list-item-content>
        </v-list-item>
      </template>
    </v-list>
  </v-menu>
</template>

<script lang="ts">
import { stopOnLanding } from '@/directives/stop-on-landing'
import { Component, Prop, Vue } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'
import { holdPointer, openingPress, pressCardStop, swallowedClick, type OpeningPress } from '@/services/control/card-stop'

const MENU_PX = 260

@Component({ components: { FrameIcon }, directives: { stopOnLanding } })
export default class TileActions extends Vue {
  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: Array, required: true }) readonly actions!: CardAction[]

  /** The printer this menu is of. With it the menu ends in "Emergency stop", for that printer. */
  @Prop({ type: Object, default: null }) readonly entry!: DirectoryEntry | null

  @Prop({ type: String, default: 'tile__menu' }) readonly buttonClass!: string

  /** The button's name, where "Options for" is taken by another menu of the same printer. */
  @Prop({ type: String, default: '' }) readonly label!: string

  opened: OpeningPress = null

  open = false

  /**
   * With the stop in it the menu stands beside the three dots, never over them (KAN-13215): short of room below it
   * moves up, and the stop would lie under the press that opened it. Its width is fixed, so where it stands does not
   * depend on how wide its words came out when it was measured.
   */
  aside = 0

  width = 0

  toRight = false

  hold = holdPointer

  onOpener (event: MouseEvent) {
    this.opened = openingPress(event)
    const dots = (event.currentTarget as HTMLElement | null)?.getBoundingClientRect()
    if (!this.entry || !dots) return
    // What is left beside the button on each side, past an 8 px gap and a 12 px margin.
    const onLeft = dots.left - 20
    const onRight = (document.documentElement.clientWidth || window.innerWidth) - dots.right - 20
    this.toRight = onLeft < MENU_PX && onRight > onLeft
    this.width = Math.max(0, Math.min(MENU_PX, this.toRight ? onRight : onLeft))
    this.aside = dots.width + 8
  }

  /** Before any entry hears it: the second click of a double click does nothing, and the menu stays open. */
  guard (event: MouseEvent) {
    if (!swallowedClick(event, this.opened)) return
    event.stopPropagation()
    event.preventDefault()
  }

  /** The menu closes only as an entry is taken: no press beside one closes it with nothing done. */
  choose (id: string) {
    this.open = false
    this.$emit('action', id)
  }

  stop () {
    this.open = false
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

    // The printer's name is read whole.
    .menu-estop__title { white-space: normal; }

    .v-list-item__title,
    .v-list-item__icon,
    .frame-icon { color: #fff !important; }
  }
</style>
