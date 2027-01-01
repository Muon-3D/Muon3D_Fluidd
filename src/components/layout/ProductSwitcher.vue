<template>
  <div style="display: contents">
    <div
      v-if="loading"
      class="mh-slot suite-switcher"
    >
      <button
        ref="button"
        type="button"
        class="suite"
        data-tid="suite-selector-loading"
        aria-label="Muon3D Control: switch product"
        aria-haspopup="menu"
        aria-expanded="false"
        @pointerdown.left="request(0)"
        @click="request(0)"
        @keydown="onKey"
      >
        <span class="suite__lockup">
          <span class="suite__mark">MUON3D</span>
          {{ ' ' }}
          <span class="suite__rule" />
          <span class="suite__product">Control</span>
        </span>
        <svg
          class="suite__chevron"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
    </div>
    <loaded-selector @ready="ready" />
  </div>
</template>

<script lang="ts">
import { closeBeforeQuestion } from '@/components/layout/question'
import { defineComponent, nextTick, onBeforeUnmount, ref } from 'vue'

const WAIT_MS = 3000

export default defineComponent({
  name: 'ProductSwitcher',
  components: { LoadedSelector: () => import('./SuiteSelector.vue') },
  setup () {
    const loading = ref(true)
    const button = ref<HTMLButtonElement>()
    let pending: { index: number, until: number, cancel: () => void } | undefined

    // Observe only while a press is pending. Never trap keys or consume a press elsewhere.
    function request (index: number) {
      if (pending) return
      const listeners = new AbortController()
      const cancel = () => {
        listeners.abort()
        clearTimeout(timer)
        pending = undefined
      }
      const timer = setTimeout(cancel, WAIT_MS)
      pending = { index, until: Date.now() + WAIT_MS, cancel }
      const options = { capture: true, signal: listeners.signal }
      const outside = (event: Event) => {
        if (!event.composedPath().includes(button.value!)) cancel()
      }
      window.addEventListener('pointerdown', outside, options)
      window.addEventListener('pointercancel', cancel, options)
      window.addEventListener('pointerup', outside, options)
      window.addEventListener('click', outside, options)
      window.addEventListener('focusin', outside, options)
      window.addEventListener('keydown', e => {
        if (e.key === 'Escape' || e.key === 'Tab' || e.ctrlKey || e.metaKey) cancel()
        else outside(e)
      }, options)
      window.addEventListener('blur', cancel, { signal: listeners.signal })
    }

    // Like the loaded button, act on keydown. Space could be released on a different element.
    function onKey (event: KeyboardEvent) {
      if (!['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) return
      event.preventDefault()
      if (!event.repeat) request(event.key === 'ArrowUp' ? -1 : 0)
    }

    function ready (open: (index: number) => void, trigger: HTMLButtonElement) {
      loading.value = false
      const focused = document.activeElement === button.value
      // Remove the temporary button before the menu measures its position.
      nextTick(() => {
        const press = pending
        press?.cancel()
        // A suspended tab can deliver the file before its overdue timer.
        if (press && Date.now() < press.until) open(press.index)
        else if (focused && document.activeElement === document.body) trigger.focus()
      })
    }

    onBeforeUnmount(closeBeforeQuestion(() => pending?.cancel()))
    onBeforeUnmount(() => pending?.cancel())
    return { loading, button, request, onKey, ready }
  }
})
</script>
