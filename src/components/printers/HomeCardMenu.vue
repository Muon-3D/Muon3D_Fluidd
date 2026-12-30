<template>
  <!-- Stays in the card. The menu is measured in it and then drawn above everything else on the page (onValue). -->
  <div class="home-card-menu-place">
    <div
      v-if="value"
      ref="menu"
      class="home-card-menu"
      :class="{ 'home-card-menu--aside': aside }"
    >
      <div
        v-for="panel in panels"
        :id="panel.id"
        :key="String(panel.connection)"
        class="v-menu__content menuable__content__active home-card-menu__panel"
        :class="{ 'home-card-menu__flyout': panel.flyout, 'home-card-menu__flyout--left': panel.flyout && flyoutLeft }"
        :style="panel.flyout ? { top: flyoutTop + 'px', maxWidth: flyoutMaxWidth } : undefined"
        :tabindex="panel.connection ? -1 : undefined"
        :role="panel.connection ? 'group' : 'menu'"
        :aria-label="text(panel.connection ? 'connection_actions' : 'printer_actions', { name })"
        :data-tid="panel.connection ? 'card-connection-menu' : 'card-menu'"
        @pointerenter="panel.connection && cancelHoverClose()"
        @pointerleave="panel.connection && leaveConnection()"
        @keydown.stop="onKey($event, panel.connection)"
      >
        <connection-submenu
          v-if="panel.connection && facts"
          :name="name"
          :facts="facts"
          :shared-by="context.ownerName"
          @action="onConnectionAction"
          @prefer="$emit('prefer', $event)"
        />
        <button
          v-if="panel.connection && context.canAsk"
          type="button"
          class="v-list-item home-card-menu__item home-card-menu__label"
          @click="askForAccess"
        >
          {{ text('ask') }}
        </button>
        <div
          v-if="!panel.connection"
          class="v-list"
          @click.capture="guard"
          @pointerdown.capture="press"
        >
          <template v-for="(row, index) in panel.rows">
            <div
              v-if="row.id === 'separator'"
              :key="`separator-${index}`"
              class="home-card-menu__divider"
              role="separator"
            />
            <div
              v-else
              :key="row.id"
              :class="{ 'home-card-menu__first': row.id === 'estop' }"
              role="none"
            >
              <button
                type="button"
                v-stop-on-landing="row.id === 'estop'"
                v-stop-press="row.id === 'estop' ? aim : null"
                role="menuitem"
                :tabindex="index === 0 ? 0 : -1"
                class="v-list-item home-card-menu__item"
                :class="{ 'home-card-menu__item--open': row.id === 'open', 'home-card-menu__item--danger': row.danger, 'home-card-menu__item--estop': row.id === 'estop', 'v-list-item--disabled': row.disabled }"
                :data-action="row.id"
                :data-stop-row="row.id === 'estop' ? '' : undefined"
                :data-tid="`card-menu-${row.id}`"
                :aria-label="locked(row) ? text('account_needed', { action: label(row) }) : label(row)"
                :aria-disabled="row.disabled ? 'true' : undefined"
                :aria-describedby="description(row) ? `${panel.id}-${row.id}-note` : undefined"
                :aria-expanded="row.id === 'connection' ? (connectionOpen ? 'true' : 'false') : undefined"
                :aria-controls="row.id === 'connection' && connectionOpen ? connectionMenuId : undefined"
                :aria-keyshortcuts="shortcut(row)"
                :draggable="row.id === 'estop' ? 'true' : undefined"
                @pointerenter="row.id === 'connection' && hoverConnection($event)"
                @pointerleave="row.id === 'connection' && leaveConnection()"
                @dragstart.stop.prevent
                @mousedown.stop="row.id === 'estop' && $event.preventDefault()"
                @pointerdown="row.id === 'estop' && hold($event)"
                @click="row.id !== 'estop' && activate(row)"
              >
                <frame-icon :name="row.icon" />
                <span class="home-card-menu__label">{{ label(row) }}</span>
                <frame-icon
                  v-if="locked(row)"
                  name="lock"
                  class="home-card-menu__lock"
                  data-tid="card-menu-share-lock"
                />
                <span
                  v-if="row.id === 'connection'"
                  class="home-card-menu__chevron"
                  aria-hidden="true"
                >{{ !phone && flyoutLeft ? '‹' : '›' }}</span>
                <kbd
                  v-else-if="row.hint && !row.disabled"
                  class="home-card-menu__hint"
                  aria-hidden="true"
                >{{ row.hint }}</kbd>
              </button>
              <no-way-line
                v-if="row.id === 'estop' && stopTarget"
                :target="stopTarget"
                :name="name"
                :open="true"
              />
              <div
                v-if="description(row)"
                :id="`${panel.id}-${row.id}-note`"
                class="home-card-menu__note"
              >
                {{ description(row) }}
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { closeOnStop } from '@/components/layout/close-on-stop'
import { stopOnLanding } from '@/directives/stop-on-landing'
import stopPress, { type Shot } from '@/directives/stop-press'
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { changedRow, holdPointer, openingPress, rowMeaning, secondClick, swallowedClick, type OpeningPress } from '@/services/control/card-stop'
import { holdPage, pinMenu } from '@/services/control/pin-menu'
import { dropPressAt, dropSecondPress } from '@/services/control/second-press'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import NoWayLine from '@/components/layout/NoWayLine.vue'
import type { StopTarget } from '@/services/control/emergency-stop'
import ConnectionSubmenu from '@/components/connection/ConnectionSubmenu.vue'
import type { ConnRoute, RowActionKind } from '@/components/connection/connection-rows'
import type { ConnectionFacts } from '@/services/muon-cloud/connection-facts'
import { homeCardMenuRows, type HomeCardMenuAction, type HomeCardMenuContext } from './home-card-menu'

let nextMenuId = 0

@Component({ components: { FrameIcon, ConnectionSubmenu, NoWayLine }, directives: { stopOnLanding, stopPress } })
export default class HomeCardMenu extends Vue {
  @Prop({ type: Boolean }) readonly value!: boolean
  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: Object, required: true }) readonly context!: HomeCardMenuContext

  @Prop({ type: Object }) readonly facts?: ConnectionFacts

  /** The send for the card's printer of this moment, taken as Emergency stop is pressed (stop-press.ts). */
  @Prop({ type: Function, required: true }) readonly aimStop!: () => Shot

  /** Who that stop is for now: for the line beside it. */
  @Prop({ type: Function }) readonly stopTarget?: () => StopTarget

  /** The card supplies a native button. This menu manages its click and keyboard events. */
  @Prop() readonly opener?: HTMLButtonElement

  menuId = `home-card-menu-${++nextMenuId}`
  focusLast = false
  connectionOpen = false
  connectionPinned = false
  hoverClose: ReturnType<typeof setTimeout> | null = null

  phone = false
  flyoutLeft = false
  flyoutTop = 0
  flyoutMaxWidth = ''

  get connectionMenuId () {
    return `${this.menuId}-connection`
  }

  get panels () {
    const main = { id: this.menuId, connection: false, flyout: false, rows: homeCardMenuRows(this.context) }
    if (!this.connectionOpen) return [main]
    const connection = {
      id: this.phone ? this.menuId : this.connectionMenuId,
      connection: true,
      flyout: !this.phone,
      rows: []
    }
    return this.phone ? [connection] : [main, connection]
  }

  /** The menu as drawn, wherever that is. */
  drawn (): HTMLElement | undefined {
    return this.$refs.menu as HTMLElement | undefined
  }

  /** Back in its card, where Vue looks for it when it is taken away or drawn again. */
  takeBack () {
    const menu = this.drawn()
    if (menu && menu.parentElement !== this.$el) this.$el.appendChild(menu)
  }

  menuButtons (): HTMLButtonElement[] {
    return Array.from((this.drawn() ?? this.$el).querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
  }

  connectionButtons (): HTMLButtonElement[] {
    return Array.from((this.drawn() ?? this.$el).querySelectorAll<HTMLButtonElement>(
      '[data-tid="card-connection-menu"] button:not([aria-disabled="true"])'
    ))
  }

  askForAccess () {
    this.close()
    this.$emit('ask')
  }

  onConnectionAction (action: { route: ConnRoute, kind: RowActionKind }) {
    if (action.kind !== 'connect' && action.kind !== 'pair') this.close()
    this.$emit('connection-action', action)
  }

  mounted () {
    this.holdOpen = closeOnStop(() => this.value, () => { this.$emit('input', false) })
    this.bindOpener(this.opener)
    this.onValue(this.value)
  }

  /** Told of a press on this menu's stop: the menu closes a moment after the last one (close-on-stop.ts). */
  holdOpen: (after?: () => void) => void = () => {}

  /** Lets the page be as long as its content again. */
  release: (() => void) | null = null

  releasePage () {
    this.release?.()
    this.release = null
  }

  beforeDestroy () {
    this.takeBack()
    this.releasePage()
    this.cancelHoverClose()
    window.removeEventListener('resize', this.onResize)
    this.bindOpener(undefined, this.opener)
    document.removeEventListener('click', this.onOutsideClick)
  }

  onResize () {
    // Turned, or the window made another width: a held menu would stand where its card no longer is.
    if (this.pinnedAt && window.innerWidth !== this.pinnedAt) {
      this.pinnedAt = 0
      return this.close()
    }
    const phone = window.innerWidth < 600
    const layoutChanged = this.phone !== phone
    this.phone = phone
    this.$nextTick(() => {
      if (!this.value) return
      this.positionFlyout()
      if (layoutChanged && this.connectionOpen) this.focusAt(0, true)
    })
  }

  positionFlyout () {
    const menu = this.drawn()
    if (this.phone || !menu) return
    const bounds = menu.getBoundingClientRect()
    const leftSpace = bounds.left - 16
    const rightSpace = window.innerWidth - bounds.right - 16
    this.flyoutLeft = rightSpace < 424 && leftSpace > rightSpace
    this.flyoutMaxWidth = `${this.flyoutLeft ? leftSpace : rightSpace}px`
    const flyout = menu.querySelector<HTMLElement>(`#${this.connectionMenuId}`)
    const trigger = this.connectionButton()
    if (!flyout || !trigger) return
    this.$nextTick(() => this.positionFlyoutVertically(bounds, trigger, flyout))
  }

  positionFlyoutVertically (bounds: DOMRect, trigger: HTMLElement, flyout: HTMLElement) {
    this.flyoutTop = Math.max(8 - bounds.top, Math.min(
      trigger.getBoundingClientRect().top - bounds.top,
      window.innerHeight - bounds.top - flyout.offsetHeight - 8
    ))
  }

  connectionButton () {
    return this.menuButtons().find(button => button.dataset.action === 'connection')
  }

  @Watch('opener')
  bindOpener (opener?: HTMLButtonElement, previous?: HTMLButtonElement) {
    if (previous) {
      previous.removeEventListener('keydown', this.onOpenerKey)
      previous.removeEventListener('click', this.onOpenerClick)
      previous.removeAttribute('aria-haspopup')
      previous.removeAttribute('aria-expanded')
      previous.removeAttribute('aria-controls')
    }
    if (opener) {
      opener.addEventListener('keydown', this.onOpenerKey)
      opener.addEventListener('click', this.onOpenerClick)
      opener.setAttribute('aria-haspopup', 'menu')
      this.updateOpener()
    }
  }

  updateOpener () {
    this.opener?.setAttribute('aria-expanded', String(this.value))
    if (this.value) this.opener?.setAttribute('aria-controls', this.menuId)
    else this.opener?.removeAttribute('aria-controls')
  }

  @Watch('value')
  onValue (open: boolean) {
    this.updateOpener()
    if (open) {
      this.pinnedAt = 0
      this.onResize()
      window.addEventListener('resize', this.onResize)
      document.addEventListener('click', this.onOutsideClick)
      this.$nextTick(() => {
        const menu = this.drawn()
        if (!this.value || !menu) return
        // The page first, as long as it is now; then the menu, before it is drawn. Under 600px the tabs lie over the
        // bottom of the screen.
        this.releasePage()
        this.release = holdPage()
        // At the app's root, as a list's menu: no notice, message or bar lies over the stop in it. 72: the top bar, and a
        // little air.
        const avoid = Array.from(document.querySelectorAll('.printer-more')).filter(dots => dots !== this.opener).map(dots => dots.getBoundingClientRect())
        if (pinMenu(menu, { below: window.innerWidth < 600 ? 104 : 12, least: 72, root: document.querySelector('[data-app]'), avoid })) this.pinnedAt = window.innerWidth
        this.focusAt(this.focusLast ? -1 : this.firstIndex(), false, { preventScroll: true })
        this.focusLast = false
      })
    } else {
      this.takeBack()
      this.cancelHoverClose()
      this.releasePage()
      this.connectionPinned = this.connectionOpen = false
      window.removeEventListener('resize', this.onResize)
      document.removeEventListener('click', this.onOutsideClick)
    }
  }

  onOutsideClick (event: MouseEvent) {
    // On phones the clicked row can be replaced before the click reaches document.
    const path = event.composedPath()
    const menu = this.drawn()
    if (!(menu && path.includes(menu)) && !(this.opener && path.includes(this.opener))) {
      this.$emit('input', false)
    }
  }

  onOpenerClick (event: MouseEvent) {
    // The second click of a double click leaves the menu as it is.
    if (this.value && secondClick(event, this.opened)) return
    this.opened = openingPress(event)
    if (!this.value && this.opener) dropSecondPress(this.opened, this.opener, () => this.value, () => this.close())
    this.$emit('input', !this.value)
  }

  onOpenerKey (event: KeyboardEvent) {
    if (event.key === 'Escape' && this.value) {
      event.preventDefault()
      this.close()
      return
    }
    if (!['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) return
    event.preventDefault()
    this.opened = null
    this.focusLast = event.key === 'ArrowUp'
    if (this.value) {
      this.focusAt(this.focusLast ? -1 : this.firstIndex())
      this.focusLast = false
    } else {
      this.$emit('input', true)
    }
  }

  focusAt (index: number, connection = false, options?: FocusOptions) {
    const buttons = connection ? this.connectionButtons() : this.menuButtons()
    buttons[(index + buttons.length) % buttons.length]?.focus(options)
  }

  /** Where the keyboard starts: the first entry below the stop, so that no second Enter sends one unmeant. */
  firstIndex (): number {
    return this.menuButtons()[0]?.dataset.action === 'estop' && this.menuButtons().length > 1 ? 1 : 0
  }

  close () {
    this.opener?.focus()
    this.$emit('input', false)
  }

  locked (row: HomeCardMenuAction): boolean {
    return row.id === 'share' && !this.context.signedIn
  }

  text (key: string, params: Record<string, string> = {}): string {
    return this.$t(`app.home_card_menu.${key}`, params).toString()
  }

  label (row: HomeCardMenuAction): string {
    // Which printer it stops is read in the entry itself.
    return row.id === 'estop' ? this.text('emergency_stop_named', { name: this.name }) : this.text(row.label)
  }

  description (row: HomeCardMenuAction): string | undefined {
    if (row.note) return this.text(row.note, { owner: this.context.ownerName || this.text('owner') })
    return row.disabled ? row.hint : undefined
  }

  shortcut (row: HomeCardMenuAction): string | undefined {
    if (row.disabled) return
    return row.hint === 'P' || row.hint === 'S' || row.hint === 'F2' ? row.hint : undefined
  }

  opened: OpeningPress = null

  /** The window's width when the menu was held in place; 0 while it is not. */
  pinnedAt = 0

  /** The row the finger went down on, as it read then. */
  pressed = ''

  press (event: PointerEvent) {
    this.pressed = rowMeaning(event.target)
  }

  hold = holdPointer

  /**
   * Opened by a press, the menu stands beside the three dots, never under them (KAN-13215): the stop then cannot be
   * under that press, wherever the card is and however the page scrolls. Nothing is measured.
   */
  get aside (): boolean {
    return !!this.opened && this.panels[0].rows.some(row => row.id === 'estop')
  }

  /** Before any entry hears it: the second click of a double click does nothing. */
  guard (event: MouseEvent) {
    const changed = changedRow(event, this.pressed)
    this.pressed = ''
    if (!changed && !swallowedClick(event, this.opened)) return
    event.stopPropagation()
    event.preventDefault()
  }

  /** The menu stays for a second press of its stop, and closes a moment after the last one. */
  aim (event: Event) {
    const send = this.aimStop()
    const entry = (event.currentTarget as HTMLElement).getBoundingClientRect()
    return Object.assign(() => {
      try {
        const sent = send()
        // Closed by hand right away, a hurried second press opens nothing that lay under it.
        dropPressAt(entry)
        return sent
      } finally {
        this.holdOpen(() => this.close())
      }
    }, { printer: send.printer })
  }

  activate (row?: HomeCardMenuAction) {
    if (!row || row.disabled) return
    if (row.id === 'estop') {
      // A key: the entry's own press, as every other one of it.
      this.menuButtons().find(button => button.dataset.action === 'estop')?.click()
      return
    }
    if (row.id === 'connection') {
      // A click pins a hover preview open; a click on a pinned one closes it.
      this.showConnection(!this.connectionPinned)
      return
    }
    this.close()
    this.$emit(row.id)
  }

  hoverConnection (event: PointerEvent) {
    if (this.phone || event.pointerType === 'touch') return
    this.cancelHoverClose()
    if (this.connectionOpen) return
    this.connectionOpen = true
    // A hover preview must not move keyboard focus.
    this.$nextTick(this.positionFlyout)
  }

  cancelHoverClose () {
    if (this.hoverClose !== null) clearTimeout(this.hoverClose)
    this.hoverClose = null
  }

  leaveConnection () {
    if (!this.connectionOpen || this.connectionPinned) return
    this.cancelHoverClose()
    // Allow the pointer to cross the gap between the two panels.
    this.hoverClose = setTimeout(() => {
      this.hoverClose = null
      this.connectionOpen = false
    }, 200)
  }

  showConnection (open: boolean) {
    this.cancelHoverClose()
    this.connectionPinned = open
    this.connectionOpen = open
    this.$nextTick(() => {
      if (!this.value) return
      if (open) {
        this.positionFlyout()
        if (this.connectionButtons().length) this.focusAt(0, true)
        else this.drawn()?.querySelector<HTMLElement>('[data-tid="card-connection-menu"]')?.focus()
      } else {
        this.connectionButton()?.focus()
      }
    })
  }

  onKey (event: KeyboardEvent, connection: boolean) {
    if (!this.value || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
    const opensLeft = !this.phone && this.flyoutLeft
    if (connection) {
      const buttons = this.connectionButtons()
      const index = buttons.findIndex(button => button === document.activeElement)
      if (event.key === 'Escape' || event.key === (opensLeft ? 'ArrowRight' : 'ArrowLeft')) {
        this.showConnection(false)
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        this.focusAt(index + (event.key === 'ArrowDown' ? 1 : -1), true)
      } else if (event.key === 'Tab') {
        if (index < 0 || (event.shiftKey ? index === 0 : index === buttons.length - 1)) this.close()
        return
      } else return
      event.preventDefault()
      return
    }
    const rows = homeCardMenuRows(this.context)
    const actions = rows.filter((row): row is HomeCardMenuAction => row.id !== 'separator')
    const current = this.menuButtons().findIndex(button => button === document.activeElement)
    const key = event.key
    const action = actions[current]

    // A held key presses once.
    if (event.repeat && (key === 'Enter' || key === ' ')) {
      event.preventDefault()
      return
    }

    if (key === 'Tab') {
      // The browser continues from the trigger in the original tab direction.
      this.close()
      return
    }

    switch (key) {
      case 'Escape':
        if (this.connectionOpen) this.showConnection(false)
        else this.close()
        break
      case 'ArrowDown': this.focusAt(current + 1, connection); break
      case 'ArrowUp': this.focusAt(current < 0 ? -1 : current - 1, connection); break
      case 'Home': this.focusAt(0, connection); break
      case 'End': this.focusAt(actions.length - 1, connection); break
      case 'Enter':
      case ' ': this.activate(action); break
      case 'ArrowRight':
      case 'ArrowLeft':
        if (action?.id === 'connection' && (key === 'ArrowRight' || opensLeft)) this.showConnection(true)
        else return
        break
      default: {
        const shortcut = actions.find(row => this.shortcut(row) === key.toUpperCase())
        if (shortcut) {
          this.activate(shortcut)
        } else if (key.length === 1) {
          // Start after the current item so repeated letters cycle through matches.
          const after = current + 1
          const ordered = [...actions.slice(after), ...actions.slice(0, after)]
          const match = ordered.find(row => this.label(row).toLowerCase().startsWith(key.toLowerCase()))
          if (match) this.focusAt(actions.indexOf(match), connection)
          else return
        } else return
      }
    }
    event.preventDefault()
  }
}
</script>

<style scoped lang="scss">
.home-card-menu {
  position: absolute;
  z-index: 4;
  top: 52px;
  right: 12px;
  width: 236px;
  max-width: calc(100% - 24px);
  overflow: visible;
  transform-origin: top right;
  // Fades in where it stands: a menu that grows would slide its entries, Emergency stop among them, while seen. Closed,
  // it is gone at once: nothing of it takes a press any more.
  animation: home-card-menu-in var(--m3d-motion-fast) var(--m3d-ease-standard);

  // Left of the three dots, which stand 12px in from the card's edge and are 44px wide.
  &.home-card-menu--aside {
    right: 68px;
    max-width: calc(100% - 80px);
  }

  &__panel {
    position: relative;
    display: block;
    width: 100%;
    max-width: none;
  }

  &__flyout {
    position: absolute;
    left: calc(100% + 8px);
    width: 424px;
    max-height: calc(100vh - 16px);
    overflow: auto;

    &--left {
      right: calc(100% + 8px);
      left: auto;
    }
  }

  &__panel[data-tid="card-connection-menu"]:not(&__flyout) {
    width: min(424px, calc(100vw - 32px));
    max-height: calc(100vh - 16px);
    overflow: auto;
    position: relative;
    left: 100%;
    transform: translateX(-100%);
  }

  &__item {
    width: 100%;
    min-height: 32px;
    gap: 8px;
    padding: 0 10px;
    color: var(--m3d-text);
    text-align: left;

    &:focus-visible {
      outline: 3px solid var(--m3d-focus-ring);
      outline-offset: 2px;
    }

    &:hover,
    &:focus-visible {
      background: var(--m3d-fill);
    }

    &[aria-disabled='true'] {
      color: var(--m3d-text-subtle);
      cursor: default;
    }

    .frame-icon {
      flex: none;
      width: 15px;
      height: 15px;
      color: var(--m3d-text-muted);
    }

    .home-card-menu__lock {
      width: 13px;
      height: 13px;
    }

    &--open {
      background: var(--m3d-fill);
    }

    &--danger,
    &--danger .frame-icon {
      color: var(--m3d-danger);
    }
  }

  // Held where it opened (pin-menu.ts): a longer list scrolls under its first entry.
  &[data-pinned] {
    position: fixed !important;
    // Above the panels, the dialogs, every message and the notice of the last stop (10000).
    z-index: 10001;
    top: var(--pin-top) !important;
    right: auto !important;
    left: var(--pin-left) !important;
    width: var(--pin-width) !important;
    max-width: none !important;
  }

  &[data-pinned] &__panel:not(&__flyout) {
    max-height: var(--pin-room) !important;
    overflow-y: auto;
  }

  &__first {
    position: sticky;
    z-index: 1;
    top: 0;
  }

  // Emergency stop: solid red, finger-sized, apart from the rest (KAN-12956).
  &__item.home-card-menu__item--estop {
    margin-bottom: 4px;
    min-height: 44px !important;
    background: var(--m3d-estop, #e0241f);
    color: #fff !important;
    font-weight: 700;

    .frame-icon,
    .home-card-menu__label { color: #fff !important; }
  }

  &__label {
    font-size: 13px;
  }

  &__chevron {
    margin-left: auto;
    color: var(--m3d-text-muted);
    font-size: 16px;
  }

  &__hint {
    position: relative;
    left: 100%;
    transform: translateX(-100%);
    padding: 0;
    background: none;
    color: var(--m3d-text-muted);
    font: 500 10.5px var(--m3d-font-mono);
  }

  &__divider {
    margin: 4px 0;
    border-top: 1px solid var(--m3d-border);
  }

  &__note {
    padding: 6px 10px;
    color: var(--m3d-text);
    font-size: 12px;
    opacity: 0.78;
  }
}

@keyframes home-card-menu-in {
  from { opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .home-card-menu {
    animation: none;
  }
}

.m3d-reduced-motion .home-card-menu {
  animation: none;
}
</style>
