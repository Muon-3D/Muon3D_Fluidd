<template>
  <AuthLayout art="gate">
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      {{ heading }}
    </h1>
    <p
      v-if="name"
      class="auth-text"
    >
      Hi {{ name }}. You're signed in to your Muon3D account.
    </p>
    <router-link
      class="auth-link"
      to="/account"
    >
      Go to your account
    </router-link>
    <router-link
      class="auth-link"
      to="/signin"
    >
      Sign in with another account
    </router-link>
  </AuthLayout>
</template>

<script lang="ts">
import { defineComponent, getCurrentInstance, onBeforeUnmount, onMounted, ref } from 'vue'
import AuthLayout from '../components/AuthLayout.vue'
import { getConfirmContext } from '../services/confirm'

const heading = 'This area is for Muon3D staff'

export default defineComponent({
  name: 'StaffOnly',
  components: { AuthLayout },
  setup () {
    const vm = getCurrentInstance()!.proxy
    const name = ref('')
    const controller = new AbortController()
    onBeforeUnmount(() => controller.abort())
    onMounted(async () => {
      document.title = heading + ' · MUON3D'
      const from = vm.$route.query.from
      const client = typeof from === 'string' && from ? from : 'admin'
      try {
        const context = await getConfirmContext(client, controller.signal)
        if (!controller.signal.aborted) name.value = context.account.display_name
      } catch {
        // Both links are available even without an active session.
      }
    })
    return { heading, name }
  }
})
</script>
