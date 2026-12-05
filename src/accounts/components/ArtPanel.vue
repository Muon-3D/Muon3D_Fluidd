<template>
  <div
    class="auth-art"
    aria-hidden="true"
  >
    <img
      :key="stillUrl"
      ref="still"
      class="art-still"
      :src="stillUrl"
      alt=""
      width="540"
      height="800"
      decoding="async"
      @error="hideBrokenStill"
    >
    <muon-scene
      class="art-scene"
      family="signin"
      :step="step"
      aria-hidden="true"
      role="presentation"
    />
  </div>
</template>

<script lang="ts">
import { defineComponent, onMounted, onUnmounted, ref, type PropType } from 'vue'

export type ArtStep = 'choose' | 'create' | 'password' | 'code' | 'passkey' | 'done' | 'error' | 'wait'

const scenesPath = '/vendor/muon3d-scenes/'

async function registerScene () {
  const base = new URL(scenesPath, import.meta.url)
  const entry = new URL('element.js', base).href
  const { defineMuonScene } = await import(/* @vite-ignore */ entry) as {
    defineMuonScene: (options: { base: URL }) => void
  }
  defineMuonScene({ base })
}

export default defineComponent({
  name: 'ArtPanel',
  props: {
    step: {
      type: String as PropType<ArtStep>,
      default: 'choose'
    }
  },
  setup () {
    const still = ref<HTMLImageElement>()
    const theme = ref(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')
    let observer: MutationObserver | undefined
    let cancelScheduledRegistration: (() => void) | undefined
    let mounted = false

    onMounted(async () => {
      mounted = true
      const html = document.documentElement
      observer = new MutationObserver(() => {
        theme.value = html.dataset.theme === 'light' ? 'light' : 'dark'
      })
      observer.observe(html, { attributeFilter: ['data-theme'] })

      if (customElements.get('muon-scene')) return

      // Let the initial still settle and paint before requesting any scene JS.
      await still.value?.decode().catch(() => {})
      if (!mounted) return
      const frame = requestAnimationFrame(() => {
        const register = () => {
          registerScene().catch(() => {})
        }
        if (typeof window.requestIdleCallback === 'function') {
          const idle = window.requestIdleCallback(register, { timeout: 2000 })
          cancelScheduledRegistration = () => window.cancelIdleCallback(idle)
        } else {
          const timer = window.setTimeout(register, 200)
          cancelScheduledRegistration = () => window.clearTimeout(timer)
        }
      })
      cancelScheduledRegistration = () => cancelAnimationFrame(frame)
    })

    onUnmounted(() => {
      mounted = false
      observer?.disconnect()
      cancelScheduledRegistration?.()
    })

    return { still, theme }
  },
  computed: {
    stillUrl (): string {
      const path = `${scenesPath}stills/iso-converge/signin-${this.step}-${this.theme}.webp`
      return new URL(path, import.meta.url).href
    }
  },
  methods: {
    hideBrokenStill (event: Event) {
      (event.target as HTMLImageElement).hidden = true
    }
  }
})
</script>

<style lang="scss" scoped>
.auth-art {
  position: relative;
  overflow: hidden;
  background: var(--m3d-bg);
}

.art-scene,
.art-still {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.art-still {
  object-fit: cover;
  object-position: 50% 0%;
}

// The scene's shadow host has a background even before its first frame.
.art-scene {
  opacity: 0;
}

.art-scene[data-state='live'],
.art-scene[data-state='reduced'] {
  opacity: 1;
  transition: opacity var(--scene-fade, 200ms) var(--m3d-ease-standard);
}

@media (forced-colors: active) {
  .art-still {
    display: none;
  }
}
</style>
