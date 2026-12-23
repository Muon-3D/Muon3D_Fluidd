<template>
  <AuthLayout>
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      {{ heading }}
    </h1>
    <p class="auth-text">
      Every Muon3D site in this browser is signed out. Your other devices stay signed in.
    </p>
    <InlineAlert
      v-if="failed"
      variant="danger"
    >
      You are still signed in. Try again.
    </InlineAlert>
    <AuthButton
      :loading="busy"
      :disabled="busy"
      data-tid="sign-out-confirm"
      @click="confirm"
    >
      Sign out
    </AuthButton>
    <router-link
      class="auth-link"
      to="/account"
      data-tid="sign-out-stay"
    >
      Stay signed in
    </router-link>
  </AuthLayout>
</template>

<script lang="ts">
import { defineComponent, onMounted, ref } from 'vue'
import AuthButton from '../components/AuthButton.vue'
import AuthLayout from '../components/AuthLayout.vue'
import InlineAlert from '../components/InlineAlert.vue'
import { signOut } from '../services/session'

const heading = 'Sign out of Muon3D in this browser?'

/** Opening this page ends nothing: a link from anywhere can lead here. Only the button signs out. */
export default defineComponent({
  name: 'SignOut',
  components: { AuthButton, AuthLayout, InlineAlert },
  setup () {
    const busy = ref(false)
    const failed = ref(false)
    onMounted(() => { document.title = 'Sign out · MUON3D' })

    async function confirm () {
      busy.value = true
      failed.value = false
      try {
        await signOut()
      } catch {
        busy.value = false
        failed.value = true
      }
    }

    return { heading, busy, failed, confirm }
  }
})
</script>
