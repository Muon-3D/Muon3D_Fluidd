<template>
  <div class="suite-switcher">
    <button
      ref="trigger"
      type="button"
      class="suite app-header__control-radius"
      data-tid="suite-selector"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="open ? 'suite-products' : undefined"
      aria-label="Muon3D Control: switch product"
      @click="open ? close() : show(0)"
      @keydown.down.prevent.stop="show(0)"
      @keydown.up.prevent.stop="show(products.length - 1)"
    >
      <span class="suite__lockup">
        <span class="suite__mark">MUON3D</span>
        <span
          class="suite__rule"
          aria-hidden="true"
        />
        <span class="suite__product">Control</span>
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
        <div
          class="suite-menu__heading"
          role="presentation"
        >
          Muon3D
        </div>
        <template v-for="(product, index) in products">
          <div
            v-if="product.staff && !products[index - 1].staff"
            :key="`${product.id}-heading`"
            class="suite-menu__heading suite-menu__heading--staff"
            role="presentation"
            data-tid="suite-staff-group"
          >
            Muon3D staff
          </div>
          <button
            :key="product.id"
            ref="items"
            type="button"
            role="menuitem"
            tabindex="-1"
            class="suite-menu__row"
            :data-tid="`suite-item-${product.id}`"
            :aria-current="isCurrent(product) ? 'page' : undefined"
            :aria-label="product.kind === 'external' ? product.name + ', opens in a new tab' : product.name"
            :aria-describedby="`suite-description-${product.id}`"
            @click="select(product)"
            @mouseenter="product.kind === 'app' && prepareQr($event)"
            @focus="product.kind === 'app' && prepareQr($event)"
          >
            <span class="suite-menu__tile">
              <!-- FrameIcon calls the existing slicer glyph "slice". -->
              <frame-icon :name="product.icon === 'slicer' ? 'slice' : product.icon" />
            </span>
            <span class="suite-menu__copy">
              <span class="suite-menu__name">{{ product.name }}</span>
              <span
                :id="`suite-description-${product.id}`"
                class="suite-menu__description"
              >{{ product.description }}</span>
            </span>
            <frame-icon
              v-if="isCurrent(product)"
              name="check"
              small
              class="suite-menu__check"
            />
            <frame-icon
              v-if="product.kind === 'external'"
              name="external"
              class="suite-menu__external"
            />
          </button>
        </template>
        <div
          v-if="qrReady"
          class="suite-menu__qr v-menu__content menuable__content__active"
          :class="{ 'suite-menu__qr--left': qrOnLeft }"
          role="presentation"
          aria-hidden="true"
        >
          <suite-qr-code
            :value="appUrl"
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
import { appLinkFor, MUON_APP_URL, staffProducts, SUITE_PRODUCTS, type SuiteProduct, type SuiteProductId } from '@/services/suite/products'
import { staffRole } from '@/services/admin/membership'
import { cloudState } from '@/services/muon-cloud/state'

@Component({
  components: { SuiteQrCode: () => import('@/components/ui/AppQrCode.vue') }
})
export default class SuiteSelector extends Vue {
  open = false
  qrReady = false
  qrOnLeft = false
  readonly appUrl = MUON_APP_URL

  show (index: number) {
    if (this.open) {
      this.items[index]?.focus()
      return
    }

    performance.clearMarks('e05:suite-menu-start')
    performance.clearMarks('e05:suite-menu-visible')
    performance.clearMeasures('e05:suite-menu-open')
    const start = performance.mark('e05:suite-menu-start')
    this.open = true
    this.$nextTick(() => {
      if (!this.open) return
      this.items[index]?.focus()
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

  // Slicer, Library, Store and Fleet are separate sites, so they are never the current product here.
  /** The suite, then (staff only) the staff products, as the account menu's "Muon3D staff" group gates them. */
  get products (): readonly SuiteProduct[] {
    return [...SUITE_PRODUCTS, ...staffProducts(staffRole(cloudState.account))]
  }

  get activeProductId (): SuiteProductId {
    const name = this.$route?.name
    const path = this.$route?.path ?? '/'
    if (name ? name.startsWith('Admin') : (path === '/admin' || path.startsWith('/admin/'))) return 'admin'
    return 'control'
  }

  isCurrent (product: SuiteProduct): boolean {
    return product.id === this.activeProductId
  }

  get items (): HTMLButtonElement[] {
    return this.$refs.items as HTMLButtonElement[]
  }

  @Watch('$route')
  onRouteChange () {
    this.close()
  }

  close (restoreFocus = false) {
    this.open = false
    this.qrReady = false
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

  prepareQr (event: Event) {
    if (!window.matchMedia('(pointer: fine)').matches) return
    const menu = (event.currentTarget as HTMLElement).parentElement!
    // Keep the QR in view when the selector is flush with the left edge.
    this.qrOnLeft = menu.getBoundingClientRect().left >= 156
    this.qrReady = true
  }

  async select (product: SuiteProduct) {
    this.close(true)
    if (product.kind === 'external' || product.kind === 'app') {
      const href = product.kind === 'app' ? appLinkFor(navigator.userAgent) : product.href
      window.open(href, '_blank', 'noopener')
    } else if (this.$route.path !== product.href) {
      try {
        await this.$router.push(product.href)
      } catch (error) {
        // /slice can redirect to the selected printer, and route guards may cancel a switch.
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

    const items = this.items
    const current = items.indexOf(document.activeElement as HTMLButtonElement)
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
          if (this.products[index].name[0].toLowerCase() !== key.toLowerCase()) continue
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
  flex: none;
  margin-left: -12px;
}

.suite {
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

.suite-menu {
  top: calc(100% + 6px);
  left: 0;
  width: max-content;
  min-width: min(280px, calc(100vw - 16px));
  max-width: min(360px, calc(100vw - 16px));
  padding: 6px;
  transform-origin: top left;
  color: var(--m3d-text);
  font-family: var(--m3d-font-sans);
}

.suite-menu__heading {
  margin: 6px 10px 4px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--m3d-text-muted);
}

.suite-menu__heading--staff {
  margin-top: 10px;
  padding-top: 10px;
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

  &[aria-current='page'] { background: var(--m3d-fill-2); }
  &:hover, &:focus-visible { background: var(--m3d-fill); }

  // The row fills lower the contrast of muted text on light glass.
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
  color: var(--m3d-accent);
  box-shadow: inset 0 0 0 1px var(--m3d-border);
}

.suite-menu__copy {
  display: grid;
  flex: 1;
  min-width: 0;
}

.suite-menu__name {
  font-size: 14px;
  font-weight: 600;
}

.suite-menu__description {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--m3d-text-muted);
}

.suite-menu__check { color: var(--m3d-accent); }
.suite-menu__external {
  width: 13px;
  height: 13px;
  color: var(--m3d-text-muted);
}

.suite-menu__qr {
  display: none;
  left: calc(100% + 6px);
  bottom: 0;
  width: 150px;
  padding: 10px 6px;
  justify-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--m3d-text-muted);
  pointer-events: none;

  &--left {
    left: auto;
    right: calc(100% + 6px);
  }
}

@media (pointer: fine) and (min-width: 520px) {
  [data-tid='suite-item-app']:is(:hover, :focus) + .suite-menu__qr {
    display: grid;
  }
}

@media (max-width: 599px) {
  .suite-switcher { margin: 0 auto 0 0; }
  .suite { padding: 0; }
  .suite__mark { font-size: 15px; }
  // CONTROL in Krona One caps is wide: 11px from 400 px up, and below that, with Sign-in beside it, MUON3D stands alone.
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
