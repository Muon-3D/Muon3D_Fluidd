<template>
  <AuthLayout
    v-slot="{ fadeOutAndGo }"
    step="done"
    dense
  >
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      {{ heading }}
    </h1>
    <p
      v-if="notice"
      class="auth-text"
      role="status"
    >
      {{ notice }}
    </p>
    <p class="auth-text">
      Your MUON3D account is ready.
    </p>
    <div class="welcome-tiles">
      <a
        class="welcome-tile"
        :href="libraryUrl"
        target="_blank"
        rel="noopener"
      >
        <svg
          viewBox="0 0 24 24"
          width="26"
          height="26"
          aria-hidden="true"
        ><path :d="libraryIcon" /></svg>
        <b>Browse the Library ↗<span class="auth-visually-hidden"> (opens in a new tab)</span></b>
        <span>Models that print well on an M1</span>
      </a>
      <a
        class="welcome-tile"
        :href="appUrl"
        target="_blank"
        rel="noopener"
      >
        <svg
          viewBox="0 0 24 24"
          width="26"
          height="26"
          aria-hidden="true"
        ><path :d="phoneIcon" /></svg>
        <b>Get the app<span class="auth-visually-hidden"> (opens in a new tab)</span></b>
        <span>Open the store</span>
      </a>
    </div>
    <InlineAlert
      v-if="issue"
      :variant="issue.kind === 'limited' ? 'warning' : 'danger'"
      :code="issue.code"
      :request-id="issue.requestId || undefined"
    >
      <template v-if="issue.kind === 'suspended'">
        This account is suspended. Contact us through <a
          class="auth-link"
          :href="help"
        >Help</a>.
      </template>
      <template v-else-if="issue.kind === 'offline'">
        {{ offlineCopy }}
      </template>
      <template v-else>
        {{ serverCopy }}
      </template>
    </InlineAlert>
    <AuthButton
      variant="secondary"
      :loading="busy"
      :disabled="!clientChecked"
      @click="goOn(fadeOutAndGo)"
    >
      {{ continueLabel }}
    </AuthButton>
  </AuthLayout>
</template>

<script lang="ts">
import { mdiBookOpenPageVariantOutline, mdiCellphone } from '@mdi/js'
import { computed, defineComponent, getCurrentInstance, onMounted, ref } from 'vue'
import AuthButton from '../components/AuthButton.vue'
import AuthLayout from '../components/AuthLayout.vue'
import InlineAlert from '../components/InlineAlert.vue'
import { getClient } from '../services/clients'
import { HELP_URL } from '../services/links'
import { clientIdOf, parseReturn, safeReturn } from '../services/return'
import { getPendingSession, retryHandoff, signInIssue, type AuthIssue } from '../services/session'
import { firstName, takeWelcomeNotice } from '../services/signup'
import { APP_LANDING_URL, APP_STORE_URL, PLAY_STORE_URL } from '@/services/suite/app-links'

const LIBRARY_URL = 'https://library.muon3d.com'
const offlineCopy = "You're offline. Check your connection and try again."
const serverCopy = 'Something went wrong on our side. Try again.'

const CLIENT_LOOKUP_MS = 8000

function appLink (): string {
  const agent = navigator.userAgent
  if (/iPhone|iPad/.test(agent)) return APP_STORE_URL
  if (/Android/.test(agent)) return PLAY_STORE_URL
  return APP_LANDING_URL
}

export default defineComponent({
  name: 'WelcomeScreen',
  components: { AuthButton, AuthLayout, InlineAlert },
  setup () {
    const vm = getCurrentInstance()!.proxy
    const query = vm.$route.query
    const returnTo = parseReturn(query)
    const clientId = clientIdOf(query)
    const first = firstName(getPendingSession()?.account.name ?? '')
    const clientName = ref('')
    const clientChecked = ref(!clientId)
    const registeredClient = ref<string | null>(null)
    const issue = ref<AuthIssue | null>(null)
    const busy = ref(false)
    const notice = takeWelcomeNotice()
    const heading = first ? `Welcome, ${first}` : 'Welcome'
    const continueLabel = computed(() => clientName.value ? `Continue to ${clientName.value}` : 'Go to your account')

    onMounted(async () => {
      document.title = 'Welcome · MUON3D'
      if (!clientId) return
      // A slow or hung lookup must not leave Continue disabled: after CLIENT_LOOKUP_MS fall back to the account page.
      const timer = new AbortController()
      const timeout = setTimeout(() => timer.abort(), CLIENT_LOOKUP_MS)
      try {
        const client = await getClient(clientId, timer.signal)
        registeredClient.value = client?.id ?? null
        clientName.value = client?.name ?? ''
      } catch { /* the account page is the safe default */ } finally {
        clearTimeout(timeout)
      }
      clientChecked.value = true
    })

    async function goOn (go: (url: string) => void) {
      if (busy.value) return
      busy.value = true
      issue.value = null
      try {
        await retryHandoff({ go, next: safeReturn(returnTo, registeredClient.value) })
      } catch (error) {
        issue.value = signInIssue(error, false)
      } finally {
        busy.value = false
      }
    }

    return {
      appUrl: appLink(),
      busy,
      clientChecked,
      continueLabel,
      goOn,
      heading,
      help: HELP_URL,
      issue,
      libraryIcon: mdiBookOpenPageVariantOutline,
      libraryUrl: LIBRARY_URL,
      notice,
      offlineCopy,
      phoneIcon: mdiCellphone,
      serverCopy
    }
  }
})
</script>

<style scoped>
.welcome-tiles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.welcome-tile {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  min-height: 130px;
  padding: 16px;
  gap: 8px;
  border-radius: var(--m3d-radius-md);
  background: var(--m3d-surface);
  color: var(--m3d-text-muted);
  font-size: 13px;
  line-height: 18px;
  text-decoration: none;
}

.welcome-tile svg {
  fill: var(--m3d-accent);
}

.welcome-tile b {
  color: var(--m3d-text);
  font-size: 14px;
  font-weight: 600;
}

.welcome-tile:hover {
  background: var(--m3d-surface-2);
}

@media (width < 768px) {
  .welcome-tiles {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
