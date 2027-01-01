<template>
  <div class="system-question-home">
    <div
      ref="layer"
      :class="sheet ? 'system-sheet' : 'system-inline'"
    >
      <div
        v-if="sheet"
        class="system-scrim"
        aria-hidden="true"
        @click="$emit('cancel')"
      />
      <div
        ref="ask"
        class="sys__ask"
        :class="{ 'sys__ask--tall': tall && !sheet }"
        role="alertdialog"
        aria-labelledby="system-question-title"
        aria-describedby="system-question-text"
        data-tid="system-question"
      >
        <div
          v-if="sheet"
          class="system-grip"
          aria-hidden="true"
          @pointerdown="startPull"
          @pointerup="finishPull"
          @pointercancel="pull = null"
        />
        <slot />
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'

// Another question can follow the answer before the browser has popped the previous step.
let returning: Promise<void> | null = null

/** Same URL and router key. Only this extra step belongs to the sheet. */
function backStep (dismiss: () => void) {
  const url = location.href
  const marker = performance.now()
  let open = true
  let returned: (() => void) | undefined
  const pop = (event: PopStateEvent) => {
    window.removeEventListener('popstate', pop, true)
    returned?.()
    if (location.href !== url) return
    event.stopImmediatePropagation()
    if (!open) return
    open = false
    dismiss()
  }
  const enter = () => {
    if (!open || location.href !== url) return
    history.pushState({ ...history.state, systemQuestion: marker }, '')
    window.addEventListener('popstate', pop, true)
  }
  if (returning) returning.then(enter)
  else enter()
  return () => {
    if (!open) return
    open = false
    if (location.href !== url || history.state?.systemQuestion !== marker) {
      window.removeEventListener('popstate', pop, true)
      return
    }
    returning = new Promise(resolve => {
      returned = () => { returning = null; resolve() }
    })
    history.back()
  }
}

/** The next tap can land on a different page or on a switch where an answer was. */
function pauseTaps () {
  const stop = (event: Event) => {
    if (event.target instanceof Element && event.target.closest('.app-header__stop, .header-stop, .stop-notice, [data-stop-row]')) return
    event.preventDefault()
    event.stopImmediatePropagation()
    // A finger can lift after the 400 ms. Its click still belongs off the controls.
    if (event.type === 'pointerdown' && event.isTrusted) document.body.setPointerCapture?.((event as PointerEvent).pointerId)
  }
  const types = ['pointerdown', 'mousedown', 'touchstart', 'click']
  for (const type of types) window.addEventListener(type, stop, { capture: true, passive: false })
  window.setTimeout(() => {
    for (const type of types) window.removeEventListener(type, stop, true)
  }, 400)
}

/** The header, notice and question share a parent. Include detached menus and late arrivals outside that parent. */
function isolate (layer: HTMLElement, fit: () => void) {
  const changed = new Set<Element>()
  const scan = () => {
    for (let keep = layer; keep.parentElement && keep !== document.body; keep = keep.parentElement) {
      for (const child of Array.from(keep.parentElement.children)) {
        if (child === keep || child.matches('[inert], .app-header, .stop-notice')) continue
        child.setAttribute('inert', '')
        changed.add(child)
        // A redraw of the page can take the attribute off its own parts again.
        observer.observe(child, { attributes: true, attributeFilter: ['inert'] })
      }
    }
  }
  const observer = new MutationObserver(() => {
    scan()
    fit()
  })
  for (let parent = layer.parentElement; parent; parent = parent.parentElement) {
    observer.observe(parent, { childList: true })
  }
  scan()
  return () => {
    observer.disconnect()
    for (const child of changed) child.removeAttribute('inert')
  }
}

@Component
export default class SystemQuestion extends Vue {
  @Prop(Boolean) readonly sheet!: boolean
  @Prop(Boolean) readonly tall!: boolean
  pull: { id: number, y: number } | null = null
  release: (() => void) | null = null

  startPull (event: PointerEvent) {
    this.pull = { id: event.pointerId, y: event.clientY }
    ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
  }

  finishPull (event: PointerEvent) {
    const pull = this.pull
    this.pull = null
    if (pull?.id === event.pointerId && event.clientY - pull.y >= 40) this.$emit('cancel')
  }

  beforeMount () {
    if (this.sheet) this.closeMenus()
  }

  mounted () {
    if (this.sheet) this.openSheet()
  }

  @Watch('sheet')
  onSheet (sheet: boolean) {
    if (sheet) {
      this.closeMenus()
      this.openSheet()
    } else this.release?.()
  }

  beforeDestroy () {
    this.release?.()
  }

  closeMenus () {
    window.dispatchEvent(new Event('system-question-opening'))
  }

  openSheet () {
    const layer = this.$refs.layer as HTMLElement
    const focus = document.activeElement
    const header = document.querySelector('.app-header')
    let tabs: Element | null = null
    let notice: Element | null = null
    const view = window.visualViewport
    const root = document.documentElement
    const host = header?.parentElement ?? document.body
    host.appendChild(layer)
    root.classList.add('system-asking')
    const leave = backStep(() => this.$emit('cancel'))

    const observe = (previous: Element | null, selector: string) => {
      const current = document.querySelector(selector)
      if (previous !== current) {
        if (previous) resize?.unobserve(previous)
        if (current) resize?.observe(current)
      }
      return current
    }
    const fit = () => {
      const left = view?.offsetLeft ?? 0
      const y = view?.offsetTop ?? 0
      const width = view?.width ?? window.innerWidth
      // Pin the end of the bar with Stop to the visible corner during a pinch.
      const shift = Math.min(0, left + width - window.innerWidth)
      root.style.setProperty('--question-header', `translate(${shift}px, ${y}px)`)
      root.style.setProperty('--question-top', y + 'px')
      root.style.setProperty('--question-center', left + width / 2 + 'px')
      root.style.setProperty('--question-width', width + 'px')
      tabs = observe(tabs, '.app-tab-bar__tabs')
      notice = observe(notice, '.stop-notice')
      const top = Math.max(y, header?.getBoundingClientRect().bottom ?? 0, notice?.getBoundingClientRect().bottom ?? 0)
      const bar = tabs?.getBoundingClientRect()
      const bottom = Math.min(y + (view?.height ?? window.innerHeight), bar?.height ? bar.top : Infinity)
      Object.assign(layer.style, { left: left + 'px', width: width + 'px', top: top + 'px', height: Math.max(0, bottom - top) + 'px' })
    }
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null
    if (header) resize?.observe(header)
    const restore = isolate(layer, fit)
    // Keep page shortcuts at the page. The header's Stop shortcut runs in capture.
    const keys = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') event.stopPropagation()
    }
    document.addEventListener('keydown', keys)
    view?.addEventListener('resize', fit)
    view?.addEventListener('scroll', fit)
    window.addEventListener('resize', fit)
    fit()

    this.release = () => {
      this.release = null
      resize?.disconnect()
      document.removeEventListener('keydown', keys)
      view?.removeEventListener('resize', fit)
      view?.removeEventListener('scroll', fit)
      window.removeEventListener('resize', fit)
      root.classList.remove('system-asking')
      for (const name of ['header', 'top', 'center', 'width']) root.style.removeProperty('--question-' + name)
      restore()
      this.$el.appendChild(layer)
      layer.removeAttribute('style')
      leave()
      pauseTaps()
      if (focus instanceof HTMLElement && focus.isConnected && !layer.contains(focus)) focus.focus({ preventScroll: true })
    }
  }
}
</script>

<style lang="scss">
html.system-asking,
html.system-asking body {
  overflow: hidden !important;
  overscroll-behavior: none;
}

html.system-asking body .muon-shell .stop-notice {
  top: calc(var(--question-top) + var(--muon-bar-height) + 4px);
  left: var(--question-center);
  max-width: min(620px, calc(var(--question-width) - 24px));
}

html.system-asking body .muon-shell .v-app-bar.app-header {
  z-index: 10002 !important;
  transform: var(--question-header) !important;
  transition: none !important;
}
</style>

<style lang="scss" scoped>
.system-question-home, .system-inline {
  display: contents;
}

.system-sheet {
  position: fixed;
  z-index: 9000;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  pointer-events: none;
}

.system-scrim {
  position: fixed;
  inset: 0;
  background: rgb(0 10 14 / 36%);
  pointer-events: auto;
  touch-action: pinch-zoom;
}

.theme--dark .system-scrim {
  background: rgb(0 0 0 / 56%);
}

.system-grip {
  padding: 10px 0 16px;
  cursor: grab;
  touch-action: none;

  &::before {
    content: '';
    display: block;
    margin: auto;
    width: 36px;
    height: 4px;
    border-radius: 2px;
    background: var(--m3d-border-strong);
  }
}

.system-sheet .sys__ask {
  position: relative;
  pointer-events: auto;
  max-height: 100%;
  overflow-y: auto;
  overflow-anchor: none;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
  padding: 0 max(20px, env(safe-area-inset-right)) 0 max(20px, env(safe-area-inset-left));
  border-radius: 22px 22px 0 0;
  border-top: 1px solid var(--m3d-border);
  background: var(--m3d-glass-thick, var(--m3d-surface));
  -webkit-backdrop-filter: blur(24px) saturate(140%);
  backdrop-filter: blur(24px) saturate(140%);
  box-shadow: var(--m3d-shadow-float);
  color: var(--m3d-text);

  @media (orientation: landscape) {
    padding-inline: max(5.7%, env(safe-area-inset-left)) max(5.7%, env(safe-area-inset-right));
  }
}

.system-inline .sys__ask {
  margin: 0 0 8px;
  padding: 14px 16px;
  border: 1px solid var(--m3d-danger, #ff5a5a);
  border-radius: 12px;
  background: var(--m3d-surface-2);
}
</style>
