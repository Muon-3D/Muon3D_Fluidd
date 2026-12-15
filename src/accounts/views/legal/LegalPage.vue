<template>
  <not-found v-if="!docId" />
  <div
    v-else
    class="legal"
    data-tid="legal-page"
  >
    <header class="legal__bar">
      <a
        class="legal__wordmark"
        :href="homeUrl"
        aria-label="MUON3D home"
        data-tid="legal-wordmark"
      >MUON3D</a>
      <span
        class="legal__rule"
        aria-hidden="true"
      />
      <span class="legal__section">Legal</span>
      <span class="legal__spacer" />
      <a
        class="legal__help"
        :href="helpUrl"
        target="_blank"
        rel="noopener"
      >Help ↗</a>
      <button
        v-if="fromSignup"
        type="button"
        class="legal__back"
        data-tid="legal-back"
        @click="backToSignUp"
      >
        ← Back to sign up
      </button>
    </header>

    <div class="legal__body">
      <nav
        class="legal__nav"
        aria-label="Legal pages"
        data-tid="legal-nav"
      >
        <h2 class="legal__group">
          Legal
        </h2>
        <router-link
          v-for="id in docIds"
          :key="id"
          :to="docLink(id)"
          class="legal__link"
          :aria-current="id === docId ? 'page' : undefined"
        >
          {{ names[id] }}
        </router-link>
        <template v-if="doc">
          <h2 class="legal__group">
            On this page
          </h2>
          <a
            v-for="s in doc.sections"
            :key="s.id"
            :href="`#${s.id}`"
            class="legal__link legal__link--section"
            :class="{ 'legal__link--on': s.id === activeSection }"
            :aria-current="s.id === activeSection ? 'location' : undefined"
          >{{ s.heading }}</a>
        </template>
      </nav>

      <main
        v-if="doc"
        class="legal__article"
      >
        <div class="legal__in">
          <span class="legal__eyebrow">{{ doc.eyebrow }}</span>
          <h1
            class="legal__h1"
            tabindex="-1"
          >
            {{ doc.title }}
          </h1>
          <span
            class="legal__meta"
            data-tid="legal-updated"
          >Last updated {{ updatedText }} · version {{ doc.version }}</span>
          <inline-alert
            v-if="doc.draft"
            variant="warning"
            class="legal__draft"
          >
            Draft. This text is being reviewed and may change.
          </inline-alert>

          <div class="legal__toc-phone">
            <button
              type="button"
              class="legal__toc-btn"
              :aria-expanded="tocOpen ? 'true' : 'false'"
              aria-controls="legal-toc-phone"
              data-tid="legal-toc-toggle"
              @click="tocOpen = !tocOpen"
            >
              On this page
            </button>
            <ul
              v-show="tocOpen"
              id="legal-toc-phone"
              class="legal__toc-list"
            >
              <li
                v-for="s in doc.sections"
                :key="s.id"
              >
                <a
                  :href="`#${s.id}`"
                  @click="tocOpen = false"
                >{{ s.heading }}</a>
              </li>
            </ul>
          </div>

          <p class="legal__summary">
            <b>In short:</b> {{ doc.summary }}
          </p>

          <section
            v-for="s in doc.sections"
            :id="s.id"
            :key="s.id"
            class="legal__sec"
            data-tid="legal-section"
          >
            <h2 class="legal__h2">
              {{ s.heading }}
            </h2>
            <p
              v-for="(p, i) in s.paragraphs"
              :key="i"
            >
              {{ p }}
            </p>
            <ul v-if="s.list">
              <li
                v-for="(item, i) in s.list"
                :key="i"
              >
                {{ item }}
              </li>
            </ul>
          </section>
        </div>
      </main>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import NotFound from '../NotFound.vue'
import InlineAlert from '../../components/InlineAlert.vue'
import { HELP_URL, HOME_URL } from '../../services/links'
import { LEGAL_DOC_IDS, LEGAL_NAV, isLegalDocId, loadLegalDoc, type LegalDocId } from './content'
import type { LegalDoc } from './content/types'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** "2026-11-30" as "30 November 2026". */
export function dateText (iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

/**
 * The legal pages (E02 5.8 / SPEC 7.19), opened in a new tab from the footer and the sign-up form: a table of
 * contents, a 70ch measure, the date and version, and a draft notice until legal review. The text is rendered as
 * text nodes only.
 */
export default defineComponent({
  name: 'LegalPage',
  components: { NotFound, InlineAlert },
  data () {
    return {
      doc: null as LegalDoc | null,
      activeSection: '',
      tocOpen: false,
      names: LEGAL_NAV,
      docIds: LEGAL_DOC_IDS,
      homeUrl: HOME_URL,
      helpUrl: HELP_URL,
      observer: null as IntersectionObserver | null
    }
  },
  computed: {
    docId (): LegalDocId | null {
      const id = this.$route.params.doc
      return isLegalDocId(id) ? id : null
    },
    fromSignup (): boolean {
      return this.$route.query.from === 'signup'
    },
    updatedText (): string {
      return this.doc ? dateText(this.doc.updated) : ''
    }
  },
  watch: {
    docId: { immediate: true, handler: 'load' }
  },
  beforeDestroy () {
    this.observer?.disconnect()
  },
  methods: {
    docLink (id: LegalDocId) {
      return { path: `/legal/${id}`, query: this.fromSignup ? { from: 'signup' } : {} }
    },
    async load () {
      this.observer?.disconnect()
      this.doc = null
      this.tocOpen = false
      const id = this.docId
      if (!id) return
      const doc = await loadLegalDoc(id)
      if (this.docId !== id) return
      this.doc = doc
      this.activeSection = doc.sections[0]?.id ?? ''
      document.title = `${doc.title} · MUON3D`
      await this.$nextTick()
      this.watchSections()
      const hash = this.$route.hash.slice(1)
      if (hash) document.getElementById(hash)?.scrollIntoView()
    },
    watchSections () {
      if (typeof IntersectionObserver === 'undefined') return
      const observer = new IntersectionObserver(entries => {
        const first = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (first) this.activeSection = first.target.id
      }, { rootMargin: '-10% 0px -70% 0px' })
      this.$el.querySelectorAll('[data-tid="legal-section"]').forEach(el => observer.observe(el))
      this.observer = observer
    },
    /** Opened by the sign-up form in its own tab: close it, and if the browser keeps it open, go to sign-up here. */
    backToSignUp () {
      window.close()
      setTimeout(() => { this.$router.push('/signup').catch(() => {}) }, 300)
    }
  }
})
</script>

<style lang="scss" scoped>
.legal {
  min-height: 100vh;
  background: var(--m3d-bg);
  color: var(--m3d-text);
}

.legal__bar {
  display: flex;
  align-items: center;
  gap: 14px;
  height: 56px;
  padding: 0 32px;
  border-bottom: 1px solid var(--m3d-border);
}

.legal__wordmark {
  color: var(--m3d-text);
  font: 18px / 20px var(--m3d-font-display);
  letter-spacing: 0;
  text-decoration: none;
}

.legal__rule {
  width: 1px;
  height: 20px;
  background: var(--m3d-border-strong);
}

.legal__section,
.legal__eyebrow,
.legal__meta {
  color: var(--m3d-text-muted);
  font-family: var(--m3d-font-mono);
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0;
  text-transform: none;
}

.legal__spacer {
  flex: 1 1 auto;
}

.legal__help {
  color: var(--m3d-text-muted);
  font-size: 13px;
  text-decoration: none;
}

.legal__back {
  height: 34px;
  padding: 0 14px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--m3d-accent) 14%, transparent);
  color: var(--m3d-accent-text);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.legal__body {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
}

.legal__nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 28px 20px 0 28px;
  border-right: 1px solid var(--m3d-border);
  font-size: 13px;
}

.legal__group {
  margin: 14px 0 6px;
  color: var(--m3d-text-muted);
  font-size: 13px;
  font-weight: 600;
}

.legal__group:first-child {
  margin-top: 0;
}

.legal__link {
  padding: 6px 10px;
  border-radius: 14px;
  color: var(--m3d-text);
  text-decoration: none;

  &[aria-current='page'] {
    background: var(--m3d-surface-2);
    font-weight: 600;
  }

  &--section {
    border-radius: 0;
    color: var(--m3d-text-muted);
  }

  &--on {
    box-shadow: inset 2px 0 0 var(--m3d-accent);
    color: var(--m3d-accent-text);
  }
}

.legal__article {
  padding: 36px 56px 64px;
}

.legal__in {
  max-width: 70ch;
  font-size: 15px;
  line-height: 1.65;
}

.legal__h1 {
  margin: 6px 0 4px;
  font-size: 26px;
  font-weight: 700;
  line-height: 1.2;
}

.legal__draft {
  margin: 14px 0;
}

.legal__summary {
  margin: 14px 0 0;
  padding: 14px 18px;
  border-radius: 22px;
  background: var(--m3d-surface-2);
  font-size: 14px;
  line-height: 1.55;
}

.legal__h2 {
  margin: 24px 0 8px;
  font-size: 17px;
  font-weight: 600;
  line-height: 24px;
  scroll-margin-top: 72px;
}

.legal__sec p {
  margin: 0 0 12px;
}

.legal__sec ul {
  padding-left: 20px;
}

.legal__toc-phone {
  display: none;
}

@media (max-width: 767px) {
  .legal__bar {
    padding: 0 16px;
  }

  .legal__help {
    display: none;
  }

  .legal__body {
    grid-template-columns: minmax(0, 1fr);
  }

  .legal__nav {
    display: none;
  }

  .legal__article {
    padding: 24px 20px 48px;
  }

  .legal__toc-phone {
    display: block;
    margin: 8px 0;
  }

  .legal__toc-btn {
    background: transparent;
    border: 0;
    padding: 6px 0;
    color: var(--m3d-accent-text);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }

  .legal__toc-list {
    margin: 4px 0 0;
    padding-left: 18px;
    font-size: 14px;
  }
}
</style>
