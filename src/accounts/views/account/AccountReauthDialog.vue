<template>
  <ADialog
    :open="open"
    eyebrow="Confirm it's you"
    title="Verify your identity"
    @close="$emit('cancel')"
  >
    <p class="reauth__reason">
      {{ reason }}
    </p>
    <form
      id="acct-reauth-form"
      class="reauth__form"
      @submit.prevent="submit"
    >
      <AuthField
        id="acct-reauth-password"
        v-model="password"
        label="Password"
        type="password"
        autocomplete="current-password"
      />
      <AuthField
        v-if="needsCode"
        id="acct-reauth-code"
        v-model="code"
        label="Two-step code"
        inputmode="numeric"
        autocomplete="one-time-code"
      />
    </form>
    <template #actions>
      <AButton
        data-dialog-cancel
        @click="$emit('cancel')"
      >
        Cancel
      </AButton>
      <AButton
        variant="primary"
        type="submit"
        form="acct-reauth-form"
        :disabled="!password && !code"
        @click="submit"
      >
        Continue
      </AButton>
    </template>
  </ADialog>
</template>

<script lang="ts">
import { defineComponent, ref, watch } from 'vue'
import AuthField from '../../components/AuthField.vue'
import AButton from '../../ui/AButton.vue'
import ADialog from '../../ui/ADialog.vue'
import type { ReauthBody } from '../../services/account-api'

export default defineComponent({
  name: 'AccountReauthDialog',
  components: { AButton, ADialog, AuthField },
  props: {
    open: Boolean,
    needsCode: Boolean,
    reason: { type: String, default: '' }
  },
  emits: ['submit', 'cancel'],
  setup (props, { emit }) {
    const password = ref('')
    const code = ref('')

    watch(() => props.open, isOpen => {
      if (isOpen) {
        password.value = ''
        code.value = ''
      }
    })

    function submit () {
      const body: ReauthBody = {}
      if (password.value) body.password = password.value
      if (code.value.trim()) body.code = code.value.trim()
      emit('submit', body)
    }

    return { password, code, submit }
  }
})
</script>

<style scoped>
.reauth__reason {
  margin: 0;
}

.reauth__form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
</style>
