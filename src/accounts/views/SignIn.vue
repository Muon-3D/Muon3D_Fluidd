<template>
  <AuthLayout
    ref="layout"
    v-slot="{ fadeOutAndGo }"
    :art="staff ? 'gate' : 'signin'"
    :step="scene"
    :wait="wait"
  >
    <div
      v-if="loadingChoices"
      class="signin-skeleton"
      aria-hidden="true"
    >
      <span /><span /><span />
    </div>
    <InlineAlert
      v-if="!loadingChoices && clientLookupFailed"
      variant="danger"
    >
      We couldn't check which app you're signing in to.
      <AuthButton
        variant="link"
        :disabled="busy || clientChecking"
        @click="retryClient(fadeOutAndGo)"
      >
        Try again
      </AuthButton>
    </InlineAlert>
    <AuthScreens
      v-if="!loadingChoices"
      ref="screens"
      v-slot="{ screen, show }"
      :initial-screen="initialScreen"
      :focus-inputs="desktop && !focusHeadingNext"
      :focus-filled-inputs="focusEmailOnReturn"
      @screen-change="setScreen"
    >
      <PasskeyOffer
        v-if="screen === 'offer' && offerRound"
        :round="offerRound"
        @done="completeOffer"
      >
        <InlineAlert
          v-if="issue"
          variant="danger"
        >
          {{ issue.kind === 'offline' ? offlineCopy : serverCopy }}
          <AuthButton
            v-if="needsHandoff"
            variant="link"
            :disabled="busy"
            @click="retry(fadeOutAndGo)"
          >
            Try again
          </AuthButton>
        </InlineAlert>
      </PasskeyOffer>
      <TwoStepScreen
        v-else-if="screen === 'code' && challenge"
        :key="challenge.receivedAt"
        :mfa-token="challenge.token"
        :received-at="challenge.receivedAt"
        :method="challenge.method"
        :origin="challenge.method"
        :email="email"
        :approval="challenge.approval"
        :can-start-passkey="hasWebAuthn && !staff"
        :client="clientId === 'fluidd' ? product : clientName"
        @scene="challenge.scene = $event"
        @passkey="startPasskeyInstead(fadeOutAndGo)"
        @back="endChallenge"
        @cancel="cancelChallenge"
        @change="changeEmail(show)"
        @done="finishMfa($event, fadeOutAndGo)"
      >
        <template #feedback>
          <InlineAlert
            v-if="issue"
            variant="danger"
            :code="issue.code"
            :request-id="issue.requestId || undefined"
          >
            <template v-if="issue?.kind === 'suspended'">
              This account is suspended. Contact us through <a
                class="auth-link"
                :href="help"
              >Help</a>.
            </template>
            <template v-else>
              {{ issue?.kind === 'offline' ? offlineCopy : serverCopy }}
            </template>
            <AuthButton
              v-if="needsHandoff"
              variant="link"
              :disabled="busy"
              @click="retry(fadeOutAndGo)"
            >
              Try again
            </AuthButton>
          </InlineAlert>
        </template>
      </TwoStepScreen>
      <template v-else-if="screen === 'passkey-cancelled'">
        <h1
          class="auth-h1"
          tabindex="-1"
        >
          Passkey cancelled
        </h1>
        <AccountChip
          v-if="selected"
          :name="selected.name"
          :email="selected.email"
          @change="leavePasskey('known')"
        />
        <p class="auth-text">
          Nothing was signed in. Try again, or use another way.
        </p>
        <InlineAlert
          v-if="issue"
          variant="danger"
        >
          {{ issue.kind === 'offline' ? offlineCopy : serverCopy }}
        </InlineAlert>
        <AuthButton
          :disabled="busy"
          @click="needsHandoff ? retry(fadeOutAndGo) : passkey(fadeOutAndGo, selected)"
        >
          <template #icon>
            <AIcon name="key-round" />
          </template>
          Try again
        </AuthButton>
        <AuthButton
          v-if="selected?.has_password"
          variant="secondary"
          :disabled="busy"
          @click="leavePasskey('password')"
        >
          Use password instead
        </AuthButton>
        <AuthButton
          v-if="selected"
          class="signin-alternative auth-small"
          variant="link"
          :disabled="busy"
          @click="emailLink(show)"
        >
          Email me a link
        </AuthButton>
        <AuthButton
          v-else
          variant="secondary"
          :disabled="busy"
          @click="leavePasskey(knownAccounts.length ? 'known' : 'choose')"
        >
          Use another way
        </AuthButton>
      </template>
      <template v-else-if="screen === 'passkey' && selected && differentEmail">
        <h1
          class="auth-h1 s"
          tabindex="-1"
        >
          You signed in to a different account
        </h1>
        <p
          class="auth-text"
          role="status"
        >
          You chose <bdi>{{ selected.email }}</bdi>. You're signed in as <bdi>{{ differentEmail }}</bdi>.
        </p>
        <InlineAlert
          v-if="issue"
          variant="danger"
        >
          {{ issue.kind === 'offline' ? offlineCopy : serverCopy }}
        </InlineAlert>
        <AuthButton
          :disabled="busy || (needsHandoff && !issue)"
          @click="continuePasskey(fadeOutAndGo)"
        >
          Continue
        </AuthButton>
        <AuthButton
          variant="secondary"
          :disabled="busy"
          @click="switchPasskeyAccount"
        >
          Switch account
        </AuthButton>
      </template>
      <template v-else-if="screen === 'passkey' && selected">
        <h1
          class="auth-h1 s"
          tabindex="-1"
        >
          {{ issue ? 'Try another way to sign in' : 'Waiting for your passkey…' }}
        </h1>
        <AccountChip
          :email="selected.email"
          :name="selected.name"
          @change="leavePasskey('known')"
        />
        <InlineAlert
          v-if="issue"
          variant="danger"
        >
          <template v-if="needsHandoff">
            {{ issue.kind === 'offline' ? offlineCopy : serverCopy }}
            <AuthButton
              variant="link"
              :disabled="busy"
              @click="retry(fadeOutAndGo)"
            >
              Try again
            </AuthButton>
          </template>
          <template v-else>
            {{ issue.kind === 'offline' ? offlineCopy : "We couldn't use a passkey for this account." }}
          </template>
        </InlineAlert>
        <p
          v-else
          class="auth-text"
        >
          Confirm with your fingerprint, face or screen lock.
        </p>
        <div class="auth-row passkey-actions">
          <AuthButton
            variant="secondary"
            @click="leavePasskey('known')"
          >
            Cancel
          </AuthButton>
          <AuthButton
            v-if="selected.has_password"
            variant="secondary"
            @click="leavePasskey('password')"
          >
            Use password instead
          </AuthButton>
        </div>
      </template>
      <template v-else-if="screen === 'known'">
        <AccountChooser
          :accounts="knownAccounts"
          :client="clientName"
          :disabled="busy || needsHandoff"
          @select="selectAccount($event, show, fadeOutAndGo)"
          @remove="removeAccount"
          @another="anotherAccount(show)"
        />
        <InlineAlert
          v-if="notice || issue"
          variant="danger"
        >
          {{ notice?.text || (issue?.kind === 'offline' ? offlineCopy : serverCopy) }}
          <AuthButton
            v-if="needsHandoff"
            variant="link"
            :disabled="busy"
            @click="retry(fadeOutAndGo)"
          >
            Try again
          </AuthButton>
        </InlineAlert>
        <template v-if="hasWebAuthn">
          <OrDivider />
          <AuthButton
            variant="secondary"
            :disabled="busy || needsHandoff"
            @click="passkey(fadeOutAndGo)"
          >
            <template #icon>
              <AIcon name="key-round" />
            </template>
            Sign in with a passkey
          </AuthButton>
        </template>
      </template>
      <template v-else-if="screen === 'choose' || screen === 'email'">
        <BackButton
          v-if="screen === 'email'"
          @click="show('choose', 'back')"
        />
        <h1
          class="auth-h1"
          tabindex="-1"
        >
          {{ screen === 'email' ? headings.email : staff ? 'Sign in to ' + staff : 'Sign in' }}
        </h1>
        <p
          v-if="screen === 'email'"
          class="auth-sub"
        >
          Then enter your password to continue to <b>{{ clientName }}</b>.
        </p>
        <p
          v-else-if="staff"
          class="auth-sub"
        >
          Then you confirm with your passkey.
        </p>
        <p
          v-else
          class="auth-sub"
        >
          to continue to <b>{{ clientName }}</b>
        </p>
        <InlineAlert
          v-if="notice"
          :variant="notice.variant"
        >
          {{ notice.text }}
        </InlineAlert>
        <AuthButton
          v-if="screen === 'choose' && hasWebAuthn && !staff"
          :disabled="busy || needsHandoff"
          :loading="busy"
          @click="passkey(fadeOutAndGo)"
        >
          <template #icon>
            <svg viewBox="0 0 24 24"><path :d="keyIcon" /></svg>
          </template>
          Sign in with a passkey
        </AuthButton>
        <InlineAlert
          v-if="issue"
          :variant="limited ? 'warning' : 'danger'"
        >
          {{ limited ? 'Wait a moment and try again.' : issue.kind === 'offline' ? offlineCopy : serverCopy }}
          <AuthButton
            v-if="needsHandoff"
            variant="link"
            :disabled="busy"
            @click="retry(fadeOutAndGo)"
          >
            Try again
          </AuthButton>
        </InlineAlert>
        <ProviderGrid
          v-if="screen === 'choose'"
          aria-label="Sign-in providers"
          :providers="providers"
          intent="signin"
          :return-to="validReturn || undefined"
        />
        <OrDivider v-if="screen === 'choose'" />
        <form
          class="signin-form"
          novalidate
          @submit.prevent="continueWithEmail(show)"
        >
          <AuthField
            id="accounts-signin-email"
            v-model="email"
            label="Email"
            type="email"
            placeholder="you@example.com"
            autocomplete="username webauthn"
            autocapitalize="none"
            spellcheck="false"
            inputmode="email"
            :error="fieldError"
          />
          <AuthButton
            type="submit"
            variant="secondary"
          >
            Continue
          </AuthButton>
        </form>
        <p
          v-if="staff"
          class="auth-text auth-small"
        >
          <router-link
            class="auth-link"
            :to="{ path: '/confirm', query: forwardQuery }"
          >
            Back to your passkey
          </router-link>
        </p>
        <p
          v-else-if="screen === 'choose'"
          class="auth-text auth-small"
        >
          New here? <router-link
            v-if="clientChecked"
            class="auth-link"
            :to="{ path: '/signup', query: forwardQuery }"
          >
            Create account
          </router-link>
          <span v-else>Create account</span>
        </p>
      </template>
      <template v-else-if="screen === 'link-sent' && linkRequest">
        <LinkSentScreen
          :email="email"
          :request="linkRequest"
          :client-id="clientId || ''"
          :continue-path="validReturn || ''"
          @change="changeEmail(show)"
          @session="finishFactor($event, 'link', fadeOutAndGo)"
          @mfa="startChallenge($event, 'link', show)"
          @limit="linkLimit($event, show)"
        />
        <InlineAlert
          v-if="issue"
          variant="danger"
          :code="issue.code"
          :request-id="issue.requestId || undefined"
        >
          {{ issue.kind === 'offline' ? offlineCopy : serverCopy }}
        </InlineAlert>
      </template>
      <template v-else-if="screen === 'link-limit'">
        <LinkLimitScreen
          :wait="wait"
          :busy="busy"
          :passkey="hasWebAuthn"
          :password="!!email"
          @passkey="passkey(fadeOutAndGo)"
          @password="show('password')"
          @resend="emailLink(show)"
        >
          <InlineAlert
            v-if="issue"
            variant="danger"
          >
            {{ issue.kind === 'offline' ? offlineCopy : serverCopy }}
            <AuthButton
              v-if="needsHandoff"
              variant="link"
              :disabled="busy"
              @click="retry(fadeOutAndGo)"
            >
              Try again
            </AuthButton>
          </InlineAlert>
        </LinkLimitScreen>
      </template>
      <template v-else-if="screen !== 'code'">
        <BackButton
          :disabled="busy"
          @click="goBack(screen)"
        />
        <h1
          class="auth-h1"
          tabindex="-1"
        >
          {{ headings[screen] }}
        </h1>
        <fieldset
          v-if="email && (screen !== 'forgot' || !resetAddressEntry)"
          class="signin-chip"
          :disabled="busy"
        >
          <AccountChip
            :email="email"
            @change="changeEmail(show)"
          />
        </fieldset>
        <template v-if="screen === 'forgot-sent'">
          <p class="auth-text">
            If there's a MUON3D account for this email, we've sent a link and a code.
            They work for 1 hour.
          </p>
          <SpamHint />
          <AuthButton @click="enterCode">
            Enter the code instead
          </AuthButton>
          <AuthButton
            variant="secondary"
            @click="backToSignIn(show)"
          >
            Back to sign-in
          </AuthButton>
        </template>
        <form
          v-else
          class="signin-form"
          novalidate
          @submit.prevent="screen === 'password' ? signIn(show, fadeOutAndGo) : sendReset(show)"
        >
          <template v-if="screen === 'password'">
            <input
              type="email"
              autocomplete="username"
              :value="email"
              hidden
              readonly
            >
            <AuthField
              id="accounts-signin-password"
              v-model="password"
              label="Password"
              type="password"
              autocomplete="current-password"
              :error="fieldError"
              :disabled="busy || needsHandoff || issue?.kind === 'expired'"
            />
          </template>
          <template v-else>
            <p class="auth-text">
              We'll email you a link and a 6-digit code.
            </p>
            <AuthField
              v-if="resetAddressEntry"
              id="accounts-reset-email"
              v-model="email"
              label="Email"
              type="email"
              placeholder="you@example.com"
              autocomplete="email"
              autocapitalize="none"
              spellcheck="false"
              inputmode="email"
              :error="fieldError"
              :disabled="busy"
            />
          </template>
          <InlineAlert
            v-if="notice || issue"
            :variant="notice?.variant || (limited ? 'warning' : 'danger')"
            :code="issue?.code"
            :request-id="issue?.requestId || undefined"
          >
            <template v-if="notice">
              {{ notice.text }}
            </template>
            <template v-else-if="issue?.kind === 'limited'">
              Too many tries. Try again in <Countdown
                :key="limits"
                :retry-after-s="issue.seconds"
                @done="clearCountdown"
              />, or use another way.
            </template>
            <template v-else-if="issue?.kind === 'offline'">
              {{ offlineCopy }}
            </template>
            <template v-else-if="issue?.kind === 'expired'">
              That sign-in has expired.
              <a
                v-if="issue.restartUrl"
                class="auth-link"
                :href="issue.restartUrl"
              >Sign in again</a>
              <template v-else>
                Return to the app and start sign-in again.
              </template>
            </template>
            <template v-else-if="issue?.kind === 'suspended'">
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
            v-if="needsHandoff && issue"
            :disabled="busy"
            :loading="busy"
            @click="retry(fadeOutAndGo)"
          >
            Try again
          </AuthButton>
          <AuthButton
            v-else
            type="submit"
            :disabled="busy || limited || needsHandoff || issue?.kind === 'expired'"
            :loading="busy"
          >
            {{ screen === 'password' ? 'Sign in' : 'Send reset link' }}
          </AuthButton>
        </form>
        <template v-if="screen === 'password'">
          <AuthButton
            variant="link"
            class="signin-alternative auth-small"
            :disabled="busy || limited"
            @click="emailLink(show)"
          >
            Email me a sign-in link instead
          </AuthButton>
          <AuthButton
            variant="link"
            class="signin-alternative signin-forgot auth-small"
            :disabled="busy"
            @click="openForgot(show)"
          >
            Forgot password?
          </AuthButton>
        </template>
      </template>
    </AuthScreens>
  </AuthLayout>
</template>

<script lang="ts">
import { mdiKeyOutline } from '@mdi/js'
import { computed, defineComponent, getCurrentInstance, inject, nextTick, onBeforeUnmount, onMounted, provide, ref, type InjectionKey } from 'vue'
import type { Dictionary, NavigationGuardNext, Route } from 'vue-router/types/router'
import { cancelledPasskey } from '@/services/account/webauthn'
import AccountChip from '../components/AccountChip.vue'
import AccountChooser from '../components/screens/AccountChooser.vue'
import AIcon from '../ui/AIcon.vue'
import SpamHint from '../components/SpamHint.vue'
import type { ArtStep } from '../components/ArtPanel.vue'
import AuthButton from '../components/AuthButton.vue'
import AuthField from '../components/AuthField.vue'
import AuthLayout from '../components/AuthLayout.vue'
import AuthScreens from '../components/AuthScreens.vue'
import BackButton from '../components/BackButton.vue'
import Countdown from '../components/Countdown.vue'
import InlineAlert from '../components/InlineAlert.vue'
import LinkLimitScreen from '../components/screens/LinkLimitScreen.vue'
import { useLinkWait } from '../components/screens/link-wait'
import LinkSentScreen from '../components/screens/LinkSentScreen.vue'
import OrDivider from '../components/OrDivider.vue'
import PasskeyOffer from '../components/screens/PasskeyOffer.vue'
import ProviderGrid from '../components/ProviderGrid.vue'
import TwoStepScreen, { signInFocus } from '../components/screens/TwoStepScreen.vue'
import { ApiProblem, apiFetch, clearTokensNow } from '../services/api'
import { readApproval, type AppApproval } from '../services/app-approval'
import { phoneApprovalEnabled } from '../services/phone-feature'
import { getClient } from '../services/clients'
import { requestLink, type LinkRequest } from '../services/magic-link'
import { HELP_URL } from '../services/links'
import { takeDoneNotice, queryNotice, type Notice } from '../services/notices'
import { endPasskeySession, signInWithPasskey } from '../services/passkey'
import { getProviders, providerIds, startProvider, type Provider } from '../services/providers'
import { words } from '../services/words'
import { setResetAddress } from '../services/reset'
import { clientIdOf, isStepUp, parseReturn, safeReturn, staffSignIn, staffSite } from '../services/return'
import {
  clearPendingSession, finishSignIn, handoffEnded, retryHandoff, signInIssue,
  type AuthIssue, type MfaBack, type SignInMethod, type SignInSession
} from '../services/session'
import { PRODUCT_FULL } from '@/services/suite/product-name'

export interface KnownAccount {
  handle: string
  name: string
  email: string
  avatar_url: string | null
  initial: string
  last_method: string
  has_passkey: boolean
  has_password: boolean
  last_used: boolean
}

interface SignInHooks {
  offer?: (round: 1 | 2) => Promise<void>
  known?: (accounts: KnownAccount[]) => void
  passkey?: () => void
}

export const signInHooks: InjectionKey<SignInHooks> = Symbol('SignIn hooks')

const headings: Record<string, string> = {
  choose: 'Sign in',
  email: 'Enter your email',
  known: 'Welcome back',
  passkey: 'Waiting for your passkey…',
  'passkey-cancelled': 'Passkey cancelled',
  password: 'Enter your password',
  'link-sent': 'Check your email',
  'link-limit': 'Too many sign-in links',
  forgot: 'Reset your password',
  'forgot-sent': 'Check your email'
}
const scenes: Record<string, ArtStep> = {
  offer: 'passkey', passkey: 'passkey', password: 'password', code: 'code', 'forgot-sent': 'code', 'link-sent': 'code', 'link-limit': 'wait'
}
const offlineCopy = "You're offline. Check your connection and try again."
const serverCopy = 'Something went wrong on our side. Try again.'
const CLIENT_LOOKUP_TIMEOUT_MS = 5000
type Show = (screen: string, direction?: 'forward' | 'back') => void
type Go = (url: string) => void
type Challenge = {
  token: string
  receivedAt: number
  method: 'password' | 'link'
  approval?: AppApproval
  scene: ArtStep
}
type SignInIssue = AuthIssue | { kind: 'expired', restartUrl: string | null, code?: string, requestId?: string | null }
const unavailableProviders = providerIds.map(id => ({ id, enabled: false }))

export default defineComponent({
  name: 'SignIn',
  components: {
    SpamHint,
    AccountChip,
    AccountChooser,
    AIcon,
    AuthButton,
    AuthField,
    AuthLayout,
    AuthScreens,
    BackButton,
    Countdown,
    InlineAlert,
    OrDivider,
    PasskeyOffer,
    ProviderGrid,
    LinkLimitScreen,
    LinkSentScreen,
    TwoStepScreen
  },
  // KAN-13151: staff on their way to Admin, Fleet or Observability get the staff page. Here and not in the router, whose
  // code every page loads first.
  beforeRouteEnter (to: Route, _from: Route, next: NavigationGuardNext) {
    const query = staffSignIn(to.query)
    if (query) next({ path: '/confirm', query, replace: true })
    else next()
  },
  setup () {
    // A new sign-in is a new person until the console says otherwise: the last one's account tokens go (KAN-9877).
    clearTokensNow()
    const vm = getCurrentInstance()!.proxy
    // Named route params stay in this navigation. Check the client again as for a direct visit.
    const query: Route['query'] = { ...vm.$route.query, return: vm.$route.query.return ?? vm.$route.params?.continueTo }
    const hooks = inject(signInHooks, {})
    const returnTo = parseReturn(query)
    const clientId = clientIdOf(query)
    // "Other ways to sign in" of the staff page (KAN-13151): its drawing and heading, and no new accounts.
    const staff = staffSite(clientId)
    // An in-app choice from the link page, never read from the URL.
    const method = !staff && vm.$route.params?.method
    const initialScreen = ref<string>(query.reset === '1' ? 'forgot' : method === 'password' ? 'email' : 'choose')
    const layout = ref<InstanceType<typeof AuthLayout>>()
    const knownAccounts = ref<KnownAccount[]>([])
    const selected = ref<KnownAccount>()
    const differentEmail = ref('')
    let differentSession: SignInSession | undefined
    let keyRequest: AbortController | undefined
    const resetAddressEntry = ref(initialScreen.value === 'forgot')
    const forgotFromPassword = ref(false)
    const focusHeadingNext = ref(false)
    const focusEmailOnReturn = ref(false)
    let pendingChangeEmail = false
    const screenName = ref(initialScreen.value)
    const screens = ref<InstanceType<typeof AuthScreens>>()
    const desktop = ref(false)
    provide(signInFocus, desktop)
    const loadingChoices = ref(initialScreen.value === 'choose' && method !== 'passkey')
    const configuredProviders = ref<Provider[]>()
    const canFinishProviderSignIn = vm.$router.getRoutes().some(route => route.name === 'SignInFinish')
    const client = ref<Awaited<ReturnType<typeof getClient>>>(null)
    const clientName = computed(() => client.value?.name ?? 'your MUON3D account')
    const clientChecked = ref(!returnTo || !clientId)
    const clientChecking = ref(false)
    const clientLookupFailed = ref(false)
    const providers = computed(() =>
      canFinishProviderSignIn && clientChecked.value ? configuredProviders.value : unavailableProviders
    )
    const nextPath = computed(() => safeReturn(returnTo, client.value?.id ?? null))
    const validReturn = computed(() => nextPath.value === '/account' ? undefined : nextPath.value)
    const forwardQuery = computed(() => {
      const result: Dictionary<string> = {}
      if (typeof query.client === 'string') result.client = query.client
      if (validReturn.value) result.return = validReturn.value
      return result
    })
    const hasWebAuthn = typeof window.PublicKeyCredential !== 'undefined'
    const email = ref('')
    const password = ref('')
    const fieldError = ref('')
    const issue = ref<SignInIssue | null>(null)
    const notice = ref<Notice | null>(initialScreen.value === 'choose'
      ? (query.verify === '1'
          ? { text: 'Sign in to finish verifying your email.', variant: 'info' }
          : takeDoneNotice() ?? queryNotice(query.error, query.provider))
      : null)
    const challenge = ref<Challenge | null>(null)
    const scene = computed(() => challenge.value?.scene ?? scenes[screenName.value] ?? 'choose')
    const linkRequest = ref<LinkRequest | null>(null)
    const { startWait, wait } = useLinkWait()
    const limits = ref(0)
    const limited = computed(() => issue.value?.kind === 'limited')
    const retryUntil = new Map<string, number>()
    const busy = ref(false)
    const needsHandoff = ref(false)
    let version = 0
    let mounted = true
    let knownTimer: number | undefined
    let clientLookupController: AbortController | undefined
    let pendingClient: Promise<void> | undefined
    let pendingFinish: { session: SignInSession, method: SignInMethod } | null = null

    function setTitle () {
      const heading = headings[screenName.value]
      if (heading) document.title = heading + ' · MUON3D'
    }

    function focusInitialEmail () {
      if (desktop.value || (initialScreen.value === 'choose' && query.error === 'provider_email_unverified')) {
        const field = document.getElementById(initialScreen.value === 'choose' ? 'accounts-signin-email' : 'accounts-reset-email')
        field?.focus()
      }
    }

    function online () {
      if (issue.value?.kind === 'offline') {
        issue.value = needsHandoff.value ? { kind: 'server' } : null
      }
    }

    function clearCountdown () {
      if (limited.value && (retryUntil.get(screenName.value) ?? 0) <= Date.now()) issue.value = null
    }

    function restoreFromCache (event: PageTransitionEvent) {
      if (event.persisted && screenName.value === 'offer') screens.value?.replace('choose')
      if (event.persisted && screenName.value === 'passkey') screens.value?.replace('known')
      if (event.persisted && screenName.value === 'code') {
        screens.value?.replace(email.value ? 'password' : 'choose')
      }
    }

    const offerRound = ref<1 | 2>()
    let resolveOffer: (() => void) | undefined

    function offer (round: 1 | 2) {
      return new Promise<void>(resolve => {
        resolveOffer = resolve
        offerRound.value = round
        screens.value!.show('offer')
      })
    }

    function completeOffer () {
      resolveOffer?.()
      resolveOffer = undefined
    }

    function clearOnPageHide () {
      completeOffer()
      version++
      keyRequest?.abort()
      keyRequest = undefined
      password.value = ''
      challenge.value = null
      needsHandoff.value = false
      pendingFinish = null
      differentSession = undefined
      busy.value = false
    }

    function lookupClient () {
      if (!clientId || pendingClient) return pendingClient
      const controller = clientLookupController = new AbortController()
      const timeout = window.setTimeout(() => controller.abort(), CLIENT_LOOKUP_TIMEOUT_MS)
      clientChecking.value = true
      pendingClient = getClient(clientId, controller.signal).then(value => {
        client.value = value
        clientChecked.value = true
        clientLookupFailed.value = false
      }).catch(() => {
        if (mounted && returnTo) clientLookupFailed.value = true
      }).finally(() => {
        window.clearTimeout(timeout)
        clientLookupController = undefined
        pendingClient = undefined
        clientChecking.value = false
      })
      return pendingClient
    }

    onMounted(() => {
      desktop.value = matchMedia('(pointer: fine) and (min-width: 1024px)').matches
      setTitle()
      window.addEventListener('online', online)
      window.addEventListener('pagehide', clearOnPageHide)
      window.addEventListener('pageshow', restoreFromCache)
      lookupClient()
      getProviders().then(value => { configuredProviders.value = value }).catch(() => {})

      if (method === 'passkey' && hasWebAuthn && layout.value) {
        passkey(layout.value.fadeOutAndGo)
        return
      }
      const expiresAt = performance.now() + 800
      function showChoices (accounts: KnownAccount[] = []) {
        if (!mounted || !loadingChoices.value) return
        window.clearTimeout(knownTimer)
        loadingChoices.value = false
        if (Array.isArray(accounts) && accounts.length && performance.now() < expiresAt) {
          hooks.known?.(accounts)
          if (!notice.value && (!staff || query.switch === '1')) {
            const handles = new Set<string>()
            for (const account of accounts) {
              if (account?.handle === '.' || account?.handle === '..') continue
              if (!account?.handle || typeof account.handle !== 'string' || !account.email || typeof account.email !== 'string' || handles.has(account.handle)) continue
              handles.add(account.handle)
              knownAccounts.value.push(account)
              if (knownAccounts.value.length === 4) break
            }
            if (knownAccounts.value.length) {
              initialScreen.value = screenName.value = 'known'
              setTitle()
            }
          }
        }
        nextTick(focusInitialEmail)
      }
      knownTimer = window.setTimeout(showChoices, 800)
      apiFetch<{ accounts: KnownAccount[] }>('/v1/auth/known').then(
        result => showChoices(result?.accounts),
        () => showChoices()
      )
      if (!loadingChoices.value) nextTick(focusInitialEmail)
    })

    onBeforeUnmount(() => {
      mounted = false
      version++
      completeOffer()
      keyRequest?.abort()
      pendingFinish = null
      differentSession = undefined
      clientLookupController?.abort()
      window.clearTimeout(knownTimer)
      window.removeEventListener('online', online)
      window.removeEventListener('pagehide', clearOnPageHide)
      window.removeEventListener('pageshow', restoreFromCache)
    })

    function setScreen (next: string, direction?: 'forward' | 'back') {
      // The offer belongs to the sign-in in progress. Leaving it by Back ends that attempt.
      if (next === 'offer') {
        if (!offerRound.value) return screens.value?.replace('choose')
        screenName.value = next
        challenge.value = null
        document.title = (offerRound.value === 1 ? 'Sign in faster next time' : 'Set up a passkey') + ' · MUON3D'
        return
      }
      version++
      completeOffer()
      offerRound.value = undefined
      if (next !== 'passkey') {
        keyRequest?.abort()
        keyRequest = undefined
        if (next !== 'passkey-cancelled') selected.value = undefined
      } else if (!keyRequest || !selected.value) {
        screens.value?.replace('known')
        return
      }
      if (needsHandoff.value) clearPendingSession()
      needsHandoff.value = false
      pendingFinish = null
      differentSession = undefined
      differentEmail.value = ''
      const editEmail = pendingChangeEmail && next === 'choose'
      pendingChangeEmail = false
      focusEmailOnReturn.value = editEmail
      focusHeadingNext.value = direction === 'back' && !editEmail
      const remaining = (retryUntil.get(next) ?? 0) - Date.now()
      issue.value = remaining > 0 ? { kind: 'limited', seconds: remaining / 1000 } : null
      notice.value = null
      fieldError.value = ''
      busy.value = false
      password.value = ''
      screenName.value = next

      if (next === 'known' && !knownAccounts.value.length) {
        screens.value?.replace('choose')
        return
      }
      if (next === 'choose') forgotFromPassword.value = false
      if ((next === 'link-sent' && !linkRequest.value) || (next === 'link-limit' && !email.value)) {
        screens.value?.replace(email.value ? 'password' : 'choose')
        return
      }
      if (next === 'code') {
        if (!challenge.value) screens.value?.replace(email.value ? 'password' : 'choose')
        return
      }
      challenge.value = null
      if (next === 'password' && !email.value) {
        screens.value?.replace('choose')
        return
      }
      if (next === 'forgot' && !email.value) resetAddressEntry.value = true
      setTitle()
    }

    function anotherAccount (show: Show) {
      email.value = ''
      show('choose')
    }

    function selectAccount (account: KnownAccount, show: Show, go: Go) {
      if (busy.value || needsHandoff.value) return
      email.value = account.email
      const provider = providerIds.find(id => id === account.last_method)
      if (provider && providers.value?.some(entry => entry.id === provider && entry.enabled)) {
        busy.value = true
        startProvider(provider, 'signin', { returnTo: validReturn.value })
        return
      }
      if (account.has_passkey && hasWebAuthn) return passkey(go, account)
      if (account.has_password) show('password')
      else show('choose')
    }

    async function removeAccount (account: KnownAccount) {
      if (busy.value || needsHandoff.value) return
      const started = beginAction()
      try {
        await apiFetch('/v1/auth/known/' + encodeURIComponent(account.handle), { method: 'DELETE' })
        if (version !== started) return
        knownAccounts.value = knownAccounts.value.filter(row => row.handle !== account.handle)
        if (email.value === account.email) email.value = ''
        if (!knownAccounts.value.length) screens.value?.replace('choose')
        else nextTick(() => (vm.$el.querySelector('h1') as HTMLElement | null)?.focus())
      } catch {
        if (version === started) notice.value = { text: "We couldn't remove this account. Try again.", variant: 'danger' }
      } finally {
        if (version === started) busy.value = false
      }
    }

    function changeEmail (show: Show) {
      if (busy.value) return
      pendingChangeEmail = true
      show('choose', 'back')
    }

    function backTarget (current: string) {
      if (current === 'password' && knownAccounts.value.some(row => row.email === email.value)) return 'known'
      if (current === 'forgot-sent') return 'forgot'
      if (current === 'forgot') return forgotFromPassword.value && email.value ? 'password' : 'choose'
      return 'choose'
    }

    function goBack (current: string) {
      if (busy.value) return
      screens.value?.back(backTarget(current))
    }

    function backToSignIn (show: Show) {
      email.value = ''
      changeEmail(show)
    }

    function validateEmail () {
      const value = email.value.trim()
      if (value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        email.value = value
        return true
      }
      fieldError.value = 'Enter an email address like you@example.com.'
      return false
    }

    function continueWithEmail (show: Show) {
      if (!validateEmail()) return
      show('password')
    }

    function openForgot (show: Show) {
      forgotFromPassword.value = true
      resetAddressEntry.value = false
      show('forgot')
    }

    function startChallenge (token: string, method: Challenge['method'], show: Show, approval?: AppApproval) {
      challenge.value = { token, method, receivedAt: Date.now(), approval, scene: 'code' }
      show('code')
    }

    function challengeBackTarget () {
      return challenge.value?.method === 'password' ? 'password' : 'choose'
    }

    function cancelChallenge () {
      if (busy.value) return
      screens.value?.back(challengeBackTarget())
    }

    function endChallenge ({ reason }: MfaBack) {
      const target = challengeBackTarget()
      screens.value?.show(target, 'back')
      const again = target === 'password' ? 'Enter your password again.' : 'Sign in again.'
      notice.value = {
        variant: 'warning',
        text: (reason === 'took_long' ? 'That took too long. ' : 'Too many wrong codes. ') + again
      }
    }

    function handoffOptions (go: Go, started: number) {
      return {
        go,
        active: () => version === started,
        // Staff without a sign-in that waits (their session ended) go back to the staff page, which opens the site.
        next: staff && !validReturn.value ? '/confirm?' + new URLSearchParams({ client: clientId!, confirmed: '1' }) : nextPath.value
      }
    }

    function beginAction () {
      busy.value = true
      fieldError.value = ''
      issue.value = null
      notice.value = null
      return version
    }

    function fail (error: unknown) {
      if (needsHandoff.value && handoffEnded(error)) {
        clearPendingSession()
        screens.value?.replace('choose')
        notice.value = { variant: 'warning', text: words.signIn }
        return
      }
      const feedback = signInIssue(error, !needsHandoff.value)
      if (feedback.kind === 'limited') {
        retryUntil.set(screenName.value, Date.now() + feedback.seconds * 1000)
        limits.value++
      }
      if (feedback.kind === 'suspended') needsHandoff.value = false
      issue.value = feedback
    }

    async function finish (session: SignInSession, method: SignInMethod, go: Go, started: number) {
      needsHandoff.value = true
      if (!clientChecked.value) {
        pendingFinish = { session, method }
        await pendingClient
        if (!clientChecked.value) return
      }
      if (version !== started) return
      pendingFinish = null
      await finishSignIn(session, method, {
        ...handoffOptions(go, started),
        // The opaque same-origin flow is resolved by the console. Skip the optional
        // prompt while it is present; the console owns step-up and remembering.
        stepUp: !!staff || isStepUp(query),
        verify: () => vm.$router.push({ path: '/signup/verify', query: forwardQuery.value }),
        offer: hooks.offer ?? (method === 'password' ? offer : undefined)
      })
    }

    async function signIn (show: Show, go: Go) {
      if (busy.value || limited.value || needsHandoff.value || issue.value?.kind === 'expired') return
      if (!password.value) {
        fieldError.value = 'Enter your password.'
        return
      }
      const started = beginAction()
      try {
        const request = apiFetch<SignInSession>('/v1/auth/sign-in', {
          method: 'POST',
          body: { email: email.value, password: password.value, device: 'accounts-web' }
        })
        const session = await request
        if (version === started) password.value = ''
        if (version === started) await finish(session, 'password', go, started)
      } catch (error) {
        if (version !== started) return
        if (!needsHandoff.value && error instanceof ApiProblem) {
          if (error.status === 401) {
            // The password endpoint also serves legacy JSON with the console's error message.
            if (error.code === 'ticket_invalid' || error.detail === 'that sign-in has expired; sign in again') {
              password.value = ''
              // The continuation has already had its fresh-auth parameters stripped.
              const restartUrl = parseReturn({ return: error.ext.restart_url })
              const params = restartUrl ? new URL(restartUrl, window.location.origin).searchParams : null
              const freshAuth = params?.get('prompt')?.split(' ').includes('login') || params?.get('max_age') === '0'
              issue.value = {
                kind: 'expired',
                restartUrl: freshAuth ? restartUrl : null,
                requestId: error.request_id
              }
              return
            }
            fieldError.value = "That email and password don't match."
            return
          }
          if (error.status === 403 && typeof error.ext.mfa_token === 'string' && error.ext.mfa_token) {
            const offer = phoneApprovalEnabled && !staff && !isStepUp(query) ? readApproval(error.ext.app_approval) : undefined
            startChallenge(error.ext.mfa_token, 'password', show, offer)
            return
          }
        }
        fail(error)
      } finally {
        if (version === started) busy.value = false
      }
    }

    function finishMfa (session: SignInSession, go: Go) {
      if (challenge.value) return finishFactor(session, challenge.value.method, go)
    }

    function startPasskeyInstead (go: Go) {
      screens.value?.replace('choose')
      return passkey(go)
    }

    function leavePasskey (screen: 'password' | 'known' | 'choose') {
      screens.value?.replace(screen)
    }

    async function passkey (go: Go, account?: KnownAccount) {
      if (busy.value || needsHandoff.value) return
      if (hooks.passkey) {
        hooks.passkey()
        return
      }
      const request = keyRequest = new AbortController()
      if (account) {
        selected.value = account
        if (screenName.value === 'passkey-cancelled') screens.value?.replace('passkey')
        else screens.value?.show('passkey')
      }
      const started = beginAction()
      try {
        const session = await signInWithPasskey(request.signal)
        if (version !== started) return
        // The browser can offer any discoverable passkey. Ask before handing a different account to the app.
        if (account && account.email !== session.account.email) {
          differentSession = session
          differentEmail.value = session.account.email
          document.title = 'You signed in to a different account · MUON3D'
          return
        }
        await finish(session, 'passkey', go, started)
      } catch (error) {
        if (version !== started || request.signal.aborted) return
        if (!cancelledPasskey(error)) fail(error)
        else screens.value?.replace('passkey-cancelled')
      } finally {
        if (keyRequest === request) keyRequest = undefined
        if (version === started) busy.value = false
      }
    }

    async function switchPasskeyAccount () {
      if (busy.value || !differentSession) return
      const started = beginAction()
      try {
        await endPasskeySession(differentSession)
        if (started === version) leavePasskey('known')
      } catch (error) {
        if (started === version) fail(error)
      } finally {
        if (started === version) busy.value = false
      }
    }

    function continuePasskey (go: Go) {
      if (needsHandoff.value) return retry(go)
      if (differentSession) return finishFactor(differentSession, 'passkey', go)
    }

    async function finishFactor (session: SignInSession, method: SignInMethod, go: Go) {
      if (busy.value || needsHandoff.value) return
      const started = beginAction()
      try {
        await finish(session, method, go, started)
      } catch (error) {
        if (version === started) fail(error)
      } finally {
        if (version === started) busy.value = false
      }
    }

    async function retry (go: Go) {
      if (!needsHandoff.value || busy.value) return
      const started = beginAction()
      try {
        await retryHandoff(handoffOptions(go, started))
      } catch (error) {
        if (version === started) fail(error)
      } finally {
        if (version === started) busy.value = false
      }
    }

    async function retryClient (go: Go) {
      await lookupClient()
      if (!clientChecked.value || !pendingFinish || busy.value) return
      const { session, method } = pendingFinish
      const started = beginAction()
      try {
        await finish(session, method, go, started)
      } catch (error) {
        if (version === started) fail(error)
      } finally {
        if (version === started) busy.value = false
      }
    }

    function linkLimit (seconds: number, show: Show) {
      startWait(seconds)
      show('link-limit')
    }

    async function emailLink (show: Show) {
      if (busy.value || !email.value) return
      const started = beginAction()
      try {
        const request = await requestLink(email.value, clientId, validReturn.value)
        if (version !== started) return
        linkRequest.value = request
        show('link-sent')
      } catch (error) {
        if (version !== started) return
        if (error instanceof ApiProblem && error.status === 429) linkLimit(error.retryAfterS ?? 60, show)
        else fail(error)
      } finally {
        if (version === started) busy.value = false
      }
    }

    async function sendReset (show: Show) {
      if (busy.value || limited.value || !validateEmail()) return
      const started = beginAction()
      try {
        await apiFetch('/v1/auth/password/forgot', { method: 'POST', body: { email: email.value } })
        // Kept in page memory so the code screen knows which address the mail went to.
        setResetAddress(email.value)
        if (version === started) show('forgot-sent')
      } catch (error) {
        if (version === started) fail(error)
      } finally {
        if (version === started) busy.value = false
      }
    }

    function enterCode () {
      const continueTo = validReturn.value
      vm.$router.push(continueTo ? { name: 'ResetPassword', params: { continueTo } } : { path: '/reset-password' })
    }

    return {
      product: PRODUCT_FULL,
      offerRound,
      completeOffer,
      anotherAccount,
      knownAccounts,
      selected,
      differentEmail,
      continuePasskey,
      switchPasskeyAccount,
      leavePasskey,
      removeAccount,
      selectAccount,
      enterCode,
      backToSignIn,
      cancelChallenge,
      challenge,
      changeEmail,
      clearCountdown,
      clientChecked,
      clientChecking,
      clientLookupFailed,
      clientName,
      continueWithEmail,
      desktop,
      email,
      emailLink,
      endChallenge,
      finishFactor,
      linkLimit,
      linkRequest,
      layout,
      wait,
      startChallenge,
      startPasskeyInstead,
      clientId,
      fieldError,
      finishMfa,
      focusEmailOnReturn,
      focusHeadingNext,
      forwardQuery,
      goBack,
      hasWebAuthn,
      headings,
      hooks,
      initialScreen,
      issue,
      keyIcon: mdiKeyOutline,
      limited,
      limits,
      loadingChoices,
      needsHandoff,
      notice,
      offlineCopy,
      openForgot,
      passkey,
      password,
      providers,
      resetAddressEntry,
      retry,
      retryClient,
      scene,
      screenName,
      screens,
      sendReset,
      serverCopy,
      setScreen,
      signIn,
      staff,
      busy,
      validReturn,
      help: HELP_URL
    }
  }
})
</script>

<style scoped>
a.auth-link {
  color: var(--m3d-accent-text);
}

.auth-sub,
.auth-text {
  color: color-mix(in srgb, var(--m3d-text-muted) 75%, var(--m3d-text));
}

.auth-text bdi {
  overflow-wrap: anywhere;
}

.passkey-actions {
  gap: 12px;
}

.signin-form,
.signin-skeleton {
  display: flex;
  flex-direction: column;
  gap: var(--auth-gap, 16px);
}

.signin-skeleton span {
  height: 52px;
  border-radius: 14px;
  background: var(--m3d-fill-2);
}

.signin-skeleton span:first-child {
  height: 32px;
}

.signin-chip {
  display: flex;
  min-width: 0;
  padding: 0;
  margin: 0;
  border: 0;
}

.signin-alternative {
  align-self: flex-start;
}

.signin-forgot {
  margin-top: -8px;
}
</style>
