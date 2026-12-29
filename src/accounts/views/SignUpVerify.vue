<template>
  <AuthLayout step="code">
    <template v-if="expired">
      <h1 class="auth-h1">
        {{ words.signIn }}
      </h1>
      <AuthButton @click="signIn">
        Sign in
      </AuthButton>
    </template>
    <template v-else-if="alreadyVerified">
      <h1
        class="auth-h1"
        tabindex="-1"
      >
        This email is already verified
      </h1>
      <p
        class="auth-text"
        role="status"
      >
        {{ email }} needs no code. Carry on, or sign in.
      </p>
      <AuthButton @click="carryOn">
        Continue
      </AuthButton>
      <AuthButton
        variant="secondary"
        @click="signIn"
      >
        Sign in
      </AuthButton>
    </template>
    <template v-else>
      <h1
        class="auth-h1"
        tabindex="-1"
      >
        Verify your email
      </h1>
      <AccountChip
        :email="email"
        :name="name"
        @change="change"
      />
      <p class="auth-text">
        Type the 6-digit code we sent.
      </p>
      <SpamHint />
      <CodeBoxes
        label="Code from your e-mail"
        :error="codeError"
        :rejection-count="rejections"
        :loading="busy || limited || resending"
        @complete="verify"
      />
      <InlineAlert
        v-if="issue"
        :variant="issue.kind === 'limited' || issue.kind === 'info' ? (issue.kind === 'limited' ? 'warning' : 'info') : 'danger'"
        :code="issue.kind === 'info' ? undefined : issue.code"
        :request-id="issue.kind === 'info' ? undefined : issue.requestId || undefined"
      >
        <template v-if="issue.kind === 'limited'">
          Too many tries. Try again in <Countdown
            :key="limits"
            :retry-after-s="issue.seconds"
            @done="issue = null"
          />, or use another way.
        </template>
        <template v-else-if="issue.kind === 'info'">
          {{ issue.text }}
        </template>
        <template v-else-if="issue.kind === 'offline'">
          {{ offlineCopy }}
        </template>
        <template v-else>
          {{ serverCopy }}
        </template>
      </InlineAlert>
      <p
        v-if="resent"
        class="auth-text"
        role="status"
      >
        We've sent a new code.
      </p>
      <a
        v-if="mail"
        class="auth-mail"
        :href="mail.url"
        target="_blank"
        rel="noopener"
      >{{ mail.label }}<span class="auth-visually-hidden"> (opens in a new tab)</span></a>
      <AuthButton
        variant="secondary"
        :disabled="waiting || busy || limited"
        :loading="resending"
        :aria-describedby="waiting ? 'verify-resend-wait' : undefined"
        @click="resend"
      >
        <template v-if="waiting">
          Resend in <span id="verify-resend-wait"><Countdown
            :key="resendKey"
            :retry-after-s="resendAfter"
            @done="waiting = false"
          /></span>
        </template>
        <template v-else>
          Send a new code
        </template>
      </AuthButton>
      <p class="auth-text auth-small">
        Wrong email? <AuthButton
          variant="link"
          :disabled="busy"
          @click="change"
        >
          Change
        </AuthButton>
      </p>
    </template>
  </AuthLayout>
</template>

<script lang="ts">
import { computed, defineComponent, getCurrentInstance, onBeforeUnmount, onMounted, ref } from 'vue'
import AccountChip from '../components/AccountChip.vue'
import SpamHint from '../components/SpamHint.vue'
import AuthButton from '../components/AuthButton.vue'
import AuthLayout from '../components/AuthLayout.vue'
import CodeBoxes from '../components/CodeBoxes.vue'
import Countdown from '../components/Countdown.vue'
import InlineAlert from '../components/InlineAlert.vue'
import { words } from '../services/words'
import { ApiProblem, apiFetch } from '../services/api'
import { mailAppFor } from '../services/mail-apps'
import { clearPendingSession, getPendingSession, signInSessionRequest, signInIssue, type AuthIssue } from '../services/session'
import { getSignupDraft, setSignupDraft, setWelcomeNotice, takeVerifyNotice } from '../services/signup'
import { isAlreadyVerified } from '../services/verify-email'

const RESEND_WAIT_S = 60
const offlineCopy = "You're offline. Check your connection and try again."
const serverCopy = 'Something went wrong on our side. Try again.'
const ALREADY_COPY = 'This email is already verified.'

type Issue = AuthIssue | { kind: 'info', text: string }

export default defineComponent({
  name: 'SignUpVerify',
  components: { AccountChip, AuthButton, AuthLayout, CodeBoxes, Countdown, InlineAlert, SpamHint },
  setup () {
    const vm = getCurrentInstance()!.proxy
    const query = vm.$route.query
    const forwardQuery = Object.fromEntries(
      (['client', 'return'] as const).flatMap(key => typeof query[key] === 'string' ? [[key, query[key] as string]] : [])
    )
    const session = getPendingSession()
    const email = ref(session?.account.email ?? '')
    const name = ref(session?.account.name ?? '')
    const codeError = ref('')
    const rejections = ref(0)
    const busy = ref(false)
    const resending = ref(false)
    const resent = ref(false)
    const alreadyVerified = ref(false)
    const notice = takeVerifyNotice()
    const issue = ref<Issue | null>(notice ? { kind: 'info', text: notice } : null)
    const expired = ref(false)
    const limited = computed(() => issue.value?.kind === 'limited')
    const limits = ref(0)
    const waiting = ref(true)
    const resendAfter = ref(RESEND_WAIT_S)
    const resendKey = ref(0)
    const mail = computed(() => mailAppFor(email.value))
    let mounted = true

    function online () {
      if (issue.value?.kind === 'offline') issue.value = null
    }

    onMounted(() => {
      document.title = 'Verify your email · MUON3D'
      window.addEventListener('online', online)
    })
    onBeforeUnmount(() => {
      mounted = false
      window.removeEventListener('online', online)
    })

    function reject (message: string) {
      codeError.value = message
      rejections.value++
    }

    function startWait (seconds: number) {
      resendAfter.value = seconds
      resendKey.value++
      waiting.value = true
    }

    function fail (error: unknown) {
      if (error instanceof ApiProblem && (error.code === 'invalid_token' || error.status === 403)) {
        if (getPendingSession() === session) {
          clearPendingSession()
          setSignupDraft(null)
        }
        expired.value = true
        return
      }
      if (error instanceof ApiProblem && error.status === 429) {
        issue.value = signInIssue(error)
        limits.value++
        return
      }
      issue.value = signInIssue(error, false)
    }

    function carryOn () {
      return vm.$router.push({ path: '/welcome', query: forwardQuery })
    }

    function signIn () {
      vm.$router.push({ path: '/signin', query: forwardQuery })
    }

    async function verify (code: string) {
      const current = getPendingSession()
      if (!current || busy.value || limited.value || resending.value) return
      busy.value = true
      codeError.value = ''
      issue.value = null
      try {
        const result = await apiFetch<{ already?: boolean }>('/v1/me/email/verify-code', { method: 'POST', ...signInSessionRequest(current), body: { code } })
        if (!mounted) return
        if (result?.already) setWelcomeNotice(ALREADY_COPY)
        await carryOn()
      } catch (error) {
        if (!mounted) return
        if (isAlreadyVerified(error)) {
          setWelcomeNotice(ALREADY_COPY)
          await carryOn()
        } else if (error instanceof ApiProblem && error.status === 401 && error.code !== 'invalid_token') {
          if (error.code === 'code_burned') {
            reject("That code can't be used any more. Send a new one.")
            waiting.value = false
          } else {
            reject("That code didn't work. Check it and try again.")
          }
        } else {
          rejections.value++
          fail(error)
        }
      } finally {
        busy.value = false
      }
    }

    async function resend () {
      const current = getPendingSession()
      if (!current || waiting.value || resending.value || busy.value || limited.value) return
      resending.value = true
      issue.value = null
      resent.value = false
      codeError.value = ''
      try {
        const result = await apiFetch<{ resend_after_s?: number, already_verified?: boolean }>('/v1/me/email/verify-resend', { method: 'POST', ...signInSessionRequest(current) })
        if (!mounted) return
        if (result?.already_verified) {
          alreadyVerified.value = true
          return
        }
        resent.value = true
        startWait(result?.resend_after_s ?? RESEND_WAIT_S)
      } catch (error) {
        if (!mounted) return
        if (isAlreadyVerified(error)) alreadyVerified.value = true
        else fail(error)
      } finally {
        resending.value = false
      }
    }

    function change () {
      if (busy.value) return
      const draft = getSignupDraft()
      setSignupDraft({ name: name.value, email: email.value, age: draft?.age ?? '', replaceEmail: true })
      vm.$router.push({ path: '/signup', query: forwardQuery })
    }

    return {
      words,
      expired,
      limited,
      alreadyVerified,
      busy,
      carryOn,
      change,
      codeError,
      email,
      issue,
      limits,
      mail,
      name,
      offlineCopy,
      rejections,
      resend,
      resendAfter,
      resendKey,
      resending,
      resent,
      serverCopy,
      signIn,
      verify,
      waiting
    }
  }
})
</script>
