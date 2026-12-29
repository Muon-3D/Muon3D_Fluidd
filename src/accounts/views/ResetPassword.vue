<template>
  <AuthLayout
    :step="screen === 'form' ? 'password' : 'code'"
    dense
  >
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      {{ headings[screen] }}
    </h1>

    <template v-if="screen === 'email'">
      <p class="auth-text">
        Enter the email address the code was sent to.
      </p>
      <form
        class="reset-form"
        novalidate
        @submit.prevent="useEmail"
      >
        <AuthField
          id="accounts-reset-code-email"
          v-model="email"
          label="Email"
          type="email"
          placeholder="you@example.com"
          autocomplete="email"
          autocapitalize="none"
          spellcheck="false"
          inputmode="email"
          :error="emailError"
        />
        <AuthButton type="submit">
          Continue
        </AuthButton>
      </form>
    </template>

    <template v-else-if="screen === 'code'">
      <AccountChip
        v-if="email"
        :email="email"
        @change="changeEmail"
      />
      <p class="auth-text">
        Type the 6-digit code from the email.
      </p>
      <CodeBoxes
        label="Code from your e-mail"
        :error="codeError"
        :rejection-count="rejections"
        :loading="busy || issue?.kind === 'limited'"
        @complete="verify"
      />
      <InlineAlert
        v-if="issue"
        :variant="issue.kind === 'limited' ? 'warning' : 'danger'"
        :code="issue.kind === 'server' ? issue.code : undefined"
        :request-id="issue.kind === 'server' ? issue.requestId || undefined : undefined"
      >
        <template v-if="issue.kind === 'limited'">
          Too many tries. Try again in <Countdown
            :key="limits"
            :retry-after-s="issue.seconds"
            @done="issue = null"
          />, or ask for a new code.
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
        :disabled="busy"
        @click="askAgain"
      >
        Send a new link
      </AuthButton>
    </template>

    <template v-else-if="screen === 'form'">
      <p class="auth-text">
        At least {{ minPassword }} characters. You'll be signed out on every device.
      </p>
      <form
        class="reset-form"
        novalidate
        @submit.prevent="save"
      >
        <AuthField
          id="accounts-reset-password"
          v-model="password"
          label="New password"
          type="password"
          autocomplete="new-password"
          aria-describedby="accounts-reset-strength"
          :error="passwordFieldError"
          :disabled="busy"
        />
        <StrengthMeter
          hint-id="accounts-reset-strength"
          :password="password"
        />
        <AuthField
          id="accounts-reset-again"
          v-model="again"
          label="Confirm new password"
          type="password"
          autocomplete="new-password"
          :error="againError"
          :disabled="busy"
        />
        <InlineAlert
          v-if="issue"
          :variant="issue.kind === 'limited' ? 'warning' : 'danger'"
          :code="issue.kind === 'server' ? issue.code : undefined"
          :request-id="issue.kind === 'server' ? issue.requestId || undefined : undefined"
        >
          <template v-if="issue.kind === 'limited'">
            Too many tries. Try again in <Countdown
              :key="limits"
              :retry-after-s="issue.seconds"
              @done="issue = null"
            />.
          </template>
          <template v-else-if="issue.kind === 'offline'">
            {{ offlineCopy }}
          </template>
          <template v-else>
            {{ serverCopy }}
          </template>
        </InlineAlert>
        <AuthButton
          type="submit"
          :disabled="busy"
          :loading="busy"
        >
          Save password
        </AuthButton>
      </form>
    </template>

    <template v-else-if="screen === 'done'">
      <p class="auth-text">
        Sign in with your new password.
      </p>
      <AuthButton @click="signIn">
        Sign in
      </AuthButton>
    </template>

    <template v-else>
      <p class="auth-text">
        Reset links and codes work once, for 1 hour. A newer request replaces older ones.
      </p>
      <AuthButton @click="askAgain">
        Send a new link
      </AuthButton>
    </template>
  </AuthLayout>
</template>

<script lang="ts">
import { defineComponent, getCurrentInstance, onBeforeUnmount, onMounted, ref } from 'vue'
import AccountChip from '../components/AccountChip.vue'
import AuthButton from '../components/AuthButton.vue'
import AuthField from '../components/AuthField.vue'
import AuthLayout from '../components/AuthLayout.vue'
import CodeBoxes from '../components/CodeBoxes.vue'
import Countdown from '../components/Countdown.vue'
import InlineAlert from '../components/InlineAlert.vue'
import StrengthMeter from '../components/StrengthMeter.vue'
import { words } from '../services/words'
import { parseReturn } from '../services/return'
import { leaveDoneNotice } from '../services/notices'
import { ApiProblem } from '../services/api'
import {
  clearResetAddress, getResetAddress, passwordError, resetPassword, setResetAddress, tokenFromHash, verifyResetCode
} from '../services/reset'
import { signInIssue, type AuthIssue } from '../services/session'
import { MIN_PASSWORD, validEmail } from '../services/signup'

type Screen = 'email' | 'code' | 'form' | 'done' | 'invalid'

/** A code that failed this many times is treated as spent, as the console does (it ends the code and the link). */
const CODE_TRIES = 5
const headings: Record<Screen, string> = {
  email: 'Enter your code',
  code: 'Enter your code',
  form: 'Choose a new password',
  done: 'Password changed',
  invalid: 'This link has expired'
}
const offlineCopy = "You're offline. Check your connection and try again."
const serverCopy = 'Something went wrong on our side. Try again.'

export default defineComponent({
  name: 'ResetPassword',
  components: { AccountChip, AuthButton, AuthField, AuthLayout, CodeBoxes, Countdown, InlineAlert, StrengthMeter },
  setup () {
    const vm = getCurrentInstance()!.proxy
    // The token in a mailed link is in the fragment: take it out of the address bar at once.
    let token = tokenFromHash(window.location.hash)
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search)

    const email = ref(getResetAddress())
    const screen = ref<Screen>(token ? 'form' : email.value ? 'code' : 'email')
    const emailError = ref('')
    const codeError = ref('')
    const rejections = ref(0)
    const wrongTries = ref(0)
    const password = ref('')
    const again = ref('')
    const passwordFieldError = ref('')
    const againError = ref('')
    const busy = ref(false)
    const issue = ref<AuthIssue | null>(null)
    const limits = ref(0)
    let mounted = true

    onMounted(() => { document.title = 'Reset your password · MUON3D' })
    onBeforeUnmount(() => {
      mounted = false
      token = ''
    })

    function fail (error: unknown) {
      if (error instanceof ApiProblem && error.status === 429) limits.value++
      issue.value = signInIssue(error)
    }

    function useEmail () {
      if (!validEmail(email.value)) {
        emailError.value = 'Enter an email address like you@example.com.'
        return
      }
      emailError.value = ''
      setResetAddress(email.value)
      screen.value = 'code'
    }

    function changeEmail () {
      screen.value = 'email'
    }

    async function verify (code: string) {
      if (busy.value || issue.value?.kind === 'limited') return
      busy.value = true
      codeError.value = ''
      issue.value = null
      try {
        token = await verifyResetCode(email.value, code)
        clearResetAddress()
        if (mounted) screen.value = 'form'
      } catch (error) {
        if (!mounted) return
        if (error instanceof ApiProblem && error.status === 401) {
          wrongTries.value++
          if (wrongTries.value >= CODE_TRIES) {
            screen.value = 'invalid'
          } else {
            codeError.value = "That code didn't work. Check it and try again."
            rejections.value++
          }
        } else {
          rejections.value++
          fail(error)
        }
      } finally {
        busy.value = false
      }
    }

    async function save () {
      if (busy.value || issue.value?.kind === 'limited') return
      const problem = passwordError(password.value, again.value)
      passwordFieldError.value = password.value.length < MIN_PASSWORD ? problem : ''
      againError.value = problem && !passwordFieldError.value ? problem : ''
      if (passwordFieldError.value || againError.value) return
      busy.value = true
      issue.value = null
      try {
        await resetPassword(token, password.value)
        token = ''
        password.value = ''
        again.value = ''
        if (mounted) screen.value = 'done'
      } catch (error) {
        if (!mounted) return
        if (error instanceof ApiProblem && error.status === 400) {
          // The console says 400 for a spent link and for a password it will not take: only the second names the password.
          if (/password/i.test(error.message)) {
            const minimum = /^use a password of at least (\d{1,3}) characters\.?$/i.exec(error.detail)
            passwordFieldError.value = minimum ? `Use a password of at least ${minimum[1]} characters.` : words.retry
          } else {
            token = ''
            screen.value = 'invalid'
          }
        } else {
          fail(error)
        }
      } finally {
        busy.value = false
      }
    }

    const continueTo = parseReturn({ return: vm.$route.params?.continueTo })

    function askAgain () {
      if (continueTo) return vm.$router.push({ name: 'SignIn', params: { continueTo }, query: { reset: '1' } })
      vm.$router.push({ path: '/signin', query: { reset: '1' } })
    }

    function signIn () {
      leaveDoneNotice('Password changed. Sign in with your new password.')
      if (continueTo) return vm.$router.push({ name: 'SignIn', params: { continueTo }, query: {} })
      vm.$router.push('/signin')
    }

    return {
      again,
      againError,
      askAgain,
      busy,
      changeEmail,
      codeError,
      email,
      emailError,
      headings,
      issue,
      limits,
      minPassword: MIN_PASSWORD,
      offlineCopy,
      password,
      passwordFieldError,
      rejections,
      save,
      screen,
      serverCopy,
      signIn,
      useEmail,
      verify
    }
  }
})
</script>

<style scoped>
.reset-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
</style>
