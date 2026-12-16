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
    <AButton
      v-if="hasPasskey"
      variant="primary"
      data-tid="reauth-passkey"
      :loading="passkeyBusy"
      :disabled="passkeyBusy"
      @click="confirmPasskey"
    >
      Confirm with passkey
    </AButton>
    <form
      v-if="hasPassword && !hasPasskey"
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
    <p
      v-else-if="!hasPasskey"
      class="reauth__note"
    >
      This account has no password. Sign out and sign in again, then do this within ten minutes.
    </p>
    <p
      v-if="error"
      class="reauth__error"
      role="alert"
    >
      {{ error }}
    </p>
    <template #actions>
      <AButton
        data-dialog-cancel
        :disabled="passkeyBusy"
        @click="$emit('cancel')"
      >
        Cancel
      </AButton>
      <AButton
        v-if="hasPassword && !hasPasskey"
        variant="primary"
        type="submit"
        form="acct-reauth-form"
        :disabled="!password || (needsCode && !code.trim())"
      >
        Continue
      </AButton>
    </template>
  </ADialog>
</template>

<script lang="ts">
import { defineComponent, onBeforeUnmount, ref, watch } from 'vue'
import { cancelledPasskey, passkeysSupported, usePasskey } from '@/services/account/webauthn'
import AuthField from '../../components/AuthField.vue'
import AButton from '../../ui/AButton.vue'
import ADialog from '../../ui/ADialog.vue'
import { accountsApi, ApiProblem, type ReauthBody } from '../../services/account-api'

export default defineComponent({
  name: 'AccountReauthDialog',
  components: { AButton, ADialog, AuthField },
  props: {
    open: Boolean,
    needsCode: Boolean,
    hasPassword: { type: Boolean, default: true },
    hasPasskey: Boolean,
    reason: { type: String, default: '' }
  },
  emits: ['submit', 'cancel'],
  setup (props, { emit }) {
    const password = ref('')
    const code = ref('')
    const error = ref('')
    const passkeyBusy = ref(false)

    let generation = 0
    onBeforeUnmount(() => { generation++ })
    watch(() => props.open, () => {
      generation++
      password.value = ''
      code.value = ''
      error.value = ''
      passkeyBusy.value = false
    })

    function submit () {
      if (passkeyBusy.value || props.hasPasskey || !password.value || (props.needsCode && !code.value.trim())) return
      const body: ReauthBody = {}
      if (password.value) body.password = password.value
      if (code.value.trim()) body.code = code.value.trim()
      emit('submit', body)
    }

    async function confirmPasskey () {
      if (passkeyBusy.value) return
      const started = generation
      passkeyBusy.value = true
      error.value = ''
      try {
        if (!passkeysSupported()) throw new Error('Passkeys are not supported in this browser.')
        const options = await accountsApi.passkeyReauthOptions()
        const fresh = () => {
          if (generation !== started || !props.open) throw new Error()
          if (!Number.isFinite(options.expires_at) || options.expires_at * 1000 <= Date.now()) {
            throw new Error('Passkey confirmation expired. Try again.')
          }
        }
        fresh()
        const credential = await usePasskey(options.options.publicKey)
        fresh()
        const result = await accountsApi.passkeyReauth(options.ceremony_id, credential)
        fresh()
        if (result.ok !== true) throw new Error('Passkey confirmation failed.')
        emit('submit', {})
      } catch (err) {
        if (generation !== started || !props.open) return
        if (cancelledPasskey(err)) {
          error.value = 'Passkey confirmation cancelled. No action was sent.'
        } else if (err instanceof ApiProblem) {
          error.value = err.detail || err.title
        } else if (err instanceof Error) {
          error.value = err.message
        } else {
          error.value = "Couldn't confirm with a passkey."
        }
      } finally {
        if (started === generation) passkeyBusy.value = false
      }
    }

    return { password, code, error, passkeyBusy, submit, confirmPasskey }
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

.reauth__note {
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
  line-height: 1.45;
}

.reauth__error {
  margin: 0;
  color: var(--m3d-danger);
  font-size: 13px;
  line-height: 1.45;
}
</style>
