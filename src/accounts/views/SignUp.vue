<template>
  <AuthLayout
    v-slot="{ fadeOutAndGo }"
    step="create"
  >
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      Create an account
    </h1>
    <p
      v-if="pendingProvider"
      class="auth-text"
    >
      One more thing before we create your account with {{ pendingName }}.
    </p>
    <template v-else>
      <InlineAlert
        v-if="notice"
        :variant="notice.variant"
      >
        {{ notice.text }}
      </InlineAlert>
      <ProviderGrid
        aria-label="Sign-up providers"
        :providers="providers"
        intent="signup"
        :return-to="validReturn || undefined"
      />
      <OrDivider />
    </template>
    <form
      class="signup-form"
      novalidate
      @submit.prevent="submit(fadeOutAndGo)"
    >
      <template v-if="!pendingProvider">
        <AuthField
          id="accounts-signup-name"
          v-model="name"
          label="Name"
          autocomplete="name"
          maxlength="64"
          :error="errors.name"
          :disabled="busy"
        />
        <AuthField
          id="accounts-signup-email"
          v-model="email"
          label="Email"
          type="email"
          placeholder="you@example.com"
          autocomplete="email"
          autocapitalize="none"
          spellcheck="false"
          inputmode="email"
          :error="errors.email"
          :disabled="busy"
        />
        <p
          v-if="emailTaken"
          class="signup-taken"
        >
          <router-link
            class="auth-link"
            :to="{ path: '/signin', query: forwardQuery }"
          >
            Sign in instead
          </router-link>
        </p>
      </template>
      <AuthField
        v-if="ageRequired && !replacing"
        id="accounts-signup-age"
        v-model="age"
        label="Age"
        inputmode="numeric"
        autocomplete="off"
        hint="You must be 13 or older to use MUON3D."
        :error="errors.age"
        :disabled="busy"
      />
      <template v-if="!pendingProvider && !replacing">
        <AuthField
          id="accounts-signup-password"
          v-model="password"
          label="Password"
          type="password"
          autocomplete="new-password"
          aria-describedby="accounts-signup-strength"
          :error="errors.password"
          :disabled="busy"
        />
        <StrengthMeter
          hint-id="accounts-signup-strength"
          :password="password"
        />
      </template>
      <div
        v-if="!replacing"
        class="signup-agree"
      >
        <label class="signup-agree__row">
          <input
            v-model="agreed"
            type="checkbox"
            :disabled="busy"
            :aria-invalid="errors.terms ? 'true' : undefined"
            :aria-describedby="errors.terms ? 'accounts-signup-terms-error' : undefined"
          >
          <span class="signup-agree__box" />
          <span>
            I agree to the <a
              class="auth-link"
              :href="termsHref"
              target="_blank"
              rel="noopener"
            >Terms ↗<span class="auth-visually-hidden"> (opens in a new tab)</span></a>
            and the <a
              class="auth-link"
              :href="privacyHref"
              target="_blank"
              rel="noopener"
            >Privacy notice ↗<span class="auth-visually-hidden"> (opens in a new tab)</span></a>
          </span>
        </label>
        <p
          v-if="errors.terms"
          id="accounts-signup-terms-error"
          class="signup-agree__error"
          role="alert"
        >
          {{ errors.terms }}
        </p>
      </div>
      <InlineAlert
        v-if="issue"
        :variant="issue.kind === 'limited' ? 'warning' : 'danger'"
        :code="issue.code"
        :request-id="issue.requestId || undefined"
      >
        <template v-if="issue.kind === 'limited'">
          Too many tries. Try again in <Countdown
            :key="limits"
            :retry-after-s="issue.seconds"
            @done="issue = null"
          />, or use another way.
        </template>
        <template v-else-if="issue.kind === 'offline'">
          {{ offlineCopy }}
        </template>
        <template v-else-if="issue.kind === 'suspended'">
          This account is suspended. Contact us through <a
            class="auth-link"
            :href="help"
          >Help</a>.
        </template>
        <template v-else>
          {{ serverCopy }}
        </template>
      </InlineAlert>
      <AuthButton
        type="submit"
        :loading="busy"
        :disabled="limited"
      >
        {{ replacing ? 'Change email' : 'Create account' }}
      </AuthButton>
    </form>
    <p
      v-if="!pendingProvider && !emailTaken"
      class="auth-text auth-small"
    >
      Already have an account? <router-link
        class="auth-link"
        :to="{ path: '/signin', query: forwardQuery }"
      >
        Sign in instead
      </router-link>
    </p>
  </AuthLayout>
</template>

<script lang="ts">
import type { Dictionary } from 'vue-router/types/router'
import { computed, defineComponent, getCurrentInstance, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import AuthButton from '../components/AuthButton.vue'
import { words } from '../services/words'
import { clearTokensNow, ApiProblem, apiFetch } from '../services/api'
import AuthField from '../components/AuthField.vue'
import AuthLayout from '../components/AuthLayout.vue'
import Countdown from '../components/Countdown.vue'
import InlineAlert from '../components/InlineAlert.vue'
import OrDivider from '../components/OrDivider.vue'
import ProviderGrid from '../components/ProviderGrid.vue'
import StrengthMeter from '../components/StrengthMeter.vue'
import { getClient } from '../services/clients'
import { HELP_URL, PRIVACY_URL, TERMS_URL } from '../services/links'
import { queryNotice, type Notice } from '../services/notices'
import { getProviders, providerIds, providerNames, type Provider, type ProviderId } from '../services/providers'
import { clientIdOf, parseReturn, safeReturn } from '../services/return'
import {
  clearPendingSession, getPendingSession, keepPendingSession, signInSessionRequest, finishSignIn, signInIssue, updatePendingEmail,
  type AuthIssue, type SignInSession
} from '../services/session'
import {
  MIN_PASSWORD, ageError, getSignupDraft, setSignupDraft, setVerifyNotice, validEmail, validName
} from '../services/signup'

const offlineCopy = "You're offline. Check your connection and try again."
const serverCopy = 'Something went wrong on our side. Try again.'
const unavailableProviders = providerIds.map(id => ({ id, enabled: false }))
const termsError = 'Tick the box to agree to the Terms and the Privacy notice.'

export default defineComponent({
  name: 'SignUp',
  components: {
    AuthButton, AuthField, AuthLayout, Countdown, InlineAlert, OrDivider, ProviderGrid, StrengthMeter
  },
  setup () {
    // A new sign-in is a new person until the console says otherwise: the last one's account tokens go (KAN-9877).
    clearTokensNow()
    const vm = getCurrentInstance()!.proxy
    const query = vm.$route.query
    const returnTo = parseReturn(query)
    const clientId = clientIdOf(query)

    // L-04: the callback sends the browser here with the ticket in the fragment. Strip it before anything else.
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const pendingTicket = hash.get('pending') || ''
    const pendingId = providerIds.find(id => id === hash.get('provider'))
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    const pendingProvider = ref<ProviderId | null>(pendingTicket && pendingId ? pendingId : null)
    const pendingName = computed(() => pendingProvider.value ? providerNames[pendingProvider.value] : '')

    const draft = getSignupDraft()
    const replacing = ref(!!draft?.replaceEmail && !!getPendingSession())
    const name = ref(draft?.name ?? '')
    const email = ref(draft?.email ?? '')
    const age = ref(draft?.age ?? '')
    const password = ref('')
    const agreed = ref(false)
    const errors = reactive({ name: '', email: '', age: '', password: '', terms: '' })
    const emailTaken = ref(false)
    const ageRequired = ref(false)
    const issue = ref<AuthIssue | null>(null)
    const limits = ref(0)
    const limited = computed(() => issue.value?.kind === 'limited')
    const busy = ref(false)
    const notice = ref<Notice | null>(queryNotice(query.error, query.provider))
    const configuredProviders = ref<Provider[]>()
    const canFinishProviderSignIn = vm.$router.getRoutes().some(route => route.name === 'SignInFinish')
    const clientChecked = ref(!returnTo)
    const registeredClient = ref<string | null>(null)
    let clientLookup: Promise<void> | undefined
    let mounted = true
    let version = 0

    const providers = computed(() =>
      canFinishProviderSignIn && clientChecked.value ? configuredProviders.value : unavailableProviders
    )
    const nextPath = computed(() => safeReturn(returnTo, registeredClient.value))
    const validReturn = computed(() => nextPath.value === '/account' ? undefined : nextPath.value)
    const forwardQuery = computed(() => {
      const result: Dictionary<string> = {}
      if (typeof query.client === 'string') result.client = query.client
      if (validReturn.value) result.return = validReturn.value
      return result
    })

    function online () {
      if (issue.value?.kind === 'offline') issue.value = null
    }

    onMounted(() => {
      document.title = 'Create an account · MUON3D'
      window.addEventListener('online', online)
      getProviders().then(value => { configuredProviders.value = value }).catch(() => {})
      apiFetch<{ signup_age?: string }>('/v1/config').then(config => {
        if (mounted && config?.signup_age === 'required') ageRequired.value = true
      }).catch(() => {})
      if (clientId) {
        clientLookup = getClient(clientId).then(client => { registeredClient.value = client?.id ?? null }).catch(() => {}).finally(() => {
          clientChecked.value = true
        })
      }
      if (query.error === 'provider_email_unverified') {
        vm.$nextTick(() => document.getElementById('accounts-signup-email')?.focus())
      } else if (matchMedia('(pointer: fine) and (min-width: 1024px)').matches) {
        vm.$nextTick(() => document.getElementById(pendingProvider.value ? 'accounts-signup-age' : 'accounts-signup-name')?.focus())
      }
    })

    onBeforeUnmount(() => {
      mounted = false
      version++
      window.removeEventListener('online', online)
    })

    function validate () {
      errors.name = errors.email = errors.age = errors.password = errors.terms = ''
      emailTaken.value = false
      if (!pendingProvider.value) {
        if (!validName(name.value)) errors.name = 'Enter your name.'
        if (!validEmail(email.value)) errors.email = 'Enter an email address like you@example.com.'
        if (!replacing.value && password.value.length < MIN_PASSWORD) errors.password = 'Use at least ' + MIN_PASSWORD + ' characters.'
      }
      if (ageRequired.value && !replacing.value) errors.age = ageError(age.value)
      if (!replacing.value && !agreed.value) errors.terms = termsError
      return !Object.values(errors).some(Boolean)
    }

    function problemField (error: ApiProblem) {
      const field = error.ext.field
      if (error.detail.startsWith('declare your age') || field === 'declared_age') {
        ageRequired.value = true
        errors.age = ageError(age.value) || 'You must be 13 or older to use MUON3D.'
        return true
      }
      if (error.detail === 'that is not an email address') {
        errors.email = words.address
        return true
      }
      if (field === 'email') errors.email = 'Enter an email address like you@example.com.'
      else if (field === 'name') errors.name = 'Enter your name.'
      else if (field === 'password') errors.password = 'Use at least ' + MIN_PASSWORD + ' characters.'
      else if (field === 'accepted_terms') errors.terms = termsError
      else return false
      return true
    }

    async function request (go: (url: string) => void) {
      const declaredAge = ageRequired.value ? Number(age.value.trim()) : undefined
      if (pendingProvider.value) {
        const id = pendingProvider.value
        const session = await apiFetch<SignInSession>('/v1/auth/oauth/complete', {
          method: 'POST',
          body: { pending: pendingTicket, accepted_terms: true, declared_age: declaredAge }
        })
        return keepAndContinue(session, id, go)
      }
      if (replacing.value) {
        const result = await apiFetch<{ email: string }>('/v1/me/email/replace-unverified', {
          method: 'POST',
          ...signInSessionRequest(getPendingSession()!),
          body: { email: email.value.trim() }
        })
        updatePendingEmail(result.email ?? email.value.trim())
        setSignupDraft(null)
        await vm.$router.push({ path: '/signup/verify', query: forwardQuery.value })
        return
      }
      const session = await apiFetch<SignInSession>('/v1/auth/sign-up', {
        method: 'POST',
        body: { email: email.value.trim(), password: password.value, name: name.value.trim(), declared_age: declaredAge, device: 'accounts-web' }
      })
      password.value = ''
      keepPendingSession(session, 'password')
      setSignupDraft({ name: name.value.trim(), email: email.value.trim(), age: age.value.trim(), replaceEmail: false })
      await vm.$router.push({ path: '/signup/verify', query: forwardQuery.value })
    }

    async function keepAndContinue (session: SignInSession, id: ProviderId, go: (url: string) => void) {
      const started = version
      await finishSignIn(session, id, {
        go,
        active: () => mounted && version === started,
        next: nextPath.value,
        // No passkey offer straight after sign-up (L-08).
        stepUp: true,
        verify: () => { vm.$router.push({ path: '/signup/verify', query: forwardQuery.value }) }
      })
    }

    async function submit (go: (url: string) => void) {
      if (busy.value || limited.value || !validate()) return
      busy.value = true
      // The return path is only trusted once its client is known, so wait for the lookup before forwarding it.
      await clientLookup
      issue.value = null
      notice.value = null
      const started = ++version
      try {
        await request(go)
      } catch (error) {
        if (version !== started) return
        handleError(error)
      } finally {
        if (version === started) busy.value = false
      }
    }

    function handleError (error: unknown) {
      if (error instanceof ApiProblem) {
        if (error.status === 409 && (error.code === 'link_required' || error.ext.link_required)) {
          vm.$router.replace({ path: '/signin', query: { ...forwardQuery.value, error: 'link_required', provider: pendingProvider.value ?? '' } })
          return
        }
        if (error.status === 409 && replacing.value && error.code === 'not_unverified') {
          // SPEC 7.17: the address can no longer be changed here; back to 5.2 with the notice.
          setVerifyNotice("The email on this account can't be changed here. Send a new code to confirm it.")
          setSignupDraft(null)
          vm.$router.push({ path: '/signup/verify', query: forwardQuery.value })
          return
        }
        if (error.status === 409 && !pendingProvider.value && !replacing.value &&
            getPendingSession()?.account.email.toLowerCase() === email.value.trim().toLowerCase()) {
          // Back from verify, then Create again with the same details: our own new account. Carry on to verify.
          vm.$router.push({ path: '/signup/verify', query: forwardQuery.value })
          return
        }
        if (error.status === 409 && !pendingProvider.value) {
          errors.email = words.address
          emailTaken.value = true
          return
        }
        if (replacing.value && [401, 403].includes(error.status)) {
          setSignupDraft(null)
          clearPendingSession()
          vm.$router.replace({ path: '/signin', query: { ...forwardQuery.value, verify: '1' } })
          return
        }
        if (error.status === 401 && pendingProvider.value) {
          vm.$router.replace({ path: '/signin', query: { ...forwardQuery.value, error: 'provider_failed', provider: pendingProvider.value } })
          return
        }
        if (error.status === 400 && problemField(error)) return
      }
      issue.value = signInIssue(error)
      if (issue.value.kind === 'limited') limits.value++
    }

    return {
      age,
      ageRequired,
      agreed,
      busy,
      emailTaken,
      email,
      errors,
      forwardQuery,
      issue,
      limited,
      limits,
      name,
      notice,
      offlineCopy,
      password,
      pendingName,
      pendingProvider,
      privacyHref: `${PRIVACY_URL}?from=signup`,
      providers,
      replacing,
      serverCopy,
      submit,
      termsHref: `${TERMS_URL}?from=signup`,
      validReturn,
      help: HELP_URL
    }
  }
})
</script>

<style scoped>
.signup-form {
  display: flex;
  flex-direction: column;
  gap: var(--auth-gap, 16px);
}

.signup-taken {
  margin: -6px 0 0;
  font-size: 13px;
}

.signup-agree__row {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  color: var(--m3d-text);
  font-size: 14px;
  line-height: 20px;
  cursor: pointer;
}

.signup-agree__row input {
  position: absolute;
  z-index: 1;
  top: 1px;
  left: 0;
  opacity: 0;
  cursor: pointer;
  width: 18px;
  height: 18px;
  margin: 0;
}

.signup-agree__box {
  flex: 0 0 18px;
  box-sizing: border-box;
  width: 18px;
  height: 18px;
  margin-top: 1px;
  border-radius: 5px;
  box-shadow: inset 0 0 0 1px var(--m3d-border-strong);
  background: var(--m3d-fill);
}

.signup-agree__row input:checked + .signup-agree__box {
  background: var(--m3d-accent);
  box-shadow: none;
}

.signup-agree__box {
  position: relative;
}

.signup-agree__row input:checked + .signup-agree__box::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 6px;
  width: 4px;
  height: 8px;
  border: solid var(--m3d-on-accent);
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
}

.signup-agree__row input:focus-visible + .signup-agree__box {
  box-shadow: 0 0 0 2px var(--m3d-bg), 0 0 0 5px var(--m3d-focus-ring);
}

.signup-agree__row input[aria-invalid='true'] + .signup-agree__box {
  box-shadow: inset 0 0 0 1px var(--m3d-danger);
}

.signup-agree__error {
  margin: 6px 0 0;
  color: var(--m3d-danger);
  font-size: 13px;
  line-height: 18px;
}
</style>
