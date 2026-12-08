<template>
  <div
    ref="grid"
    class="provider-grid"
    role="group"
  >
    <div class="provider-grid__boxes">
      <div
        v-for="provider in ordered"
        :key="provider.id"
        class="provider-box"
      >
        <component
          :is="provider.enabled ? 'button' : 'span'"
          class="provider-control"
          :class="[`provider-control--${provider.id}`, { 'provider-control--last': provider.enabled && provider.last_used }]"
          :type="provider.enabled ? 'button' : undefined"
          :disabled="provider.enabled && pending !== undefined && pending !== provider.id"
          :role="provider.enabled ? undefined : 'button'"
          :aria-label="`Continue with ${names[provider.id]}`"
          :aria-labelledby="provider.enabled && provider.last_used ? lastUsedLabelId : undefined"
          :aria-disabled="provider.enabled ? undefined : 'true'"
          :aria-describedby="!provider.enabled && providers ? `${lastUsedLabelId}-${provider.id}` : undefined"
          :aria-busy="pending === provider.id ? 'true' : undefined"
          :title="!provider.enabled && providers ? 'Coming soon' : undefined"
          @click="activate(provider)"
        >
          <span
            class="provider-control__mark"
            aria-hidden="true"
          >
            <span
              v-if="pending === provider.id"
              class="provider-control__spinner"
            />
            <ProviderMark
              v-else
              :provider="provider.id"
            />
          </span>
          <span
            class="pg-label"
            aria-hidden="true"
          ><span class="provider-control__prefix">Continue with </span>{{ names[provider.id] }}</span>
          <template v-if="provider.enabled && provider.last_used">
            <LastUsedBadge />
            <span
              :id="lastUsedLabelId"
              class="auth-visually-hidden"
            >Continue with {{ names[provider.id] }}, last used</span>
          </template>
          <template v-else-if="!provider.enabled && providers">
            <span
              class="provider-control__soon"
              aria-hidden="true"
            >Soon</span>
            <span
              :id="`${lastUsedLabelId}-${provider.id}`"
              class="auth-visually-hidden"
            >Coming soon</span>
          </template>
        </component>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import {
  orderProviders, providerIds, providerNames, startProvider,
  type BrandProvider, type Provider, type ProviderIntent
} from '../services/providers'
import LastUsedBadge from './LastUsedBadge.vue'
import ProviderMark from './ProviderMark.vue'

const placeholders: BrandProvider[] = providerIds.map(id => ({ id, enabled: false }))
let nextGridId = 0

export default defineComponent({
  name: 'ProviderGrid',
  components: { LastUsedBadge, ProviderMark },
  props: {
    providers: { type: Array as PropType<readonly Provider[]>, default: undefined },
    intent: { type: String as PropType<ProviderIntent>, required: true },
    returnTo: { type: String, default: undefined },
    loginHint: { type: String, default: undefined }
  },
  setup (props) {
    const grid = ref<HTMLElement>()
    const pending = ref<BrandProvider['id']>()
    const ordered = computed(() => props.providers ? orderProviders(props.providers) : placeholders)
    const lastUsedLabelId = `provider-label-${++nextGridId}`
    let observer: ResizeObserver | undefined
    let fontsReady = false

    function checkLabels () {
      const element = grid.value
      if (!element || !fontsReady) return
      // Measure with the width rule active again so a wider grid can restore full labels.
      element.classList.remove('names-only')
      const overflows = Array.from(element.querySelectorAll('button .pg-label'))
        .some(label => label.scrollWidth > label.clientWidth)
      element.classList.toggle('names-only', overflows)
    }

    function restoreFromCache (event: PageTransitionEvent) {
      if (event.persisted) pending.value = undefined
    }

    onMounted(async () => {
      window.addEventListener('pageshow', restoreFromCache)
      await document.fonts?.ready
      if (!grid.value) return
      fontsReady = true
      checkLabels()
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(checkLabels)
        observer.observe(grid.value)
      }
    })

    watch(ordered, () => { nextTick(checkLabels) })
    onBeforeUnmount(() => {
      window.removeEventListener('pageshow', restoreFromCache)
      fontsReady = false
      observer?.disconnect()
    })

    function activate (provider: BrandProvider) {
      if (!provider.enabled || pending.value) return
      pending.value = provider.id
      startProvider(provider.id, props.intent, { returnTo: props.returnTo, loginHint: props.loginHint })
    }

    return { grid, ordered, lastUsedLabelId, pending, activate, names: providerNames }
  }
})
</script>

<style scoped>
.provider-grid {
  width: 100%;
  container: provider-grid / inline-size;
}

.provider-grid__boxes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

@container provider-grid (min-width: 560px) {
  .provider-grid__boxes {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.provider-box {
  container: provider-box / inline-size;
}

.provider-control {
  --brand-white: #fff;
  --brand-black: #000;
  --brand-google-text: #1f1f1f;
  --brand-google-border: #dadce0;
  --brand-google-dark-border: #3c4043;
  --brand-github-bg: #24292f;
  --brand-microsoft-text: #5e5e5e;
  --brand-microsoft-border: #8c8c8c;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 100%;
  height: 46px;
  padding: 0 10px;
  gap: 10px;
  border: 0;
  border-radius: var(--m3d-radius-pill);
  font: 600 13.5px var(--m3d-font-sans);
}

.provider-control--google {
  border: 1px solid var(--brand-google-border);
  background: var(--brand-white);
  color: var(--brand-google-text);
}

.provider-control--github {
  background: var(--brand-github-bg);
  color: var(--brand-white);
}

.provider-control--microsoft {
  border: 1px solid var(--brand-microsoft-border);
  background: var(--brand-white);
  color: var(--brand-microsoft-text);
}

.provider-control--apple {
  background: var(--brand-black);
  color: var(--brand-white);
}

.theme--dark .provider-control--google {
  border-color: var(--brand-google-dark-border);
}

.theme--dark .provider-control--apple {
  background: var(--brand-white);
  color: var(--brand-black);
}

button.provider-control:enabled {
  cursor: pointer;
}

button.provider-control:enabled:hover {
  filter: brightness(0.96);
}

.theme--dark button.provider-control:enabled:hover {
  filter: brightness(1.12);
}

button.provider-control:enabled:active {
  transform: scale(var(--m3d-motion-press-scale, 0.95));
}

button.provider-control:focus-visible {
  outline: 3px solid var(--m3d-accent-text);
  outline-offset: 2px;
}

.provider-control--last {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--m3d-accent) 60%, transparent);
}

.provider-control__mark {
  flex: 0 0 18px;
}

.pg-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.provider-control__prefix {
  display: none;
}

@container provider-box (min-width: 232px) {
  .provider-grid:not(.names-only) .provider-control__prefix {
    display: inline;
  }
}

.provider-control[aria-disabled='true'] :is(.provider-control__mark, .pg-label) {
  opacity: 0.42;
  filter: saturate(0.4);
}

.provider-control__soon {
  position: absolute;
  top: -8px;
  right: 10px;
  padding: 0 6px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-surface);
  color: var(--m3d-text-muted);
  font: 600 11px / 16px var(--m3d-font-sans);
  letter-spacing: 0;
}

.provider-control__spinner {
  display: block;
  box-sizing: border-box;
  width: 18px;
  height: 18px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: provider-spin 700ms linear infinite;
}

@keyframes provider-spin {
  to { transform: rotate(1turn); }
}

@media (prefers-reduced-motion: reduce) {
  .provider-control__spinner {
    animation: none;
  }

  button.provider-control:enabled:active {
    transform: none;
  }
}
</style>
