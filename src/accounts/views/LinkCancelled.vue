<template>
  <AuthLayout step="choose">
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      We've cancelled this link
    </h1>
    <p class="auth-text">
      Nothing was signed in. If you didn't ask for it, someone may know your email address; your account is still safe.
    </p>
    <InlineAlert
      v-if="issue"
      variant="danger"
      :code="'code' in issue ? issue.code : undefined"
      :request-id="'requestId' in issue ? issue.requestId || undefined : undefined"
    >
      <template v-if="issue.kind === 'limited'">
        {{ words.wait }}
        <Countdown
          :retry-after-s="issue.seconds"
          @done="issue = null"
        />
      </template>
      <template v-else>
        {{ issue.kind === 'offline' ? offlineCopy : serverCopy }}
      </template>
    </InlineAlert>
    <p
      v-if="sent"
      class="auth-text"
      role="status"
    >
      We've sent a password reset link to {{ maskedEmail }}.
    </p>
    <AuthButton
      v-else
      :loading="busy"
      :disabled="!!issue && issue.kind === 'limited'"
      @click="reset"
    >
      Reset your password
    </AuthButton>
    <AuthButton
      variant="quiet"
      @click="backToSignIn"
    >
      Back to sign-in
    </AuthButton>
  </AuthLayout>
</template>

<script lang="ts">
import { defineComponent, getCurrentInstance, onMounted, ref } from 'vue'
import AuthButton from '../components/AuthButton.vue'
import AuthLayout from '../components/AuthLayout.vue'
import Countdown from '../components/Countdown.vue'
import { words } from '../services/words'
import InlineAlert from '../components/InlineAlert.vue'
import { ApiProblem, apiFetch } from '../services/api'
import { clearCancelState, takeCancelState } from '../services/link-cancel'
import { signInIssue, type AuthIssue } from '../services/session'

const offlineCopy = "You're offline. Check your connection and try again."
const serverCopy = 'Something went wrong on our side. Try again.'

export default defineComponent({
  name: 'LinkCancelled',
  components: { AuthButton, AuthLayout, Countdown, InlineAlert },
  setup () {
    const vm = getCurrentInstance()!.proxy
    const state = takeCancelState()
    const busy = ref(false)
    const sent = ref(false)
    const issue = ref<AuthIssue | null>(null)
    const maskedEmail = state?.maskedEmail ?? ''
    const signInTarget = { path: '/signin', query: state?.continuePath ? { return: state.continuePath } : {} }

    onMounted(() => { document.title = "We've cancelled this link · MUON3D" })

    function restart () {
      clearCancelState()
      const params = state?.continuePath ? { continueTo: state.continuePath } : undefined
      vm.$router.push({ name: 'SignIn', params, query: { reset: '1' } })
    }

    async function reset () {
      if (busy.value || issue.value?.kind === 'limited') return
      // Without a ticket (the page was reloaded) the sign-in page offers the reset itself.
      if (!state?.ticket) {
        restart()
        return
      }
      busy.value = true
      issue.value = null
      try {
        await apiFetch('/v1/auth/password/forgot-ticket', { method: 'POST', body: { reset_ticket: state.ticket } })
        clearCancelState()
        sent.value = true
      } catch (error) {
        if (error instanceof ApiProblem && (error.status === 401 || error.code === 'reset_restart_required')) restart()
        else issue.value = signInIssue(error)
      } finally {
        busy.value = false
      }
    }

    function backToSignIn () {
      vm.$router.push(signInTarget)
    }

    return { backToSignIn, busy, issue, maskedEmail, offlineCopy, reset, sent, serverCopy, signInTarget, words }
  }
})
</script>
