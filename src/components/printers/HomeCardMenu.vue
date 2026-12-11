<template>
  <transition name="v-menu-transition">
    <div
      v-if="value"
      class="home-card-menu"
    >
      <div
        v-for="panel in panels"
        :id="panel.id"
        :key="panel.id"
        class="v-menu__content menuable__content__active home-card-menu__panel"
        :class="{ 'home-card-menu__flyout': panel.flyout, 'home-card-menu__flyout--left': panel.flyout && flyoutLeft }"
        :style="panel.flyout ? { top: flyoutTop + 'px', maxWidth: flyoutMaxWidth } : undefined"
        role="menu"
        :aria-label="text(panel.connection ? 'connection_actions' : 'printer_actions', { name })"
        :data-tid="panel.connection ? 'card-connection-menu' : 'card-menu'"
        @keydown.stop="onKey($event, panel.connection)"
      >
        <div class="v-list">
          <template v-for="row in panel.rows">
            <div
              v-if="row.id === 'separator'"
              :key="row.id"
              class="home-card-menu__divider"
              role="separator"
            />
            <div
              v-else
              :key="row.id"
              role="none"
            >
              <button
                type="button"
                role="menuitem"
                tabindex="-1"
                class="v-list-item home-card-menu__item"
                :class="{ 'home-card-menu__item--danger': row.danger, 'v-list-item--disabled': row.disabled }"
                :data-action="row.id"
                :data-tid="`card-menu-${row.id}`"
                :aria-label="locked(row) ? text('account_needed', { action: label(row) }) : label(row)"
                :aria-disabled="row.disabled ? 'true' : undefined"
                :aria-describedby="description(row) ? `${panel.id}-${row.id}-note` : undefined"
                :aria-haspopup="row.id === 'connection' ? 'menu' : undefined"
                :aria-expanded="row.id === 'connection' ? (connectionOpen ? 'true' : 'false') : undefined"
                :aria-controls="row.id === 'connection' && connectionOpen ? connectionMenuId : undefined"
                :aria-keyshortcuts="shortcut(row)"
                @click="activate(row)"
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
                  class="home-card-menu__hint"
                  aria-hidden="true"
                >{{ connectionOpen && flyoutLeft ? '‹' : '›' }}</span>
                <kbd
                  v-else-if="row.hint && !row.disabled"
                  class="home-card-menu__hint"
                  aria-hidden="true"
                >{{ hintText(row.hint) }}</kbd>
              </button>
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
  </transition>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import { homeCardConnectionRows, homeCardMenuRows, type HomeCardMenuAction, type HomeCardMenuContext } from './home-card-menu'

// Route availability comes from the shared printer actions. Translate their display reasons here.
const reasonKeys = new Map([
  ["This browser can't reach it from this page", 'blocked_by_page'],
  ['Needs its secure address. Use Muon3D or Bluetooth', 'secure_address_needed'],
  ['Connects on your network, in this tab', 'local_in_tab'],
  ['Not found on this network', 'not_on_network'],
  ['Not connected to Muon3D', 'cloud_offline'],
  ['Not heard nearby yet', 'not_nearby'],
  ['Linked to another account', 'linked_elsewhere'],
  ['It wants access', 'access_needed'],
  ["iPhone and iPad browsers can't use Bluetooth. Use the Muon app, or join the printer's hotspot.", 'bluetooth_ios'],
  ['Bluetooth needs a secure page. Open control.muon3d.com to connect over Bluetooth.', 'bluetooth_insecure'],
  ['Bluetooth is blocked inside this embedded page. Open Control in its own tab.', 'bluetooth_iframe'],
  ['Turn on Bluetooth on this device, and allow Chrome to use it (Android: Settings › Apps › Chrome › Permissions › Nearby devices).', 'bluetooth_radio_off'],
  ["This browser can't use Bluetooth. Use Chrome, Edge, Opera or Samsung Internet, or the Muon app.", 'bluetooth_unsupported']
])

let nextMenuId = 0

@Component({ components: { FrameIcon } })
export default class HomeCardMenu extends Vue {
  @Prop({ type: Boolean }) readonly value!: boolean
  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: Object, required: true }) readonly context!: HomeCardMenuContext

  /** The card supplies a native button. This menu manages its click and keyboard events. */
  @Prop() readonly opener?: HTMLButtonElement

  menuId = `home-card-menu-${++nextMenuId}`
  focusLast = false
  connectionOpen = false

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
      rows: homeCardConnectionRows(this.context)
    }
    return this.phone ? [connection] : [main, connection]
  }

  menuButtons (connection: boolean): HTMLButtonElement[] {
    const menu = connection && !this.phone ? this.connectionMenuId : this.menuId
    return Array.from(this.$el.querySelectorAll<HTMLButtonElement>(`#${menu} [role="menuitem"]`))
  }

  mounted () {
    this.bindOpener(this.opener)
    this.onValue(this.value)
  }

  beforeDestroy () {
    window.removeEventListener('resize', this.onResize)
    this.bindOpener(undefined, this.opener)
    document.removeEventListener('click', this.onOutsideClick)
  }

  onResize () {
    const phone = window.innerWidth < 600
    const layoutChanged = this.phone !== phone
    this.phone = phone
    if (!this.connectionOpen) return
    this.$nextTick(() => {
      if (!this.value || !this.connectionOpen) return
      this.positionFlyout()
      if (layoutChanged) this.focusAt(0, true)
    })
  }

  positionFlyout () {
    if (this.phone) return
    const bounds = this.$el.getBoundingClientRect()
    const flyout = this.$el.querySelector<HTMLElement>(`#${this.connectionMenuId}`)
    const trigger = this.connectionButton()
    if (!flyout || !trigger) return

    const leftSpace = bounds.left - 16
    const rightSpace = window.innerWidth - bounds.right - 16
    this.flyoutLeft = rightSpace < bounds.width && leftSpace > rightSpace
    this.flyoutMaxWidth = `${this.flyoutLeft ? leftSpace : rightSpace}px`
    this.$nextTick(() => this.positionFlyoutVertically(bounds, trigger, flyout))
  }

  positionFlyoutVertically (bounds: DOMRect, trigger: HTMLElement, flyout: HTMLElement) {
    this.flyoutTop = Math.max(8 - bounds.top, Math.min(
      trigger.getBoundingClientRect().top - bounds.top,
      window.innerHeight - bounds.top - flyout.offsetHeight - 8
    ))
  }

  connectionButton () {
    return this.menuButtons(false).find(button => button.dataset.action === 'connection')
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
      this.onResize()
      window.addEventListener('resize', this.onResize)
      document.addEventListener('click', this.onOutsideClick)
      this.$nextTick(() => {
        if (this.value) this.focusAt(this.focusLast ? -1 : 0)
        this.focusLast = false
      })
    } else {
      this.connectionOpen = false
      window.removeEventListener('resize', this.onResize)
      document.removeEventListener('click', this.onOutsideClick)
    }
  }

  onOutsideClick (event: MouseEvent) {
    // On phones the clicked row can be replaced before the click reaches document.
    const path = event.composedPath()
    if (!path.includes(this.$el) && !(this.opener && path.includes(this.opener))) {
      this.$emit('input', false)
    }
  }

  onOpenerClick () {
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
    this.focusLast = event.key === 'ArrowUp'
    if (this.value) {
      this.focusAt(this.focusLast ? -1 : 0)
      this.focusLast = false
    } else {
      this.$emit('input', true)
    }
  }

  focusAt (index: number, connection = false) {
    const buttons = this.menuButtons(connection)
    buttons[(index + buttons.length) % buttons.length]?.focus()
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
    return this.text(row.label)
  }

  description (row: HomeCardMenuAction): string | undefined {
    if (row.note) return this.text(row.note, { owner: this.context.ownerName || this.text('owner') })
    return row.disabled && row.hint ? this.hintText(row.hint) : undefined
  }

  hintText (hint: string): string {
    const key = reasonKeys.get(hint)
    return key ? this.text(key) : this.text('route_reason', { reason: hint })
  }

  shortcut (row: HomeCardMenuAction): string | undefined {
    if (row.disabled) return
    return row.hint === 'P' || row.hint === 'S' || row.hint === 'F2' ? row.hint : undefined
  }

  activate (row?: HomeCardMenuAction) {
    if (!row || row.disabled) return
    if (row.id === 'connection') {
      this.showConnection(!this.connectionOpen)
      return
    }
    this.close()
    this.$emit(row.id)
  }

  showConnection (open: boolean) {
    this.connectionOpen = open
    this.$nextTick(() => {
      if (!this.value) return
      if (open) {
        this.positionFlyout()
        this.focusAt(0, true)
      } else {
        this.connectionButton()?.focus()
      }
    })
  }

  onKey (event: KeyboardEvent, connection: boolean) {
    if (!this.value || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
    const rows = connection ? homeCardConnectionRows(this.context) : homeCardMenuRows(this.context)
    const actions = rows.filter((row): row is HomeCardMenuAction => row.id !== 'separator')
    const current = this.menuButtons(connection).findIndex(button => button === document.activeElement)
    const key = event.key
    const action = actions[current]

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
      case 'ArrowLeft':
        if (!connection) return
        this.showConnection(false)
        break
      case 'ArrowDown': this.focusAt(current + 1, connection); break
      case 'ArrowUp': this.focusAt(current < 0 ? -1 : current - 1, connection); break
      case 'Home': this.focusAt(0, connection); break
      case 'End': this.focusAt(actions.length - 1, connection); break
      case 'Enter':
      case ' ': this.activate(action); break
      case 'ArrowRight':
        if (action?.id === 'connection') this.showConnection(true)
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

  &__panel {
    position: relative;
    display: block;
    width: 100%;
    max-width: none;
  }

  &__flyout {
    position: absolute;
    left: calc(100% + 8px);
    max-height: calc(100vh - 16px);

    &--left {
      right: calc(100% + 8px);
      left: auto;
    }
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

    &--danger,
    &--danger .frame-icon {
      color: var(--m3d-danger);
    }
  }

  &__label {
    font-size: 13px;
  }

  &__hint {
    margin-inline-start: auto;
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

@media (prefers-reduced-motion: reduce) {
  .home-card-menu {
    transform: none !important;
  }
}

.m3d-reduced-motion .home-card-menu {
  transform: none !important;
}
</style>
