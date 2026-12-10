<template>
  <AuthLayout
    ref="layout"
    step="choose"
  >
    <AuthScreens
      ref="screens"
      initial-screen="wait"
      :track-history="false"
      :focus-inputs="false"
      @screen-change="setScreen"
    >
      <TwoStepScreen
        v-if="challenge"
        :key="challenge.receivedAt"
        :mfa-token="challenge.token"
        :received-at="challenge.receivedAt"
        :method="method"
        origin="provider"
        :masked-email="challenge.maskedEmail"
        @back="endChallenge"
        @cancel="leave()"
        @change="leave()"
        @done="finishMfa"
      />
      <template v-else>
        <h1
          class="auth-h1"
          tabindex="-1"
        >
          Signing you in…
        </h1>
        <InlineAlert
          v-if="issue || slow"
          :variant="issue ? 'danger' : 'warning'"
          :code="issue?.code"
          :request-id="issue?.requestId || undefined"
        >
          <template v-if="issue?.kind === 'limited'">
            Too many tries. Wait a moment, then try again.
          </template>
          <template v-else-if="issue?.kind === 'offline'">
            {{ offlineCopy }}
          </template>
          <template v-else-if="issue?.kind === 'suspended'">
            This account is suspended. Contact us through <a
              class="auth-link"
              :href="help"
            >Help</a>.
          </template>
          <template v-else-if="issue">
            {{ serverCopy }}
          </template>
          <template v-else>
            This is taking longer than usual.
          </template>
          <AuthButton
            v-if="issue?.kind !== 'suspended'"
            variant="link"
            @click="retry"
          >
            Try again
          </AuthButton>
        </InlineAlert>
        <AuthButton
          v-if="issue || slow"
          variant="link"
          class="finish-alternative auth-small"
          @click="leave()"
        >
          Sign in another way
        </AuthButton>
      </template>
    </AuthScreens>
  </AuthLayout>
</template>

<script lang="ts">
import { computed, defineComponent, getCurrentInstance, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import AuthButton from '../components/AuthButton.vue'
import AuthLayout from '../components/AuthLayout.vue'
import AuthScreens from '../components/AuthScreens.vue'
import InlineAlert from '../components/InlineAlert.vue'
import TwoStepScreen from '../components/screens/TwoStepScreen.vue'
import { ApiProblem, apiFetch } from '../services/api'
import { getClient } from '../services/clients'
import { HELP_URL } from '../services/links'
import { providerIds } from '../services/providers'
import { clientIdOf, parseReturn, safeReturn } from '../services/return'
import {
  clearPendingSession, finishSignIn, getPendingSession, retryHandoff, signInIssue,
  type AuthIssue, type MfaBack, type SignInMethod, type SignInSession
} from '../services/session'

const SLOW_AFTER_MS = 10_000
const offlineCopy = "You're offline. Check your connection and try again."
const serverCopy = 'Something went wrong on our side. Try again.'
// The server mints 32 random bytes as unpadded base64url.
const TICKET = /^[A-Za-z0-9_-]{16,128}$/

type Challenge = { token: string, receivedAt: number, maskedEmail: string }

/**
 * Reads the one-time ticket from the URL fragment and removes the fragment
 * before anything else runs, so the ticket never stays in the address bar,
 * history entry, referrer or a screenshot. It lives only in this closure.
 */
function takeTicket () {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const ticket = params.get('t')
  const provider = providerIds.find(id => id === params.get('provider'))
  if (window.location.hash) {
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  }
  return { ticket: ticket && TICKET.test(ticket) ? ticket : null, provider }
}

export default defineComponent({
  name: 'SignInFinish',
  components: { AuthButton, AuthLayout, AuthScreens, InlineAlert, TwoStepScreen },
  setup () {
    const vm = getCurrentInstance()!.proxy
    const query = vm.$route.query
    const { provider, ticket: first } = takeTicket()
    let ticket = first
    const returnTo = parseReturn(query)
    const clientId = clientIdOf({ return: query.return })
    const method: SignInMethod = provider ?? 'provider'
    const layout = ref<InstanceType<typeof AuthLayout>>()
    const screens = ref<InstanceType<typeof AuthScreens>>()
    const challenge = ref<Challenge | null>(null)
    const issue = ref<AuthIssue | null>(null)
    const slow = ref(false)
    const busy = ref(false)
    const handoffReady = computed(() => !!getPendingSession())
    let version = 0
    let mounted = true
    let slowTimer: number | undefined
    let next: string | null = null
    // The session from the finish call (or the code step), kept in this closure only.
    let held: SignInSession | null = null

    function leave (error?: string) {
      version++
      ticket = null
      held = null
      clearPendingSession()
      const params: Record<string, string> = {}
      if (error) params.error = error
      if (error === 'provider_failed' && provider) params.provider = provider
      if (returnTo) params.return = returnTo
      return vm.$router.replace({ path: '/signin', query: params })
    }

    function go (url: string) {
      layout.value?.fadeOutAndGo(url)
    }

    function setScreen () {
      document.title = 'Signing you in · MUON3D'
    }

    async function nextPath () {
      if (next) return next
      let registered: string | null = null
      if (clientId) {
        try {
          registered = (await getClient(clientId))?.id ?? null
        } catch (error) {
          if (!(error instanceof ApiProblem) || error.status !== 429) throw error
        }
      }
      return (next = safeReturn(returnTo, registered))
    }

    async function handoff (session: SignInSession | null, started: number) {
      const options = {
        go,
        active: () => mounted && version === started,
        next: await nextPath()
      }
      if (session) {
        await finishSignIn(session, method, {
          ...options,
          // The console finished any step-up when it minted the ticket.
          stepUp: true,
          verify: () => { vm.$router.push({ path: '/signup/verify', query: returnTo ? { return: returnTo } : {} }) }
        })
      } else {
        await retryHandoff(options)
      }
    }

    function stopSlowTimer () {
      window.clearTimeout(slowTimer)
      slowTimer = undefined
    }

    function startSlowTimer () {
      stopSlowTimer()
      slowTimer = window.setTimeout(() => { if (mounted) slow.value = true }, SLOW_AFTER_MS)
    }

    async function run () {
      if (busy.value) return
      if (!held && !handoffReady.value && !ticket) {
        leave('provider_failed')
        return
      }
      const started = ++version
      busy.value = true
      issue.value = null
      slow.value = false
      startSlowTimer()
      try {
        if (held || handoffReady.value) {
          await handoff(held, started)
        } else {
          const spent = ticket!
          const result = await apiFetch<SignInSession>('/v1/auth/oauth/finish', {
            method: 'POST',
            body: { ticket: spent, device: 'accounts-web' }
          })
          if (version !== started) return
          // A ticket works once: a repeat can never succeed, so do not offer it.
          ticket = null
          held = result
          await handoff(result, started)
        }
      } catch (error) {
        if (version !== started) return
        if (error instanceof ApiProblem && !handoffReady.value) {
          if (error.status === 403 && error.ext.mfa_required === true &&
              typeof error.ext.mfa_token === 'string' && error.ext.mfa_token) {
            ticket = null
            stopSlowTimer()
            challenge.value = {
              token: error.ext.mfa_token,
              receivedAt: Date.now(),
              maskedEmail: typeof error.ext.masked_email === 'string' ? error.ext.masked_email : ''
            }
            screens.value?.show('code')
            return
          }
          // Unknown, used, expired or foreign-browser ticket: the person must start again.
          if (error.status === 401 || error.status === 400) {
            leave('provider_failed')
            return
          }
        }
        issue.value = signInIssue(error)
        stopSlowTimer()
      } finally {
        if (version === started) busy.value = false
      }
    }

    // Always usable: a retry supersedes any attempt still in flight (run bumps
    // the version, so the old one is ignored when it settles) and starts again.
    function retry () {
      busy.value = false
      return run()
    }

    function finishMfa (session: SignInSession) {
      busy.value = false
      held = session
      return run()
    }

    function endChallenge ({ reason }: MfaBack) {
      leave(reason === 'took_long' ? 'two_step_timeout' : 'two_step_tries')
    }

    onMounted(() => {
      setScreen()
      nextTick(() => document.querySelector<HTMLElement>('h1')?.focus())
      run()
    })

    onBeforeUnmount(() => {
      mounted = false
      version++
      stopSlowTimer()
    })

    return {
      busy,
      challenge,
      endChallenge,
      finishMfa,
      issue,
      layout,
      leave,
      method,
      offlineCopy,
      retry,
      screens,
      serverCopy,
      setScreen,
      slow,
      help: HELP_URL
    }
  }
})
</script>

<style scoped>
a.auth-link {
  color: var(--m3d-accent-text);
}

.finish-alternative {
  align-self: flex-start;
}
</style>
