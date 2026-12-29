<template>
  <div
    class="auth-art"
    :class="{ 'auth-art--broken': broken }"
    aria-hidden="true"
  >
    <img
      v-for="url in stillUrls"
      :key="url"
      ref="stills"
      class="art-still"
      :class="{ 'art-still--pending': decodedUrl && url !== decodedUrl }"
      :src="url"
      alt=""
      width="540"
      height="800"
      decoding="async"
      @error="hideBrokenStill"
    >
    <LinkErrorLights v-if="broken && decodedUrl === stillUrl" />
    <muon-scene
      v-else-if="!broken"
      class="art-scene"
      :family="family"
      :step="family === 'gate' ? 'show' : step"
      aria-hidden="true"
      role="presentation"
    />
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import LinkErrorLights from './LinkErrorLights.vue'

/** The scene families of this panel: `gate` is the workshop of the staff pages. */
export type ArtFamily = 'signin' | 'gate'
export type ArtStep = 'choose' | 'create' | 'password' | 'code' | 'passkey' | 'done' | 'error' | 'wait'

const scenesPath = '/vendor/muon3d-scenes/'

async function loadSceneRegistration () {
  const base = new URL(scenesPath, import.meta.url)
  const entry = new URL('element.js', base).href
  const { defineMuonScene } = await import(/* @vite-ignore */ entry) as {
    defineMuonScene: (options: { base: URL }) => void
  }
  return () => defineMuonScene({ base })
}

export default defineComponent({
  name: 'ArtPanel',
  components: { LinkErrorLights },
  props: {
    family: {
      type: String as PropType<ArtFamily>,
      default: 'signin'
    },
    step: {
      type: String as PropType<ArtStep>,
      default: 'choose'
    }
  },
  setup (props) {
    const html = document.documentElement
    const readTheme = () => html.dataset.theme === 'light' ? 'light' : 'dark'
    const theme = ref(readTheme())
    const stills = ref<HTMLImageElement[]>([])
    const decodedUrl = ref<string>()
    const failedUrl = ref<string>()
    const broken = computed(() => props.family === 'signin' && props.step === 'error')
    const stillUrl = computed(() => {
      const still = props.family === 'gate' ? 'miniature/gate-show' : `iso-converge/signin-${props.step}`
      return new URL(`${scenesPath}stills/${still}-${theme.value}.webp`, import.meta.url).href
    })
    const stillUrls = computed(() => {
      const url = stillUrl.value
      if (url === failedUrl.value) return []
      return decodedUrl.value && decodedUrl.value !== url ? [decodedUrl.value, url] : [url]
    })
    let observer: MutationObserver | undefined
    let stopWatching: (() => void) | undefined

    onMounted(() => {
      observer = new MutationObserver(() => {
        theme.value = readTheme()
      })
      observer.observe(html, { attributeFilter: ['data-theme'] })

      stopWatching = watch(stillUrl, async (url, previous, onCleanup) => {
        failedUrl.value = undefined
        let cancelled = false
        let cancelRegistration: (() => void) | undefined
        onCleanup(() => {
          cancelled = true
          cancelRegistration?.()
        })

        await nextTick()
        const still = stills.value.find(image => image.src === url)
        if (cancelled || !still) return
        const decoded = await still.decode().then(() => true, () => false)
        if (cancelled || url !== stillUrl.value) return
        decodedUrl.value = decoded ? url : undefined
        if (!decoded) failedUrl.value = url
        if (broken.value || customElements.get('muon-scene')) return

        // Let the current still paint before requesting any scene JS.
        const frame = requestAnimationFrame(() => {
          const register = async () => {
            if (cancelled || url !== stillUrl.value || customElements.get('muon-scene')) return
            try {
              const defineScene = await loadSceneRegistration()
              // The watcher for a newer still owns registration once that decode settles.
              if (!cancelled && url === stillUrl.value && !customElements.get('muon-scene')) defineScene()
            } catch {
              // Keep the still or plain background if the scene is unavailable.
            }
          }
          if (typeof window.requestIdleCallback === 'function') {
            const idle = window.requestIdleCallback(register, { timeout: 2000 })
            cancelRegistration = () => window.cancelIdleCallback(idle)
          } else {
            const timer = window.setTimeout(register, 200)
            cancelRegistration = () => window.clearTimeout(timer)
          }
        })
        cancelRegistration = () => cancelAnimationFrame(frame)
      }, { immediate: true, flush: 'post' })
    })

    onBeforeUnmount(() => {
      observer?.disconnect()
      stopWatching?.()
    })

    return { stills, stillUrls, stillUrl, decodedUrl, broken }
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

.art-still--pending {
  visibility: hidden;
}

.art-still {
  object-fit: cover;
  object-position: 50% 0%;
}

// The broken print and its lights share a centred crop, including in the phone band.
.auth-art--broken .art-still {
  object-position: center;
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
