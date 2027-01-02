<template>
  <AuthLayout art="gate">
    <p class="staff-place">
      MUON3D staff only
    </p>
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      {{ heading }}
    </h1>
    <StaffProgress
      mode="staff-only"
      :context="context"
    />
    <AButton
      :href="control"
      variant="primary"
    >
      Go to {{ product }}
      <AIcon name="arrow-right" />
    </AButton>
    <router-link
      class="staff-switch"
      :to="switchAccount"
    >
      Switch account
    </router-link>
  </AuthLayout>
</template>

<script lang="ts">
import { defineComponent, getCurrentInstance, onBeforeUnmount, onMounted, ref } from 'vue'
import AuthLayout from '../components/AuthLayout.vue'
import StaffProgress from '../components/StaffProgress.vue'
import { getConfirmContext, type ConfirmContext } from '../services/confirm'
import { controlOrigin } from '../services/links'
import { confirmReturn, staffSite } from '../services/return'
import AButton from '../ui/AButton.vue'
import AIcon from '../ui/AIcon.vue'
import { PRODUCT_FULL } from '@/services/suite/product-name'

const heading = 'This area is for Muon3D staff'

export default defineComponent({
  name: 'StaffOnly',
  components: { AButton, AIcon, AuthLayout, StaffProgress },
  setup () {
    const vm = getCurrentInstance()!.proxy
    const from = vm.$route.query.from
    const client = typeof from === 'string' && from ? from : 'admin'
    const target = staffSite(client) && confirmReturn({ client, return: vm.$route.params?.return })
    const switchAccount = {
      path: '/signin',
      query: { switch: '1', ...(staffSite(client) ? { client, other: '1' } : {}), ...(target ? { return: target } : {}) }
    }
    const context = ref<ConfirmContext>()
    const controller = new AbortController()
    onBeforeUnmount(() => controller.abort())
    onMounted(async () => {
      document.title = heading + ' · MUON3D'
      try {
        const result = await getConfirmContext(client, controller.signal)
        if (!controller.signal.aborted && result.staff === false) context.value = result
      } catch {
        // Both links are available even without an active session.
      }
    })
    return { product: PRODUCT_FULL, heading, context, control: controlOrigin(), switchAccount }
  }
})
</script>

<style scoped>
.staff-switch {
  display: grid;
  place-items: center;
  min-height: 44px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-fill);
  color: var(--m3d-text);
  font: 600 14px / 20px var(--m3d-font-sans);
  text-decoration: none;
}

.staff-switch:hover {
  background: var(--m3d-fill-strong);
}

.staff-switch:focus-visible {
  outline: 3px solid var(--m3d-focus-ring);
  outline-offset: 2px;
}
</style>
