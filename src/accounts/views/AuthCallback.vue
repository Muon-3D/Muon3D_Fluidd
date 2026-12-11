<template>
  <AuthLayout step="choose">
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      {{ failed ? "We couldn't sign you in" : 'Signing you in' }}
    </h1>
    <p
      class="auth-text"
      role="status"
    >
      {{ failed ? 'That sign-in did not start here, or it has expired.' : 'One moment.' }}
    </p>
    <AuthButton
      v-if="failed"
      @click="toSignIn"
    >
      Back to sign-in
    </AuthButton>
  </AuthLayout>
</template>

<script lang="ts">
import { defineComponent, getCurrentInstance, onBeforeUnmount, onMounted, ref } from 'vue'
import AuthLayout from '../components/AuthLayout.vue'
import AuthButton from '../components/AuthButton.vue'
import { completeCallback, dropCallbackReferrer, holdCallbackReferrer } from '../services/oauth'

/** KAN-9877: the top-level return from `/authorize` for the account pages' own client. */
export default defineComponent({
  name: 'AuthCallback',
  components: { AuthLayout, AuthButton },
  setup () {
    const vm = getCurrentInstance()!.proxy
    const failed = ref(false)
    // The address was already cleared by the router's guard; from here on nothing this page sends carries a referrer.
    holdCallbackReferrer()

    function toSignIn () {
      vm.$router.replace({ path: '/signin', query: { client: 'accounts' } }).catch(() => {})
    }

    onMounted(async () => {
      let next: string | null = null
      try {
        next = await completeCallback(String(vm.$route.meta?.q ?? ''))
      } catch {
        next = null
      }
      // Referrers go back to normal; the code and state left the address already.
      dropCallbackReferrer()
      if (next) vm.$router.replace(next).catch(() => {})
      else failed.value = true
    })

    // Gone from the page before it is done too (a back button mid-exchange).
    onBeforeUnmount(dropCallbackReferrer)

    return { failed, toSignIn }
  }
})
</script>
