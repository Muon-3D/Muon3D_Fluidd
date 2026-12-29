<template>
  <AuthLayout
    v-slot="{ fadeOutAndGo }"
    step="done"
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
      <span v-if="first">Welcome, {{ first }}</span><span v-if="first">. </span>Your MUON3D account is ready.
    </p>
    <div class="welcome-tiles">
      <a
        class="welcome-tile welcome-tile--printer"
        :href="printerUrl"
        target="_blank"
        rel="noopener"
      >
        <svg
          class="welcome-symbol"
          viewBox="0 0 24 24"
          width="22"
          height="22"
          aria-hidden="true"
        ><path :d="plusIcon" /></svg>
        <b>Add a printer<span class="auth-visually-hidden"> (opens in a new tab)</span></b>
        <span>Find one on this network</span>
      </a>
      <a
        class="welcome-tile"
        :href="libraryUrl"
        target="_blank"
        rel="noopener"
      >
        <svg
          class="welcome-symbol"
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
        <qrcode-vue
          class="welcome-qr"
          :value="qrUrl"
          :size="46"
          render-as="svg"
          level="M"
          aria-hidden="true"
        />
        <b>Get the app<span class="auth-visually-hidden"> (opens in a new tab)</span></b>
        <span>Scan with your phone</span>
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
import { mdiBookOpenPageVariantOutline, mdiPlus } from '@mdi/js'
import { computed, defineComponent, getCurrentInstance, onMounted, ref } from 'vue'
import AuthButton from '../components/AuthButton.vue'
import AuthLayout from '../components/AuthLayout.vue'
import InlineAlert from '../components/InlineAlert.vue'
import { getClient } from '../services/clients'
import { FIND_PRINTER_URL, HELP_URL } from '../services/links'
import { clientIdOf, parseReturn, safeReturn } from '../services/return'
import { ApiProblem } from '../services/api'
import { clearPendingSession, getPendingSession, retryHandoff, signInIssue, type AuthIssue } from '../services/session'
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
  components: { AuthButton, AuthLayout, InlineAlert, QrcodeVue: () => import('qrcode.vue') },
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
    const heading = "You're signed in"
    const continueLabel = computed(() => clientName.value ? `Continue to ${clientName.value}` : 'Go to your account')

    onMounted(async () => {
      document.title = heading + ' · MUON3D'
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
        if (error instanceof ApiProblem && (error.status === 401 || (error.status === 403 && !error.ext.staff_suspended))) {
          clearPendingSession()
          const continueTo = safeReturn(returnTo, registeredClient.value)
          vm.$router.push({ name: 'SignIn', params: { continueTo }, query: { error: 'handoff_expired' } })
          return
        }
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
      first,
      plusIcon: mdiPlus,
      printerUrl: FIND_PRINTER_URL,
      qrUrl: APP_LANDING_URL,
      serverCopy
    }
  }
})
</script>

<style scoped>
.welcome-tiles {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.welcome-tile {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  min-height: 130px;
  padding: 16px;
  gap: 8px;
  border-radius: 22px;
  background: var(--m3d-surface);
  color: var(--m3d-text-muted);
  font-size: 12.5px;
  line-height: 18px;
  overflow-wrap: anywhere;
  text-decoration: none;
}

.welcome-tile--printer {
  box-shadow: 0 0 0 2px var(--m3d-accent);
}

.welcome-symbol {
  fill: var(--m3d-accent-text);
}

.welcome-qr {
  align-self: flex-start;
  padding: 8px;
  border-radius: 10px;
  background: white;
  line-height: 0;
}

.welcome-tile b {
  color: var(--m3d-text);
  font-size: 14px;
  font-weight: 600;
}

.welcome-tile:hover {
  background: var(--m3d-fill);
}

.welcome-tile:focus-visible {
  outline: 3px solid var(--m3d-accent-text);
  outline-offset: 3px;
}

@media (width < 768px) {
  .welcome-tiles {
    grid-template-columns: minmax(0, 1fr);
  }

  .welcome-tile {
    display: grid;
    grid-template-columns: 62px 1fr;
    align-content: center;
    row-gap: 4px;
    min-height: 94px;
  }

  .welcome-symbol,
  .welcome-qr {
    grid-row: 1 / 3;
    place-self: center;
  }

  .welcome-tile b {
    align-self: end;
  }
}
</style>
