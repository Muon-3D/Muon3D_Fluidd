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
    :content-class="entry ? 'menu-with-stop' : ''"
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
        v-on="openerListeners(on)"
      >
        <frame-icon name="more" />
      </button>
    </template>
    <!-- No padding above the stop: a press on the edge beside it must not close the menu with nothing sent. -->
    <v-list
      dense
      :class="{ 'pt-0': !!entry, 'pb-0': !actions.length }"
      @click.capture.native="guard"
      @pointerdown.capture.native="press"
    >
      <template v-if="entry && entry.section !== 'foreign'">
        <!-- First, never disabled and never asked about: one press sends it (KAN-12956, KAN-13215). -->
        <v-list-item
          v-stop-on-landing
          v-stop-press="aim"
          class="menu-estop"
          :aria-label="`Emergency stop, ${name}`"
          data-action="estop"
          data-tid="menu-estop"
          data-stop-row
          draggable="true"
          @click="enterPress"
          @dragstart.native.stop.prevent
          @mousedown.native.stop.prevent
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
        <no-way-line
          :target="stopTarget"
          :name="name"
          :open="open"
        />
        <v-divider
          v-if="actions.length"
          class="my-2"
        />
      </template>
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
    </v-list>
  </v-menu>
</template>

<script lang="ts">
import { closeOnStop } from '@/components/layout/close-on-stop'
import { stopOnLanding } from '@/directives/stop-on-landing'
import stopPress, { enterPress } from '@/directives/stop-press'
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import NoWayLine from '@/components/layout/NoWayLine.vue'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'
import { cardStopTarget, changedRow, holdPointer, openingPress, pressCardStop, rowMeaning, secondClick, swallowedClick, type OpeningPress } from '@/services/control/card-stop'
import { holdPage } from '@/services/control/pin-menu'
import { dropPressAt, dropSecondPress } from '@/services/control/second-press'

const MENU_PX = 260
const LEAST_PX = 140

@Component({ components: { FrameIcon, NoWayLine }, directives: { stopOnLanding, stopPress } })
export default class TileActions extends Vue {
  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: Array, required: true }) readonly actions!: CardAction[]

  /** The printer this menu is of. With it the menu ends in "Emergency stop", for that printer. */
  @Prop({ type: Object, default: null }) readonly entry!: DirectoryEntry | null

  @Prop({ type: String, default: 'tile__menu' }) readonly buttonClass!: string

  /** The button's name, where "Options for" is taken by another menu of the same printer. */
  @Prop({ type: String, default: '' }) readonly label!: string

  /** Who the menu's stop is for, as a press would take it now: for the line beside it. */
  stopTarget () {
    return cardStopTarget(this.entry!, this.name, this.$store)
  }

  opened: OpeningPress = null

  open = false

  /** Told of a press on this menu's stop: the menu closes a moment after the last one (close-on-stop.ts). */
  holdOpen: () => void = () => {}

  created () { this.holdOpen = closeOnStop(() => this.open, () => { this.open = false }) }

  /**
   * With the stop in it the menu stands beside the three dots, never over them (KAN-13215): short of room below it
   * moves up, and the stop would lie under the press that opened it. Its width is fixed, so where it stands does not
   * depend on how wide its words came out when it was measured.
   */
  aside = 0

  width = 0

  toRight = false

  hold = holdPointer

  /** The row the finger went down on, as it read then. */
  pressed = ''

  press (event: PointerEvent) {
    this.pressed = rowMeaning(event.target)
  }

  /** The menu's own listeners on the opener, with its click through onOpener. */
  openerListeners (on: Record<string, (event: MouseEvent) => void>): Record<string, (event: MouseEvent) => void> {
    return { ...on, click: (event: MouseEvent) => this.onOpener(event, on.click) }
  }

  onOpener (event: MouseEvent, toggle?: (event: MouseEvent) => void) {
    event.stopPropagation()
    // The second click of a double click leaves the menu as it is.
    if (this.open && secondClick(event, this.opened)) return
    this.measure(event)
    if (!this.open && this.entry) dropSecondPress(this.opened, event.currentTarget as HTMLElement, () => this.open, () => { this.open = false })
    toggle?.(event)
  }

  /**
   * While a menu with the stop is open the page keeps its length and place: a list that is read again, or a row that
   * goes, would otherwise move the page, and the menu with it, under a finger on its way to the stop. Held before the
   * menu is laid out, so that nothing of the page changes by it. Another width is another place for everything: the menu
   * closes then, as a card's does.
   */
  @Watch('open')
  onOpen (open: boolean) {
    this.releasePage()
    window.removeEventListener('resize', this.onResize)
    if (!open || !this.entry) return
    this.release = holdPage()
    this.openedIn = window.innerWidth
    window.addEventListener('resize', this.onResize)
  }

  /** The window's width as the menu opened. */
  openedIn = 0

  onResize () {
    if (window.innerWidth !== this.openedIn) this.open = false
  }

  /** Lets the page be as long as its content again. */
  release: (() => void) | null = null

  releasePage () {
    this.release?.()
    this.release = null
  }

  beforeDestroy () {
    this.releasePage()
    window.removeEventListener('resize', this.onResize)
  }

  measure (event: MouseEvent) {
    this.opened = openingPress(event)
    const dots = (event.currentTarget as HTMLElement | null)?.getBoundingClientRect()
    if (!this.entry || !dots) return
    // Clear of every other three dots: beside those of this column, whose lists are not all as wide, and short of any that
    // stand elsewhere, as the Printing now card's do. A second press meant for another printer's must never find this
    // one's stop there.
    const all = Array.from(document.querySelectorAll('.printer-more'), el => el.getBoundingClientRect()).filter(r => r.width)
    const column = all.filter(r => Math.abs(r.left - dots.left) < dots.width)
    const left = Math.min(dots.left, ...column.map(r => r.left))
    const right = Math.max(dots.right, ...column.map(r => r.right))
    const edge = document.documentElement.clientWidth || window.innerWidth
    // What is left beside the column on each side, with an 8 px gap to any dots and 12 px to the window.
    const room = (others: DOMRect[]) => ({
      onLeft: left - 8 - Math.max(12, ...others.filter(r => r.right <= left).map(r => r.right + 8)),
      onRight: Math.min(edge - 12, ...others.filter(r => r.left >= right).map(r => r.left - 8)) - right - 8
    })
    let { onLeft, onRight } = room(all)
    // Too little to read a name in: the window alone counts.
    if (Math.max(onLeft, onRight) < LEAST_PX) ({ onLeft, onRight } = room([]))
    this.toRight = onLeft < MENU_PX && onRight > onLeft
    this.width = Math.max(0, Math.min(MENU_PX, this.toRight ? onRight : onLeft))
    this.aside = 8 + (this.toRight ? right - dots.left : dots.right - left)
  }

  /** Before any entry hears it: the second click of a double click does nothing, and the menu stays open. */
  guard (event: MouseEvent) {
    const changed = changedRow(event, this.pressed)
    this.pressed = ''
    if (!changed && !swallowedClick(event, this.opened)) return
    event.stopPropagation()
    event.preventDefault()
  }

  /** The menu closes only as an entry is taken: no press beside one closes it with nothing done. */
  choose (id: string) {
    this.open = false
    this.$emit('action', id)
  }

  /**
   * The printer the entry names as it is pressed, whatever the list does before that press is over (stop-press.ts). The
   * menu stays for a second press, and closes a moment after the last one.
   */
  aim (event: Event) {
    const { entry, name } = this
    if (!entry) return null
    const row = (event.currentTarget as HTMLElement).getBoundingClientRect()
    return Object.assign(() => {
      try {
        const sent = pressCardStop(entry, name, this.$store)
        // Closed by hand right away, a hurried second press opens nothing that lay under it.
        dropPressAt(row)
        return sent
      } finally {
        this.holdOpen()
      }
    }, { printer: name })
  }

  enterPress = enterPress
}
</script>

<style lang="scss">
  // The way to the stop: never squeezed, and finger-sized on a touch screen (KAN-12956).
  // Never taller than the window: Vuetify then puts all of it on the screen, wherever the page is scrolled, and a longer
  // list scrolls inside it, under its first entry.
  .v-menu__content.menu-with-stop {
    max-height: calc(100vh - 24px);
    max-height: calc(100dvh - 24px);
  }

  // Closing, only its stop takes a press, for as long as it is seen (KAN-14664). Another printer's menu may be opening in
  // the same place: the closing one goes under it, whichever was made first (both are at 10001, set inline).
  .v-menu__content.menu-with-stop.fade-transition-leave-active {
    z-index: 10000 !important;
    // Only the fade takes time: the layer changes at once, or it would lie on top for half of it.
    transition-property: opacity !important;
    pointer-events: none;

    .menu-estop { pointer-events: auto; }
  }

  .v-application .v-list-item.menu-estop {
    position: sticky;
    z-index: 1;
    top: 0;
  }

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
