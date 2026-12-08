<template>
  <transition
    :name="direction === 'back' ? 'auth-back' : 'auth-fwd'"
    mode="out-in"
    @after-enter="focusScreen"
  >
    <div
      :key="screen"
      class="auth-screen"
    >
      <slot
        :screen="screen"
        :show="show"
        :back="back"
      />
    </div>
  </transition>
</template>

<script lang="ts">
import { defineComponent, onBeforeUnmount, onMounted, type Ref } from 'vue'

type Direction = 'forward' | 'back'
interface ScreenHistoryEntry {
  flow: string
  screen: string
  index: number
}
let nextFlow = 0

export function useAuthHandoff (pageRef: Ref<HTMLElement | undefined>) {
  let leaving = false
  let cancelFade: (() => void) | undefined

  function resetHandoff () {
    cancelFade?.()
    leaving = false
    pageRef.value?.classList.remove('auth-page--leaving')
  }

  function onPageShow (event: PageTransitionEvent) {
    if (event.persisted) resetHandoff()
  }

  onMounted(() => {
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('popstate', resetHandoff)
  })
  onBeforeUnmount(() => {
    cancelFade?.()
    window.removeEventListener('pageshow', onPageShow)
    window.removeEventListener('popstate', resetHandoff)
  })

  /** Call with the handoff URL already validated by the accounts flow. */
  function fadeOutAndGo (url: string) {
    const page = pageRef.value
    if (!page || leaving) return
    leaving = true

    // Establish the starting style even when a handoff begins before the first paint.
    window.getComputedStyle(page).getPropertyValue('opacity')
    page.classList.add('auth-page--leaving')
    const fade = page.getAnimations().find(
      animation => animation instanceof CSSTransition && animation.transitionProperty === 'opacity'
    )
    const timing = fade?.effect?.getComputedTiming()
    // A disabled or zero-duration fade needs no wait, including reduced-motion overrides.
    if (!timing?.duration) {
      window.location.assign(url)
      return
    }

    const finish = () => {
      cancelFade?.()
      window.location.assign(url)
    }
    const onTransition = (event: TransitionEvent) => {
      if (event.target === page && event.propertyName === 'opacity' && !event.pseudoElement) finish()
    }
    // Allow for the full computed delay and duration before using the safety timeout.
    const endTime = typeof timing.endTime === 'number' ? timing.endTime : 0
    const timeout = window.setTimeout(finish, Math.max(2000, endTime + 1000))
    page.addEventListener('transitionend', onTransition)
    page.addEventListener('transitioncancel', onTransition)
    cancelFade = () => {
      window.clearTimeout(timeout)
      page.removeEventListener('transitionend', onTransition)
      page.removeEventListener('transitioncancel', onTransition)
      cancelFade = undefined
    }
  }

  return fadeOutAndGo
}

export default defineComponent({
  name: 'AuthScreens',
  props: {
    initialScreen: {
      type: String,
      required: true
    },
    historyKey: { type: String, default: 'accountsScreen' },
    trackHistory: { type: Boolean, default: true },
    focusInputs: { type: Boolean, default: true },
    focusFilledInputs: { type: Boolean, default: false }
  },
  data () {
    return {
      screen: this.initialScreen,
      direction: 'forward' as Direction,
      flow: `${performance.timeOrigin}:${++nextFlow}`,
      entryUrl: window.location.href,
      historyIndex: 0,
      historyStack: [this.initialScreen] as string[]
    }
  },
  mounted () {
    if (this.trackHistory) {
      window.history.replaceState(this.screenState(this.screen, 0), '')
      window.addEventListener('popstate', this.onPopState)
    }
  },
  beforeDestroy () {
    window.removeEventListener('popstate', this.onPopState)
  },
  methods: {
    screenState (screen: string, index?: number) {
      const entry: ScreenHistoryEntry = { flow: this.flow, screen, index: index ?? this.historyIndex }
      return { ...window.history.state, [this.historyKey]: entry }
    },
    show (screen: string, direction: Direction = 'forward') {
      if (screen === this.screen) return
      if (this.trackHistory) {
        this.historyStack = this.historyStack.slice(0, this.historyIndex + 1)
        this.historyStack.push(screen)
        this.historyIndex = this.historyStack.length - 1
        window.history.pushState(this.screenState(screen, this.historyIndex), '')
      }
      this.changeScreen(screen, direction)
    },
    back (target: string) {
      if (this.trackHistory && this.historyIndex > 0 && this.historyStack[this.historyIndex - 1] === target) {
        window.history.back()
        return
      }
      this.show(target, 'back')
    },
    replace (screen: string) {
      if (this.trackHistory) {
        this.historyStack[this.historyIndex] = screen
        window.history.replaceState(this.screenState(screen, this.historyIndex), '')
      }
      this.changeScreen(screen, 'back')
    },
    onPopState (event: PopStateEvent) {
      if (window.location.href !== this.entryUrl) return
      const state = event.state?.[this.historyKey]
      if (state && typeof state === 'object' && state.flow === this.flow && typeof state.screen === 'string') {
        const nextIndex = typeof state.index === 'number' ? state.index : 0
        const direction: Direction = nextIndex > this.historyIndex ? 'forward' : 'back'
        this.historyIndex = nextIndex
        this.changeScreen(state.screen, direction)
        return
      }
      if (typeof state === 'string') {
        this.changeScreen(state, 'back')
        return
      }
      if (state === undefined && this.historyKey === 'accountsScreen' && this.historyIndex > 0) {
        this.historyIndex = 0
        this.changeScreen(this.initialScreen, 'back')
      }
    },
    changeScreen (screen: string, direction: Direction) {
      if (screen === this.screen) return
      this.direction = direction
      this.screen = screen
      this.$emit('screen-change', screen, direction)
    },
    focusScreen (el: Element) {
      if (el.contains(document.activeElement)) return
      const inputs = el.querySelectorAll<HTMLInputElement>('input:not([type="hidden"]):not(:disabled):not([readonly])')
      const field = Array.from(inputs).find(input =>
        (this.focusFilledInputs || !input.value) &&
        input.getClientRects().length > 0 && getComputedStyle(input).visibility === 'visible'
      )
      const target = (this.focusInputs ? field : undefined) ?? el.querySelector<HTMLElement>('h1')
      if (target?.tagName === 'H1' && !target.hasAttribute('tabindex')) target.tabIndex = -1
      target?.focus()
    }
  }
})
</script>

<style lang="scss" scoped>
.auth-screen {
  display: flex;
  flex-direction: column;
  gap: var(--auth-gap, 16px);
  transform-origin: left top;
}

.auth-fwd-leave-active,
.auth-back-leave-active {
  transition: opacity 120ms var(--m3d-ease-exit), transform 120ms var(--m3d-ease-exit);
}

.auth-fwd-leave-to {
  opacity: 0;
  transform: translateX(-12px);
}

.auth-back-leave-to {
  opacity: 0;
  transform: translateX(12px);
}

.auth-fwd-enter-active,
.auth-back-enter-active {
  transition: opacity 240ms var(--m3d-ease-enter), transform 240ms var(--m3d-ease-enter);
}

.auth-fwd-enter {
  opacity: 0;
  transform: translateX(16px) scale(0.985);
}

.auth-back-enter {
  opacity: 0;
  transform: translateX(-16px) scale(0.985);
}

@media (prefers-reduced-motion: reduce) {
  .auth-fwd-enter,
  .auth-back-enter,
  .auth-fwd-leave-to,
  .auth-back-leave-to {
    transform: none;
  }
}
</style>
