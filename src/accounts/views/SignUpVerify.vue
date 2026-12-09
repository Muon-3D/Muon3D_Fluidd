<template>
  <AuthLayout
    step="code"
    dense
  >
    <StepLabel
      :step="2"
      name="Verify"
    />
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
    <CodeBoxes
      :error="codeError"
      :rejection-count="rejections"
      :loading="busy"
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
      class="auth-button-link"
      :href="mail.url"
      target="_blank"
      rel="noopener"
    >{{ mail.label }}<span class="auth-visually-hidden"> (opens in a new tab)</span></a>
    <AuthButton
      variant="secondary"
      :disabled="waiting || busy"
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
  </AuthLayout>
</template>

<script lang="ts">
import { computed, defineComponent, getCurrentInstance, onBeforeUnmount, onMounted, ref } from 'vue'
import AccountChip from '../components/AccountChip.vue'
import AuthButton from '../components/AuthButton.vue'
import AuthLayout from '../components/AuthLayout.vue'
import CodeBoxes from '../components/CodeBoxes.vue'
import Countdown from '../components/Countdown.vue'
import InlineAlert from '../components/InlineAlert.vue'
import StepLabel from '../components/StepLabel.vue'
import { ApiProblem, apiFetch } from '../services/api'
import { mailAppFor } from '../services/mail-apps'
import { getPendingSession, signInIssue, type AuthIssue } from '../services/session'
import { getSignupDraft, setSignupDraft } from '../services/signup'

const RESEND_WAIT_S = 60
const offlineCopy = "You're offline. Check your connection and try again."
const serverCopy = 'Something went wrong on our side. Try again.'

type Issue = AuthIssue | { kind: 'info', text: string }

export default defineComponent({
  name: 'SignUpVerify',
  components: { AccountChip, AuthButton, AuthLayout, CodeBoxes, Countdown, InlineAlert, StepLabel },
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
    const issue = ref<Issue | null>(null)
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
      if (error instanceof ApiProblem && error.status === 429) {
        issue.value = signInIssue(error)
        limits.value++
        return
      }
      issue.value = signInIssue(error, false)
    }

    async function verify (code: string) {
      const current = getPendingSession()
      if (!current || busy.value) return
      busy.value = true
      codeError.value = ''
      issue.value = null
      try {
        await apiFetch('/v1/me/email/verify-code', { method: 'POST', bearer: current.token, body: { code } })
        if (mounted) await vm.$router.push({ path: '/welcome', query: forwardQuery })
      } catch (error) {
        if (!mounted) return
        if (error instanceof ApiProblem && error.status === 401) {
          if (error.code === 'code_burned') {
            reject("That code can't be used any more. Send a new one.")
            waiting.value = false
          } else {
            reject("That code didn't work. Check it and try again.")
          }
        } else {
          fail(error)
        }
      } finally {
        busy.value = false
      }
    }

    async function resend () {
      const current = getPendingSession()
      if (!current || waiting.value || resending.value) return
      resending.value = true
      issue.value = null
      resent.value = false
      codeError.value = ''
      try {
        const result = await apiFetch<{ resend_after_s?: number }>('/v1/me/email/verify-resend', { method: 'POST', bearer: current.token })
        if (!mounted) return
        resent.value = true
        startWait(result?.resend_after_s ?? RESEND_WAIT_S)
      } catch (error) {
        if (!mounted) return
        if (error instanceof ApiProblem && error.status === 409 && error.code === 'not_unverified') {
          issue.value = { kind: 'info', text: "The email on this account can't be changed here. Send a new code to confirm it." }
        } else {
          fail(error)
        }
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
      busy,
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
      verify,
      waiting
    }
  }
})
</script>

<style scoped>
.auth-button-link {
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  height: 48px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-fill);
  color: var(--m3d-text);
  font: 600 14px var(--m3d-font-sans);
  text-decoration: none;
}

.auth-button-link:hover {
  background: var(--m3d-fill-strong);
}
</style>
