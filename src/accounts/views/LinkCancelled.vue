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
      {{ issue.kind === 'offline' ? offlineCopy : serverCopy }}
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
import InlineAlert from '../components/InlineAlert.vue'
import { ApiProblem, apiFetch } from '../services/api'
import { clearCancelState, takeCancelState } from '../services/link-cancel'
import { signInIssue, type AuthIssue } from '../services/session'

const offlineCopy = "You're offline. Check your connection and try again."
const serverCopy = 'Something went wrong on our side. Try again.'

export default defineComponent({
  name: 'LinkCancelled',
  components: { AuthButton, AuthLayout, InlineAlert },
  setup () {
    const vm = getCurrentInstance()!.proxy
    const state = takeCancelState()
    const busy = ref(false)
    const sent = ref(false)
    const issue = ref<AuthIssue | null>(null)
    const maskedEmail = state?.maskedEmail ?? ''
    const signInTarget = { path: '/signin', query: state?.continuePath ? { return: state.continuePath } : {} }

    onMounted(() => { document.title = "We've cancelled this link · MUON3D" })

    async function reset () {
      if (busy.value) return
      // Without a ticket (the page was reloaded) the sign-in page offers the reset itself.
      if (!state?.ticket) {
        vm.$router.push({ path: '/signin', query: { reset: '1' } })
        return
      }
      busy.value = true
      issue.value = null
      try {
        await apiFetch('/v1/auth/password/forgot-ticket', { method: 'POST', body: { reset_ticket: state.ticket } })
        clearCancelState()
        sent.value = true
      } catch (error) {
        if (error instanceof ApiProblem && error.status === 401) vm.$router.push({ path: '/signin', query: { reset: '1' } })
        else issue.value = signInIssue(error, false)
      } finally {
        busy.value = false
      }
    }

    function backToSignIn () {
      vm.$router.push(signInTarget)
    }

    return { backToSignIn, busy, issue, maskedEmail, offlineCopy, reset, sent, serverCopy, signInTarget }
  }
})
</script>
