<template>
  <main
    ref="page"
    class="auth-page"
    :class="{ 'auth-page--form-only': !showArt, 'auth-page--gate': art === 'gate' }"
  >
    <LinkWaitArt
      v-if="showArt && art === 'signin' && step === 'wait' && wait"
      :wait="wait"
    />
    <ArtPanel
      v-else-if="showArt"
      :family="art"
      :step="step"
    />
    <div class="auth-form-scroll">
      <div
        class="auth-form"
        :class="{ 'auth-form--dense': dense }"
      >
        <div class="auth-col">
          <a
            class="auth-wordmark"
            :href="homeUrl"
            aria-label="MUON3D home"
          >MUON3D</a>
          <slot :fade-out-and-go="fadeOutAndGo" />
          <footer class="auth-foot">
            <a
              v-for="link in links"
              :key="link.href"
              :href="link.href"
              target="_blank"
              rel="noopener"
            >
              {{ link.label }}
              <span
                aria-hidden="true"
                class="auth-foot-arrow"
              />
              <span class="auth-visually-hidden">↗ (opens in a new tab)</span>
            </a>
          </footer>
        </div>
      </div>
    </div>
  </main>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, ref, type PropType } from 'vue'
import ArtPanel, { type ArtFamily, type ArtStep } from './ArtPanel.vue'
import LinkWaitArt from './LinkWaitArt.vue'
import type { LinkWait } from './screens/link-wait'
import { useAuthHandoff } from './AuthScreens.vue'
import { HELP_URL, HOME_URL, PRIVACY_URL, TERMS_URL } from '../services/links'

const links = [
  { label: 'Privacy', href: PRIVACY_URL },
  { label: 'Terms', href: TERMS_URL },
  { label: 'Help', href: HELP_URL }
]

export default defineComponent({
  name: 'AuthLayout',
  components: { ArtPanel, LinkWaitArt },
  props: {
    /** `gate`: a staff page. It shows the workshop, and on a phone only the form. */
    art: {
      type: String as PropType<ArtFamily>,
      default: 'signin'
    },
    step: {
      type: String as PropType<ArtStep>,
      default: 'choose'
    },
    wait: { type: Object as PropType<LinkWait>, default: undefined },
    dense: Boolean
  },
  setup (props) {
    const page = ref<HTMLElement>()
    // Staff pages only. Not just hidden: a phone doesn't load the drawing either.
    const phone = props.art === 'gate' ? window.matchMedia?.('(width < 768px)') : undefined
    const isPhone = ref(!!phone?.matches)
    const resized = () => { isPhone.value = !!phone?.matches }
    onMounted(() => phone?.addEventListener?.('change', resized))
    onBeforeUnmount(() => phone?.removeEventListener?.('change', resized))
    const showArt = computed(() => !isPhone.value)
    return { page, showArt, links, homeUrl: HOME_URL, fadeOutAndGo: useAuthHandoff(page) }
  }
})
</script>

<style lang="scss" scoped>
.auth-page {
  display: grid;
  grid-template-columns: 42% minmax(0, 1fr);
  height: 100dvh;
  min-height: 640px;
}

.auth-form-scroll {
  overflow: auto;
}

.auth-form {
  position: relative;
  box-sizing: border-box;
  min-height: 100%;
  padding: 64px 48px 96px 96px;
}

.auth-col {
  display: flex;
  flex-direction: column;
  width: 420px;
  max-width: 100%;
  gap: var(--auth-gap, 16px);
}

.auth-wordmark {
  align-self: flex-start;
  margin-bottom: 32px;
  border-radius: 4px;
  color: var(--m3d-text);
  font: 400 15px / 16px var(--m3d-font-display);
  letter-spacing: 0.24em;
  text-decoration: none;
}

.auth-page--gate ::v-deep .staff-place {
  margin: 0 0 -8px;
  color: var(--m3d-accent-text);
  font-weight: 500;
  font-size: 12px;
  line-height: 16px;
}

.theme--light .auth-page--gate ::v-deep .a-btn--primary {
  background: color-mix(in srgb, var(--m3d-accent) 96%, black);
  color: white;
}

.auth-page--gate {
  .auth-foot-arrow {
    display: none;
  }

  ::v-deep .a-btn {
    height: 44px;

    @media (width < 768px) {
      height: 50px;
      font-size: 15px;
    }
  }
}

// One focus style: an outline ring for keyboard focus only, never a box-shadow as well.
.auth-col a.auth-wordmark:focus {
  outline: none;
}

.auth-col a.auth-wordmark:focus-visible {
  outline: 3px solid var(--m3d-focus-ring);
  outline-offset: 2px;
  box-shadow: none;
}

.auth-form--dense {
  --auth-gap: 12px;
  --auth-field-gap: 6px;
}

.auth-form--dense .auth-wordmark {
  margin-bottom: 20px;
}

.auth-foot {
  position: absolute;
  bottom: 24px;
  left: 96px;
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 12px;

  a {
    display: inline-flex;
    align-items: center;
    min-height: 24px;
    color: var(--m3d-text-muted);
    text-decoration: none;

    &:hover,
    &:focus-visible {
      color: var(--m3d-accent-text);
      text-decoration: underline;
    }
  }
}

.auth-foot-arrow {
  width: 8px;
  height: 8px;
  margin-inline-start: 3px;
  background: currentColor;
  clip-path: polygon(35% 0, 100% 0, 100% 65%, 85% 65%, 85% 24%, 10% 100%, 0 90%, 76% 15%, 35% 15%);
}

@media (768px <= width < 1024px) {
  .auth-page {
    grid-template-columns: 38% minmax(0, 1fr);
  }

  .auth-form {
    padding: 48px 40px 96px 48px;
  }

  .auth-foot {
    left: 48px;
  }
}

@media (width < 768px) {
  .auth-page {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 160px auto;
    height: auto;
    min-height: 100dvh;
  }

  .auth-page--form-only {
    grid-template-rows: auto;
  }

  .auth-form-scroll {
    overflow: visible;
  }

  .auth-form {
    padding: 24px 20px 32px;
  }

  .auth-col {
    width: 100%;
  }

  .auth-wordmark {
    margin-bottom: 24px;
  }

  .auth-foot {
    position: static;
    margin-top: calc(32px - var(--auth-gap, 16px));
  }
}
</style>
