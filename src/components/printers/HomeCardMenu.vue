<template>
  <transition name="v-menu-transition">
    <div
      v-if="value"
      :id="menuId"
      class="v-menu__content menuable__content__active home-card-menu"
      :class="{ 'home-card-menu--connection': connectionOpen }"
      :role="connectionOpen ? 'group' : 'menu'"
      :aria-label="`${name} actions`"
      data-tid="card-menu"
      @keydown.stop="onKey"
    >
      <connection-submenu
        v-if="connectionOpen && facts"
        :name="name"
        :facts="facts"
        :shared-by="context.ownerName"
        @prefer="pick($event)"
        @action="pick($event.route, $event.kind)"
      />
      <div
        v-else
        class="v-list"
      >
        <template v-for="row in rows">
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
              :aria-label="locked(row) ? `${row.label}, needs an account` : row.label"
              :aria-disabled="row.disabled ? 'true' : undefined"
              :aria-describedby="description(row) ? `${menuId}-${row.id}-note` : undefined"
              :aria-haspopup="row.id === 'connection' ? 'menu' : undefined"
              :aria-keyshortcuts="shortcut(row)"
              @click="activate(row)"
            >
              <frame-icon :name="row.icon" />
              <span>{{ row.label }}</span>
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
              >›</span>
              <kbd
                v-else-if="row.hint && !row.disabled"
                class="home-card-menu__hint"
                aria-hidden="true"
              >{{ row.hint }}</kbd>
            </button>
            <div
              v-if="description(row)"
              :id="`${menuId}-${row.id}-note`"
              class="home-card-menu__note"
            >
              {{ description(row) }}
            </div>
          </div>
        </template>
      </div>
    </div>
  </transition>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import ConnectionSubmenu from '@/components/connection/ConnectionSubmenu.vue'
import type { ConnectionRowsInput, ConnMode, RowActionKind } from '@/components/connection/connection-rows'
import FrameIcon from '@/components/ui/FrameIcon.vue'
import { homeCardMenuRows, type HomeCardMenuAction, type HomeCardMenuContext } from './home-card-menu'

let nextMenuId = 0

@Component({ components: { FrameIcon, ConnectionSubmenu } })
export default class HomeCardMenu extends Vue {
  @Prop({ type: Boolean }) readonly value!: boolean
  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: Object, required: true }) readonly context!: HomeCardMenuContext

  @Prop({ type: Object }) readonly facts?: ConnectionRowsInput
  connectionOpen = false

  /** The card supplies a native button. This menu manages its click and keyboard events. */
  @Prop() readonly opener?: HTMLButtonElement

  menuId = `home-card-menu-${++nextMenuId}`
  focusLast = false

  get rows () {
    return homeCardMenuRows(this.context)
  }

  get actions (): HomeCardMenuAction[] {
    return this.rows.filter((row): row is HomeCardMenuAction => row.id !== 'separator')
  }

  get buttons (): HTMLButtonElement[] {
    return Array.from(this.$el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
  }

  mounted () {
    this.bindOpener(this.opener)
    this.onValue(this.value)
  }

  beforeDestroy () {
    this.bindOpener(undefined, this.opener)
    document.removeEventListener('click', this.onOutsideClick)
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
      document.addEventListener('click', this.onOutsideClick)
      this.$nextTick(() => {
        if (this.value) this.focusAt(this.focusLast ? -1 : 0)
        this.focusLast = false
      })
    } else {
      this.connectionOpen = false
      document.removeEventListener('click', this.onOutsideClick)
    }
  }

  onOutsideClick (event: MouseEvent) {
    // Opening Connection replaces the clicked button before this document listener runs.
    if (event.target instanceof Node && !event.composedPath().includes(this.$el) && !this.opener?.contains(event.target)) {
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

  focusAt (index: number) {
    const buttons = this.buttons
    buttons[(index + buttons.length) % buttons.length]?.focus()
  }

  close () {
    this.opener?.focus()
    this.$emit('input', false)
  }

  locked (row: HomeCardMenuAction): boolean {
    return row.id === 'share' && !this.context.signedIn
  }

  description (row: HomeCardMenuAction): string | undefined {
    return row.note ?? (row.disabled ? row.hint : undefined)
  }

  shortcut (row: HomeCardMenuAction): string | undefined {
    if (row.disabled) return
    return row.hint === 'P' || row.hint === 'S' || row.hint === 'F2' ? row.hint : undefined
  }

  activate (row?: HomeCardMenuAction) {
    if (!row || row.disabled) return
    if (row.id === 'connection') {
      this.connectionOpen = true
      this.$nextTick(() => this.$el.querySelector<HTMLElement>('[aria-checked="true"]')?.focus())
      return
    }
    this.close()
    this.$emit(row.id)
  }

  pick (mode: ConnMode, kind: RowActionKind = 'connect') {
    this.close()
    this.$emit('pick', mode, kind)
  }

  onKey (event: KeyboardEvent) {
    if (!this.value || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return
    if (this.connectionOpen) {
      if (event.key === 'Escape' || event.key === 'ArrowLeft') {
        event.preventDefault()
        this.connectionOpen = false
        this.$nextTick(() => this.$el.querySelector<HTMLElement>('[data-action="connection"]')?.focus())
      }
      return
    }
    const actions = this.actions
    const current = this.buttons.findIndex(button => button === document.activeElement)
    const key = event.key
    const action = actions[current]

    if (key === 'Tab') {
      // The browser continues from the trigger in the original tab direction.
      this.close()
      return
    }

    switch (key) {
      case 'Escape': this.close(); break
      case 'ArrowDown': this.focusAt(current + 1); break
      case 'ArrowUp': this.focusAt(current < 0 ? -1 : current - 1); break
      case 'Home': this.focusAt(0); break
      case 'End': this.focusAt(actions.length - 1); break
      case 'Enter':
      case ' ': this.activate(action); break
      case 'ArrowRight':
        if (action?.id === 'connection') this.activate(action)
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
          const match = ordered.find(row => row.label.toLowerCase().startsWith(key.toLowerCase()))
          if (match) this.focusAt(actions.indexOf(match))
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

  &--connection {
    width: 420px;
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
