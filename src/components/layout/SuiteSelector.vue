<template>
  <div class="suite-switcher">
    <button
      ref="trigger"
      type="button"
      class="suite app-header__control-radius"
      data-tid="suite-selector"
      aria-haspopup="menu"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="open ? 'suite-products' : undefined"
      :aria-label="`Muon3D ${activeName}: switch product`"
      @click="open ? close() : show(0)"
      @keydown.down.prevent.stop="show(0)"
      @keydown.up.prevent.stop="show(rows.length - 1)"
    >
      <span class="suite__lockup">
        <span class="suite__mark">MUON3D</span>
        <!-- Not drawn. Without it the visible words run together, "MUON3DControl", and are not in the button's name. -->
        {{ ' ' }}
        <span
          class="suite__rule"
          aria-hidden="true"
        />
        <span class="suite__product">{{ activeName }}</span>
      </span>
      <frame-icon
        name="chevronDown"
        class="suite__chevron"
      />
    </button>

    <transition name="v-menu-transition">
      <div
        v-if="open"
        id="suite-products"
        ref="menu"
        class="suite-menu v-menu__content menuable__content__active"
        role="menu"
        aria-label="Muon3D products"
        data-tid="suite-menu"
        @keydown="onMenuKey"
      >
        <div class="suite-menu__items">
          <div
            class="suite-menu__heading"
            role="presentation"
          >
            Muon3D
          </div>
          <p
            v-if="keepReason"
            class="suite-menu__note"
            data-tid="suite-menu-note"
            role="presentation"
          >
            {{ keepReason }}
          </p>
          <template v-for="(product, index) in rows">
            <div
              v-if="index === products.length"
              :key="'divider-' + product.id"
              class="suite-menu__divider"
              role="separator"
            />
            <component
              :is="isLink(product) ? 'a' : 'button'"
              :key="product.id"
              :type="isLink(product) ? undefined : 'button'"
              :href="isLink(product) ? product.href : undefined"
              :target="opensNewTab(product) ? '_blank' : undefined"
              :rel="opensNewTab(product) ? 'noopener' : undefined"
              role="menuitem"
              tabindex="-1"
              draggable="false"
              class="suite-menu__row"
              :data-tid="`suite-item-${product.id}`"
              :aria-current="product.id === activeId ? 'page' : undefined"
              :aria-label="rowName(product)"
              @click="select(product, $event)"
              @mouseenter="product.id === 'app' && (hoveredApp = product.href)"
              @mouseleave="hoveredApp = ''"
              @focus="product.id === 'app' && (focusedApp = product.href)"
              @blur="focusedApp = ''"
            >
              <span class="suite-menu__tile">
                <frame-icon :name="product.icon" />
              </span>
              <span class="suite-menu__copy">
                <span class="suite-menu__name">{{ product.name }}</span>
                <!-- Not drawn, as in the button above: without it the row's words run together. -->
                {{ ' ' }}
                <span class="suite-menu__description">{{ product.description }}</span>
              </span>
              <frame-icon
                v-if="product.id === activeId"
                name="check"
                small
                class="suite-menu__check"
              />
              <frame-icon
                v-if="opensNewTab(product)"
                name="external"
                small
                class="suite-menu__external"
              />
            </component>
          </template>
        </div>
        <div
          v-if="hoveredApp || focusedApp || pinnedApp"
          class="suite-menu__qr v-menu__content menuable__content__active"
          data-tid="suite-app-qr"
          role="presentation"
          aria-hidden="true"
        >
          <suite-qr-code
            :value="hoveredApp || focusedApp || pinnedApp"
            :size="110"
          />
          Scan to get the Muon app
        </div>
      </div>
    </transition>
  </div>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import { isNavigationFailure } from 'vue-router'
import { cloudState } from '@/services/muon-cloud/state'
import { staffRole } from '@/services/admin/membership'
import { leavingLoses } from '@/services/control/leaving-loses'
import { suiteProducts, suiteStaffProducts, type SuiteProduct, type SuiteProductId } from '@/services/suite/products'

@Component({
  components: { SuiteQrCode: () => import('@/components/ui/AppQrCode.vue') }
})
export default class SuiteSelector extends Vue {
  open = false
  hoveredApp = ''
  focusedApp = ''
  /** A click on Phone app on a computer keeps the code up: a link would leave it for a page. */
  pinnedApp = ''

  get products () {
    return suiteProducts(navigator.userAgent)
  }

  /** Everybody's products, then the staff ones under the divider. */
  get rows () {
    return [...this.products, ...suiteStaffProducts(staffRole(cloudState.account))]
  }

  /** On a phone the app row goes to the store; elsewhere it shows the code to scan. */
  get onPhone (): boolean {
    return /android|iphone|ipad|ipod/i.test(navigator.userAgent)
  }

  isLink (product: SuiteProduct): boolean {
    return product.kind === 'external' && (product.id !== 'app' || this.onPhone)
  }

  /**
   * The menu's words and arrows: a hint, looked at as it opens and when something a render can follow changes. What a
   * click does is asked again at the click (select).
   */
  get keepReason (): string {
    return this.open ? leavingLoses(this.$store) : ''
  }

  /** The products open in this tab (KAN-13411); the phone app's store page, and any of them while this page is needed, in a new one. */
  opensNewTab (product: SuiteProduct): boolean {
    return this.isLink(product) && (product.id === 'app' || this.keepReason !== '')
  }

  /** A row's spoken name: all the words it shows, in their order, then what only the arrow shows (KAN-13411). */
  rowName (product: SuiteProduct): string {
    return `${product.name} ${product.description}${this.opensNewTab(product) ? ', opens in a new tab' : ''}`
  }

  /** The name in the bar: the product the menu ticks. */
  get activeName (): string {
    return this.rows.find(product => product.id === this.activeId)?.name ?? 'Control'
  }

  get activeId (): SuiteProductId {
    const name = this.$route?.name
    const path = this.$route?.path ?? '/'
    const slicing = name ? name.startsWith('Slice') : (path === '/slice' || path.startsWith('/slice/'))
    return slicing ? 'slicer' : 'control'
  }

  // Read the live order after a role change or a menu reopen.
  items (): HTMLElement[] {
    return Array.from(this.$el.querySelectorAll<HTMLElement>('[role="menuitem"]'))
  }

  show (index: number) {
    if (this.open) {
      this.items()[index]?.focus()
      return
    }

    performance.clearMarks('e05:suite-menu-start')
    performance.clearMarks('e05:suite-menu-visible')
    performance.clearMeasures('e05:suite-menu-open')
    const start = performance.mark('e05:suite-menu-start')
    this.open = true
    this.$nextTick(() => {
      if (!this.open) return
      this.items()[index]?.focus()
      const menu = this.$refs.menu as HTMLElement

      // The enter transition inserts the menu with zero opacity.
      const measureVisible = () => {
        if (!this.open || menu !== this.$refs.menu) return
        if (getComputedStyle(menu).opacity === '0') {
          requestAnimationFrame(measureVisible)
          return
        }
        const visible = performance.mark('e05:suite-menu-visible')
        performance.measure('e05:suite-menu-open', { start: start.startTime, end: visible.startTime })
      }
      requestAnimationFrame(measureVisible)
    })
  }

  @Watch('$route')
  onRouteChange () {
    this.close()
  }

  close (restoreFocus = false) {
    this.open = false
    this.hoveredApp = ''
    this.focusedApp = ''
    this.pinnedApp = ''
    if (restoreFocus) (this.$refs.trigger as HTMLButtonElement).focus()
  }

  mounted () {
    document.addEventListener('pointerdown', this.onOutside, true)
  }

  beforeDestroy () {
    document.removeEventListener('pointerdown', this.onOutside, true)
  }

  onOutside (event: PointerEvent) {
    if (this.open && !event.composedPath().includes(this.$el)) this.close()
  }

  async select (product: SuiteProduct, event: Event) {
    // Asked at the click, not taken from what was drawn (KAN-13411): a stop's presses, a send and a start are plain
    // counts, so the menu may be older than they are. Before anything else, while the browser has yet to follow the
    // link; it then does so itself, with the person's own Ctrl, Cmd or Shift. Only ever towards a new tab.
    if (this.isLink(product) && leavingLoses(this.$store)) {
      const link = event.currentTarget as HTMLAnchorElement
      link.target = '_blank'
      link.rel = 'noopener'
    }
    if (product.id === 'app' && !this.onPhone) {
      this.pinnedApp = product.href
      return
    }
    this.close(true)
    if (product.kind === 'route' && this.$route.path !== product.href) {
      try {
        await this.$router.push(product.href)
      } catch (error) {
        if (!isNavigationFailure(error)) throw error
      }
    }
  }

  onMenuKey (event: KeyboardEvent) {
    const { key } = event
    if (key === 'Escape' || key === 'Tab') {
      if (key === 'Escape') event.preventDefault()
      event.stopPropagation()
      this.close(true)
      return
    }

    const items = this.items()
    const current = items.indexOf(document.activeElement as HTMLElement)
    let next: number
    switch (key) {
      case 'ArrowDown': next = (current + 1) % items.length; break
      case 'ArrowUp': next = (current + items.length - 1) % items.length; break
      case 'Home': next = 0; break
      case 'End': next = items.length - 1; break
      default: {
        if (!/^[a-z]$/i.test(key) || event.altKey || event.ctrlKey || event.metaKey) return
        for (let offset = 1; offset <= items.length; offset++) {
          const index = (current + offset) % items.length
          if (this.rows[index].name[0].toLowerCase() !== key.toLowerCase()) continue
          event.preventDefault()
          event.stopPropagation()
          items[index].focus()
          return
        }
        return
      }
    }
    event.preventDefault()
    event.stopPropagation()
    items[next].focus()
  }
}
</script>

<style lang="scss" scoped>
.suite-switcher {
  position: relative;
  display: flex;
  flex: none;
  // As tall as the bar's content, so that the menu below it starts where the bar ends (KAN-13411).
  align-self: stretch;
  align-items: center;
  margin-left: -12px;
}

.suite {
  // THE SWITCH for a narrow bar (KAN-13411): which half of the lock-up stays when both do not fit (AppBar.vue says
  // when). Now the product's name; for MUON3D instead, swap the two values.
  --suite-narrow-mark: none;
  --suite-narrow-product: inline;

  display: inline-flex;
  align-items: center;
  height: 40px;
  width: max-content;
  padding: 0 10px 0 12px;
  background: transparent;
  color: var(--m3d-text);
  transition: background-color var(--m3d-motion-fast) var(--m3d-ease-standard),
    transform var(--m3d-motion-press-out) var(--m3d-spring-snappy);

  &:active {
    transform: scale(var(--m3d-motion-press-scale));
    transition-duration: var(--m3d-motion-fast), var(--m3d-motion-press-in);
    transition-timing-function: var(--m3d-ease-standard);
  }
}

.suite__lockup {
  display: inline-flex;
  align-items: baseline;
  line-height: 1;
  letter-spacing: 0;
  white-space: nowrap;
}

.suite__mark {
  font: 18px/1 var(--m3d-font-display);
}

.suite__rule {
  width: 1.5px;
  height: 13.9px;
  margin: 0 10px 0 11px;
  background: var(--m3d-text-muted);
  opacity: 0.55;
}

.suite__product {
  // KAN-9262: CONTROL in caps, in the MUON3D brand font, accent teal.
  color: var(--m3d-accent-text);
  font: 16px/1 var(--m3d-font-display);
  text-transform: uppercase;
}

.suite__chevron {
  flex: none;
  width: 15px;
  height: 15px;
  margin-left: 8px;
  opacity: 0;
  color: var(--m3d-text-muted);
  transition: opacity var(--m3d-motion-fast) var(--m3d-ease-standard),
    rotate var(--m3d-motion-fast) var(--m3d-ease-enter);
}

.suite:focus-visible,
.suite[aria-expanded='true'] {
  background-color: var(--m3d-fill);

  .suite__chevron { opacity: 0.8; }
}

@media (hover: hover) {
  .suite:hover {
    background-color: var(--m3d-fill);

    .suite__chevron { opacity: 0.8; }
  }
}

.suite[aria-expanded='true'] .suite__chevron {
  rotate: 180deg;
}

.suite:focus-visible,
.suite-menu__row:focus-visible {
  outline: 3px solid var(--m3d-focus-ring);
  outline-offset: 2px;
}

.suite-menu,
.suite-menu__qr {
  // Reuse the app's floating Vuetify glass surface and transition.
  position: absolute;
  overflow: visible;
  contain: none;
  z-index: 1;
}

// One opaque header, its menu too: solid ground and fills, over the glass look's see-through menus (KAN-13411).
.suite-switcher .suite-menu,
.suite-switcher .suite-menu__qr {
  background-color: var(--m3d-raised) !important;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}

.suite-menu {
  top: 100%;
  left: 0;
  width: max-content;
  min-width: min(280px, calc(100vw - 16px));
  max-width: min(360px, calc(100vw - 16px));
  transform-origin: top left;
  color: var(--m3d-text);
  font-family: var(--m3d-font-sans);
}

.suite-menu__items {
  max-height: calc(100vh - var(--muon-bar-height, 64px) - 16px);
  overflow-y: auto;
  padding: 6px;
}

.suite-menu__heading {
  margin: 6px 10px 4px;
  font-size: 11px;
  font-weight: 500;
  line-height: 14px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--m3d-text-muted);
}

.suite-menu__note {
  // The rows set the menu's width, not this.
  width: 0;
  min-width: calc(100% - 20px);
  margin: 4px 10px 6px;
  font-size: 12.5px;
  line-height: 17px;
  color: var(--m3d-text);
}

.suite-menu__divider {
  margin: 6px 10px;
  border-top: 1px solid var(--m3d-border);
}

.suite-menu__row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 9px 10px;
  border-radius: var(--m3d-radius-sm);
  text-align: left;
  text-decoration: none;
  color: var(--m3d-text);
  // As with draggable: a phone's long press must not leave the page without the click that asks what would be lost.
  -webkit-touch-callout: none;

  &[aria-current='page'] { background: color-mix(in srgb, var(--m3d-text) 5%, var(--m3d-raised)); }
  &:hover, &:focus-visible { background: color-mix(in srgb, var(--m3d-text) 8%, var(--m3d-raised)); }

  // The row fills lower the contrast of muted text.
  &:is([aria-current='page'], :hover, :focus-visible) .suite-menu__description {
    color: color-mix(in srgb, var(--m3d-text-muted) 85%, var(--m3d-text));
  }
}

.suite-menu__tile {
  display: grid;
  place-items: center;
  flex: 0 0 36px;
  height: 36px;
  border-radius: var(--m3d-radius-sm);
  background: var(--m3d-surface);
  color: var(--m3d-accent-text);
  box-shadow: inset 0 0 0 1px var(--m3d-border);
}

.suite-menu__copy {
  display: grid;
  flex: 1;
  min-width: 0;
}

.suite-menu__name {
  font-size: 14px;
  line-height: 18px;
  font-weight: 600;
}

.suite-menu__description {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  line-height: 17px;
  color: var(--m3d-text-muted);
}

.suite-menu__check { color: var(--m3d-accent-text); }
.suite-menu__external { color: var(--m3d-text-muted); }

.suite-menu__qr {
  display: grid;
  left: calc(100% + 6px);
  bottom: 0;
  width: 150px;
  padding: 10px 6px;
  justify-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--m3d-text-muted);
  pointer-events: none;

  @media (max-width: 539px) {
    left: auto;
    right: 6px;
    bottom: 60px;
  }
}

@media (max-width: 599px) {
  .suite-switcher { margin: 0 auto 0 0; }
  .suite { padding: 0; }
  .suite__mark { font-size: 15px; }
  // Beside MUON3D the product is 11px. Where both do not fit, one stands alone (--suite-narrow-*).
  .suite__product { font-size: 11px; }
  .suite__rule { height: 11.5px; margin: 0 8px 0 9px; }
  .suite .suite__chevron { opacity: 0.6; }
}

@mixin suite-reduced-motion {
  .suite:active { transform: none; }
  .suite__chevron { transition-property: opacity; }
  .v-menu-transition-enter, .v-menu-transition-leave-to { transform: none !important; }
}

@media (prefers-reduced-motion: reduce) {
  @include suite-reduced-motion;
}

:global(html.m3d-reduced-motion .suite-switcher .suite) { transform: none; }
:global(html.m3d-reduced-motion .suite-switcher .suite__chevron) { transition-property: opacity; }
:global(html.m3d-reduced-motion .suite-switcher .v-menu-transition-enter),
:global(html.m3d-reduced-motion .suite-switcher .v-menu-transition-leave-to) { transform: none !important; }
</style>
