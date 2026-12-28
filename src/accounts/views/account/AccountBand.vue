<template>
  <div
    class="acct-band"
    :class="{ 'acct-band--custom': bannerUrl }"
    data-tid="account-band"
  >
    <div
      class="acct-band__plate"
      aria-hidden="true"
    />
    <img
      v-if="bannerUrl || (stillUrl && !stillBroken)"
      class="acct-band__still"
      :src="bannerUrl || stillUrl"
      alt=""
      decoding="async"
      @error="stillBroken = true"
    >
    <muon-scene
      v-if="!bannerUrl"
      class="acct-band__scene"
      family="banner"
      step="show"
      crop="viewport"
      quiet="0,0.35,0.62,0.65"
      aria-hidden="true"
      role="presentation"
    />

    <button
      type="button"
      class="acct-band__edit"
      aria-label="Change profile banner"
      :disabled="!editable"
      @click="$emit('edit', 'banner')"
    >
      <AIcon
        class="acct-band__pencil"
        name="pencil"
      />
    </button>

    <div class="acct-band__who">
      <button
        type="button"
        aria-label="Change profile picture"
        :disabled="!editable"
        class="acct-band__avatar"
        data-tid="account-band-avatar"
        @click="$emit('edit', 'picture')"
      >
        <img
          v-if="avatarUrl"
          :src="avatarUrl"
          alt=""
          class="acct-band__photo"
        >
        <span
          v-else
          class="acct-band__letter"
          data-tid="account-band-letter"
        >{{ initial }}</span>
        <AIcon
          class="acct-band__pencil"
          name="pencil"
          :size="16"
        />
      </button>
      <div class="acct-band__id">
        <div
          class="acct-band__name"
          data-tid="account-band-name"
        >
          {{ name || 'Your account' }}
        </div>
        <div
          v-if="email"
          class="acct-band__email"
          data-tid="account-band-email"
        >
          {{ email }}
        </div>
      </div>
    </div>

    <div
      v-if="tagText"
      class="acct-band__tag"
      data-tid="account-band-tag"
    >
      <span
        class="acct-band__wire"
        aria-hidden="true"
      />
      <span class="acct-band__pill">{{ tagText }}</span>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import AIcon from '../../ui/AIcon.vue'
import { initialsOf, monthYearText } from '../../services/account-models'

const scenesPath = '/vendor/muon3d-scenes/'

async function registerScenesOnce () {
  if (customElements.get('muon-scene')) return
  const base = new URL(scenesPath, import.meta.url)
  const entry = new URL('element.js', base).href
  const { defineMuonScene } = await import(/* @vite-ignore */ entry) as {
    defineMuonScene: (options: { base: URL }) => void
  }
  if (!customElements.get('muon-scene')) defineMuonScene({ base })
}

export default defineComponent({
  name: 'AccountBand',
  components: { AIcon },
  props: {
    editable: Boolean,
    name: { type: String, default: '' },
    email: { type: String, default: '' },
    bannerUrl: { type: String, default: '' },
    avatarUrl: { type: String, default: '' },
    createdAt: { type: Number, default: 0 },
    printerCount: { type: Number, default: null as unknown as number }
  },
  emits: ['edit'],
  setup (props) {
    const html = document.documentElement
    const readTheme = () => (html.dataset.theme === 'light' ? 'light' : 'dark')
    const theme = ref(readTheme())
    const stillBroken = ref(false)
    let observer: MutationObserver | undefined

    const stillUrl = computed(() => {
      try {
        return new URL(`${scenesPath}stills/contours/banner-show-${theme.value}.webp`, import.meta.url).href
      } catch {
        return ''
      }
    })

    const initial = computed(() => initialsOf(props.name, props.email))

    const tagText = computed(() => {
      const parts: string[] = []
      if (props.createdAt) parts.push(`Member since ${monthYearText(props.createdAt)}`)
      if (typeof props.printerCount === 'number') {
        parts.push(`${props.printerCount} ${props.printerCount === 1 ? 'printer' : 'printers'}`)
      }
      return parts.join(' · ')
    })

    onMounted(() => {
      observer = new MutationObserver(() => {
        stillBroken.value = false
        theme.value = readTheme()
      })
      observer.observe(html, { attributeFilter: ['data-theme'] })

      const schedule = () => { registerScenesOnce().catch(() => {}) }
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(schedule, { timeout: 2000 })
      } else {
        window.setTimeout(schedule, 250)
      }
    })

    onBeforeUnmount(() => {
      observer?.disconnect()
    })

    return { stillUrl, stillBroken, initial, tagText }
  }
})
</script>

<style scoped>
.acct-band {
  position: relative;
  height: 160px;
  overflow: hidden;
  background: var(--m3d-bg);
}

.acct-band::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 1;
  height: 32px;
  background: linear-gradient(to bottom, transparent, var(--m3d-bg));
  pointer-events: none;
}

.acct-band__plate {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 2;
  height: 1px;
  background: color-mix(in srgb, var(--m3d-accent) 60%, transparent);
}

.acct-band__still,
.acct-band__scene {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.acct-band__still {
  object-fit: cover;
  object-position: 50% 0%;
}

.acct-band__scene {
  opacity: 0;
}

.acct-band__scene[data-state='live'],
.acct-band__scene[data-state='reduced'] {
  opacity: 1;
  transition: opacity 200ms var(--m3d-ease-standard);
}

.acct-band--custom .acct-band__still { object-position: center; }
.acct-band--custom .acct-band__who {
  background: var(--m3d-bg);
  padding: 6px 12px;
  border-radius: 12px;
}
.acct-band__who {
  position: absolute;
  left: 32px;
  bottom: 24px;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 20px;
  max-width: calc(100% - 64px);
}

.acct-band__edit, .acct-band__avatar {
  cursor: pointer;
  border: 0;
  padding: 0;
}
.acct-band button:disabled { cursor: default; }
.acct-band button:focus-visible { outline: 3px solid var(--m3d-accent-text); outline-offset: -4px; }
.acct-band__edit {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  background: transparent;
}
.acct-band__pencil {
  position: absolute;
  right: 16px;
  bottom: 16px;
  padding: 9px;
  box-sizing: content-box;
  border-radius: 50%;
  background: var(--m3d-raised);
  color: var(--m3d-text);
  box-shadow: var(--m3d-shadow-float);
  opacity: 0;
}
.acct-band button:enabled:is(:hover, :focus-visible) .acct-band__pencil { opacity: 1; }
@media (hover: none) {
  .acct-band button:enabled .acct-band__pencil { opacity: 1; }
}
.acct-band__avatar .acct-band__pencil { right: 0; bottom: 0; padding: 5px; }
.acct-band__avatar {
  position: relative;
  box-sizing: border-box;
  display: grid;
  place-items: center;
  flex: none;
  width: 72px;
  height: 72px;
  border-radius: 50%;
  background: var(--m3d-surface-2);
  color: var(--m3d-text);
  box-shadow: inset 0 0 0 1px var(--m3d-border-strong), 0 0 0 5px var(--m3d-bg);
}

.acct-band__photo {
  border-radius: 50%;
  min-width: 0;
  min-height: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.acct-band__letter {
  display: block;
  padding: 0;
  font: 600 28px / 1 var(--m3d-font-title);
}

.acct-band__id {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.acct-band__name,
.acct-band__email {
  width: max-content;
  max-width: 100%;
  padding: 0 6px;
  border-radius: 6px;
  background: var(--m3d-bg);
}

.acct-band__name {
  color: var(--m3d-text);
  font: 600 22px / 30px var(--m3d-font-title);
}

.acct-band__email {
  color: var(--m3d-text-muted);
  font: 400 14px / 20px var(--m3d-font-sans);
  overflow-wrap: anywhere;
}

.acct-band__tag {
  position: absolute;
  top: 0;
  right: 32px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.acct-band__wire {
  width: 1px;
  height: 28px;
  background: var(--m3d-border-strong);
}

.acct-band__pill {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 12px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-bg);
  color: var(--m3d-text);
  font: 500 11px / 1 var(--m3d-font-mono);
  box-shadow: inset 0 0 0 1px var(--m3d-border-strong);
}

@media (max-width: 899px) {
  .acct-band {
    height: 200px;
  }

  .acct-band__who {
    left: 16px;
    bottom: 16px;
    gap: 14px;
    max-width: calc(100% - 32px);
    box-sizing: border-box;
  }

  .acct-band__edit .acct-band__pencil { top: 16px; bottom: auto; }

  .acct-band__avatar {
    width: 56px;
    height: 56px;
  }

  .acct-band__letter {
    font-size: 22px;
  }

  .acct-band__name {
    font-size: 18px;
    line-height: 24px;
  }

  .acct-band__email {
    font-size: 13px;
  }

  .acct-band__tag {
    display: none;
  }
}
</style>
