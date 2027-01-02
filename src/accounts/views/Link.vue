<template>
  <AuthLayout
    v-slot="{ fadeOutAndGo }"
    :step="scene"
    :wait="wait"
  >
    <div
      v-if="state === 'loading'"
      class="link-skeleton"
      aria-hidden="true"
    >
      <span /><span /><span />
    </div>

    <template v-else-if="state === 'card' && info">
      <ProductTile
        :client-id="info.client_id || ''"
        :name="info.client_name || ''"
      />
      <h1
        class="auth-h1 s"
        tabindex="-1"
      >
        Sign in as <b>{{ info.masked_email }}</b>
      </h1>
      <div class="link-card">
        <span class="link-card__label">Requested from</span>
        <span class="link-card__value">{{ requestedFrom }}</span>
      </div>
      <InlineAlert
        v-if="issue"
        :variant="issue.kind === 'limited' ? 'warning' : 'danger'"
        :code="'code' in issue ? issue.code : undefined"
        :request-id="'requestId' in issue ? issue.requestId || undefined : undefined"
      >
        {{ issue.kind === 'offline' ? offlineCopy : serverCopy }}
      </InlineAlert>
      <AuthButton
        :loading="busy"
        :disabled="cancelling"
        @click="redeem"
      >
        Continue
      </AuthButton>
      <AuthButton
        variant="quiet"
        :disabled="busy"
        :loading="cancelling"
        @click="cancel"
      >
        This wasn't me
      </AuthButton>
    </template>

    <TwoStepScreen
      v-else-if="state === 'mfa' && challenge"
      :mfa-token="challenge.token"
      :received-at="challenge.receivedAt"
      method="link"
      origin="link"
      :masked-email="info?.masked_email || ''"
      @back="backToSignIn"
      @cancel="state = 'card'"
      @done="signedIn"
    />

    <template v-else-if="state === 'done'">
      <ProductTile
        :client-id="info?.client_id || ''"
      />
      <h1
        class="auth-h1"
        tabindex="-1"
      >
        You're signed in to {{ clientLabel }}
      </h1>
      <InlineAlert
        v-if="issue"
        variant="danger"
        :code="'code' in issue ? issue.code : undefined"
        :request-id="'requestId' in issue ? issue.requestId || undefined : undefined"
      >
        <template v-if="issue.kind === 'suspended'">
          This account is suspended. Contact us through <a
            class="auth-link"
            :href="help"
          >Help</a>.
        </template>
        <template v-else>
          {{ issue.kind === 'offline' ? offlineCopy : serverCopy }}
        </template>
      </InlineAlert>
      <AuthButton
        :loading="busy"
        @click="open(fadeOutAndGo)"
      >
        {{ info?.client_name ? `Open ${info.client_name}` : 'Go to your account' }}
      </AuthButton>
      <p class="auth-text">
        You can close this tab.
      </p>
    </template>

    <LinkLimitScreen
      v-else-if="state === 'limit'"
      :wait="wait"
      :passkey="hasWebAuthn"
      password
      :busy="busy"
      @passkey="useMethod('passkey')"
      @password="useMethod('password')"
      @resend="sendNew"
    >
      <InlineAlert
        v-if="issue"
        variant="danger"
      >
        {{ issue.kind === 'offline' ? offlineCopy : serverCopy }}
      </InlineAlert>
    </LinkLimitScreen>

    <template v-else>
      <h1
        class="auth-h1"
        tabindex="-1"
      >
        {{ failHeading }}
      </h1>
      <p class="auth-text">
        Links work once, for 15 minutes.
      </p>
      <InlineAlert
        v-if="issue"
        variant="danger"
        :code="'code' in issue ? issue.code : undefined"
        :request-id="'requestId' in issue ? issue.requestId || undefined : undefined"
      >
        {{ issue.kind === 'offline' ? offlineCopy : serverCopy }}
      </InlineAlert>
      <template v-if="resent">
        <p
          class="auth-text"
          role="status"
        >
          We've sent a new link to {{ maskedEmail }}.
        </p>
      </template>
      <template v-else-if="maskedEmail">
        <AuthButton
          :loading="busy"
          @click="sendNew"
        >
          Send a new link
        </AuthButton>
        <p class="auth-text auth-small link-goes-to">
          It goes to {{ maskedEmail }}.
        </p>
      </template>
      <AuthButton
        variant="secondary"
        @click="toSignIn"
      >
        Sign in another way
      </AuthButton>
    </template>
  </AuthLayout>
</template>

<script lang="ts">
import { computed, defineComponent, getCurrentInstance, onBeforeUnmount, onMounted, ref } from 'vue'
import AuthButton from '../components/AuthButton.vue'
import AuthLayout from '../components/AuthLayout.vue'
import LinkLimitScreen from '../components/screens/LinkLimitScreen.vue'
import { useLinkWait } from '../components/screens/link-wait'
import InlineAlert from '../components/InlineAlert.vue'
import ProductTile from '../components/ProductTile.vue'
import TwoStepScreen from '../components/screens/TwoStepScreen.vue'
import { ApiProblem, apiFetch } from '../services/api'
import { clientName } from '../services/clients'
import { HELP_URL } from '../services/links'
import { setCancelTicket } from '../services/link-cancel'
import { parseReturn, safeReturn } from '../services/return'
import {
  clearPendingSession, finishSignIn, handoffEnded, signInIssue, type AuthIssue, type MfaBack, type SignInSession
} from '../services/session'

interface LinkInfo {
  masked_email: string
  client_id: string | null
  client_name: string | null
  requested_at: string
  requested_from: { label: string, place: string | null }
}

type State = 'loading' | 'card' | 'mfa' | 'done' | 'limit' | 'failed'
type Failure = 'link_expired' | 'link_used' | 'link_unknown'

const offlineCopy = "You're offline. Check your connection and try again."
const serverCopy = 'Something went wrong on our side. Try again.'
const failHeadings: Record<Failure, string> = {
  link_expired: 'This link has expired',
  link_used: 'This link has already been used',
  link_unknown: "This link doesn't work"
}

function relativeTime (iso: string): string {
  const seconds = Math.round((Date.parse(iso) - Date.now()) / 1000)
  if (!Number.isFinite(seconds)) return ''
  const format = new Intl.RelativeTimeFormat(undefined, { style: 'short' })
  const minutes = Math.round(seconds / 60)
  if (Math.abs(seconds) < 60) return format.format(Math.min(0, seconds), 'second')
  if (Math.abs(minutes) < 60) return format.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  return Math.abs(hours) < 48 ? format.format(hours, 'hour') : format.format(Math.round(hours / 24), 'day')
}

export default defineComponent({
  name: 'LinkLanding',
  components: { AuthButton, AuthLayout, LinkLimitScreen, InlineAlert, ProductTile, TwoStepScreen },
  setup () {
    const vm = getCurrentInstance()!.proxy

    // SPEC 7.12: keep the token in memory and take it out of the address before any request.
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const token = hash.get('token') || ''
    const continuePath = parseReturn({ return: hash.get('continue') ?? undefined })
    window.history.replaceState(null, '', '/link')

    const state = ref<State>('loading')
    const failure = ref<Failure>('link_unknown')
    const maskedEmail = ref('')
    const info = ref<LinkInfo | null>(null)
    const issue = ref<AuthIssue | null>(null)
    const busy = ref(false)
    const cancelling = ref(false)
    const resent = ref(false)
    const { startWait, wait } = useLinkWait()
    const hasWebAuthn = typeof window.PublicKeyCredential !== 'undefined'
    const challenge = ref<{ token: string, receivedAt: number } | null>(null)
    let session: SignInSession | null = null
    let mounted = true

    const scene = computed(() => {
      if (state.value === 'limit') return 'wait'
      if (state.value === 'failed' && !resent.value) return 'error'
      if (state.value === 'mfa' || resent.value) return 'code'
      return 'done'
    })
    const failHeading = computed(() => failHeadings[failure.value])
    const clientLabel = computed(() => info.value?.client_name || 'your MUON3D account')
    const requestedFrom = computed(() => {
      if (!info.value) return ''
      const from = info.value.requested_from
      return [from.label, from.place, relativeTime(info.value.requested_at)].filter(Boolean).join(' · ')
    })
    const signInTarget = computed(() => ({
      path: '/signin',
      query: {
        ...(info.value?.client_id ? { client: info.value.client_id } : {}),
        ...(continuePath ? { return: continuePath } : {})
      }
    }))

    function fail (error: unknown) {
      issue.value = signInIssue(error, false)
    }

    function problemState (error: ApiProblem) {
      const masked = error.ext.masked_email
      maskedEmail.value = typeof masked === 'string' ? masked : ''
      failure.value = error.code === 'link_expired' || error.code === 'link_used' ? error.code : 'link_unknown'
      state.value = 'failed'
    }

    onMounted(async () => {
      document.title = 'Sign in · MUON3D'
      if (!token) {
        state.value = 'failed'
        return
      }
      try {
        const result = await apiFetch<LinkInfo>('/v1/auth/magic-link/info', { method: 'POST', body: { token } })
        if (!mounted) return
        info.value = { ...result, client_name: clientName(result.client_id, result.client_name) }
        state.value = 'card'
      } catch (error) {
        if (!mounted) return
        if (error instanceof ApiProblem && error.status === 410) problemState(error)
        else { state.value = 'failed'; fail(error) }
      }
    })
    onBeforeUnmount(() => { mounted = false })

    async function redeem () {
      if (busy.value || cancelling.value) return
      busy.value = true
      issue.value = null
      try {
        session = await apiFetch<SignInSession>('/v1/auth/magic-link/redeem', { method: 'POST', body: { token, device: 'accounts-web' } })
        if (mounted) state.value = 'done'
      } catch (error) {
        if (!mounted) return
        if (error instanceof ApiProblem && error.status === 403 && typeof error.ext.mfa_token === 'string' && error.ext.mfa_token) {
          challenge.value = { token: error.ext.mfa_token, receivedAt: Date.now() }
          state.value = 'mfa'
        } else if (error instanceof ApiProblem && error.status === 401) {
          failure.value = 'link_unknown'
          maskedEmail.value = ''
          state.value = 'failed'
        } else {
          fail(error)
        }
      } finally {
        busy.value = false
      }
    }

    async function cancel () {
      if (busy.value || cancelling.value) return
      cancelling.value = true
      issue.value = null
      try {
        const result = await apiFetch<{ reset_ticket?: string }>('/v1/auth/magic-link/cancel', { method: 'POST', body: { token } })
        setCancelTicket(result?.reset_ticket ?? null, info.value?.masked_email ?? '', continuePath)
        if (mounted) await vm.$router.push('/link/cancelled')
      } catch (error) {
        if (!mounted) return
        if (error instanceof ApiProblem && error.status === 410) problemState(error)
        else fail(error)
      } finally {
        cancelling.value = false
      }
    }

    function signedIn (result: SignInSession) {
      session = result
      state.value = 'done'
    }

    function backToSignIn ({ reason }: MfaBack) {
      vm.$router.replace({
        path: '/signin',
        query: {
          ...signInTarget.value.query,
          error: reason === 'took_long' ? 'two_step_timeout' : 'two_step_tries'
        }
      })
    }

    async function open (go: (url: string) => void) {
      if (!session || busy.value) return
      busy.value = true
      issue.value = null
      const continueTo = safeReturn(continuePath, info.value?.client_id ?? null)
      try {
        await finishSignIn(session, 'link', {
          go,
          active: () => mounted,
          next: continueTo,
          stepUp: false,
          verify: () => { vm.$router.push('/signup/verify') }
        })
      } catch (error) {
        if (!mounted) return
        if (handoffEnded(error)) {
          session = null
          clearPendingSession()
          vm.$router.push({ name: 'SignIn', params: { continueTo }, query: { error: 'handoff_expired' } })
          return
        }
        fail(error)
      } finally {
        busy.value = false
      }
    }

    function useMethod (method: 'password' | 'passkey') {
      vm.$router.push({ name: 'SignIn', params: { method }, query: signInTarget.value.query })
    }

    async function sendNew () {
      if (busy.value || (state.value === 'limit' && wait.value.remaining)) return
      busy.value = true
      issue.value = null
      try {
        await apiFetch('/v1/auth/magic-link/resend', { method: 'POST', body: { token } })
        if (mounted) {
          resent.value = true
          state.value = 'failed'
        }
      } catch (error) {
        if (!mounted) return
        if (error instanceof ApiProblem && error.status === 429) {
          startWait(error.retryAfterS ?? 60)
          state.value = 'limit'
        } else {
          fail(error)
        }
      } finally {
        busy.value = false
      }
    }

    function toSignIn () {
      vm.$router.push(signInTarget.value)
    }

    return {
      backToSignIn,
      busy,
      cancel,
      cancelling,
      challenge,
      clientLabel,
      failHeading,
      help: HELP_URL,
      info,
      issue,
      hasWebAuthn,
      useMethod,
      wait,
      maskedEmail,
      offlineCopy,
      open,
      redeem,
      requestedFrom,
      resent,
      scene,
      sendNew,
      serverCopy,
      signedIn,
      signInTarget,
      state,
      toSignIn
    }
  }
})
</script>

<style scoped>
.link-skeleton {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.link-skeleton span {
  height: 48px;
  border-radius: var(--m3d-radius-sm);
  background: var(--m3d-fill-2);
}

.link-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 16px;
  border-radius: var(--m3d-radius-md);
  background: var(--m3d-surface);
}

.link-card__label {
  color: var(--m3d-text-muted);
  font: 500 12px / 16px var(--m3d-font-sans);
  letter-spacing: 0;
}

.link-card__value {
  color: var(--m3d-text);
  font-size: 14px;
  line-height: 20px;
}

.link-goes-to {
  margin-top: -4px;
}
</style>
