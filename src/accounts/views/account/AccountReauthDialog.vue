<template>
  <ADialog
    :open="open"
    eyebrow="Confirm it's you"
    :title="heading"
    @close="$emit('cancel')"
  >
    <p class="reauth__reason">
      {{ reason }}
    </p>
    <AButton
      v-if="hasPasskey && !enteringCode"
      variant="primary"
      data-tid="reauth-passkey"
      :loading="passkeyBusy"
      :disabled="passkeyBusy"
      @click="confirmPasskey"
    >
      Confirm with passkey
    </AButton>
    <form
      v-if="hasPassword || codeOnly"
      id="acct-reauth-form"
      class="reauth__form"
      @submit.prevent="submit"
    >
      <AuthField
        v-if="!enteringCode"
        id="acct-reauth-password"
        v-model="password"
        label="Password"
        type="password"
        :disabled="passkeyBusy"
        autocomplete="current-password"
      />
      <CodeBoxes
        v-else
        label="Authenticator code"
        allow-recovery
        @recovery="recovery = $event"
        autofocus
        @input="code = $event"
      />
    </form>
    <p
      v-else-if="!hasPasskey"
      class="reauth__note"
    >
      This account has no password. Sign in again, then do this within ten minutes.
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
        v-if="recentOnly"
        variant="primary"
        @click="$emit('submit', {})"
      >
        I just signed in
      </AButton>
      <AButton
        v-if="hasPassword || codeOnly"
        variant="primary"
        type="submit"
        form="acct-reauth-form"
        :disabled="passkeyBusy || (enteringCode ? !code : !password)"
      >
        Continue
      </AButton>
    </template>
  </ADialog>
</template>

<script lang="ts">
import { words } from '../../services/words'
import { computed, defineComponent, ref, watch } from 'vue'
import { cancelledPasskey, passkeysSupported, usePasskey } from '@/services/account/webauthn'
import CodeBoxes from '../../components/CodeBoxes.vue'
import AuthField from '../../components/AuthField.vue'
import AButton from '../../ui/AButton.vue'
import ADialog from '../../ui/ADialog.vue'
import { accountsApi, ApiProblem, confirmationMessage, type ReauthBody } from '../../services/account-api'

export default defineComponent({
  name: 'AccountReauthDialog',
  components: { AButton, ADialog, AuthField, CodeBoxes },
  props: {
    open: Boolean,
    needsCode: Boolean,
    codeOnly: Boolean,
    recentOnly: Boolean,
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

    const enteringCode = ref(props.codeOnly)
    const recovery = ref(false)
    const heading = computed(() => {
      if (enteringCode.value) return recovery.value ? words.recovery : words.authenticator
      return props.hasPasskey && !props.hasPassword ? 'Confirm with passkey' : 'Verify your identity'
    })
    let attempt = 0

    watch(() => props.open, () => {
      attempt++
      password.value = ''
      code.value = ''
      error.value = ''
      recovery.value = false
      enteringCode.value = props.codeOnly
      passkeyBusy.value = false
    })

    function submit () {
      if (passkeyBusy.value || (!props.codeOnly && !password.value)) return
      error.value = ''
      if (props.needsCode && !enteringCode.value) {
        enteringCode.value = true
        return
      }
      if (enteringCode.value && !code.value) return
      const body: ReauthBody = {}
      if (password.value) body.password = password.value
      if (code.value) body.code = code.value
      emit('submit', body)
    }

    async function confirmPasskey () {
      if (passkeyBusy.value) return
      const current = ++attempt
      passkeyBusy.value = true
      error.value = ''
      try {
        if (!passkeysSupported()) throw new Error('Passkeys are not supported in this browser.')
        const options = await accountsApi.passkeyReauthOptions()
        const fresh = () => {
          if (!Number.isFinite(options.expires_at) || options.expires_at * 1000 <= Date.now()) {
            throw new Error('Passkey confirmation expired. Try again.')
          }
        }
        if (!props.open || current !== attempt) return
        fresh()
        const credential = await usePasskey(options.options.publicKey)
        if (!props.open || current !== attempt) return
        fresh()
        const answer = await accountsApi.passkeyReauth(options.ceremony_id, credential)
        if (!answer.ok) throw new Error('Couldn’t confirm that passkey. Try again.')
        if (!props.open || current !== attempt) return
        fresh()
        emit('submit', {})
      } catch (err) {
        if (!props.open || current !== attempt) return
        if (cancelledPasskey(err)) {
          error.value = 'Passkey confirmation cancelled. No action was sent.'
        } else if (err instanceof ApiProblem) {
          error.value = err.status === 409 ? 'No passkey found. Try another way to sign in.' : confirmationMessage(err)
        } else if (err instanceof Error) {
          error.value = /^(Passkeys are not supported|Passkey confirmation expired)/.test(err.message) ? err.message : 'Couldn’t confirm that passkey. Try again.'
        } else {
          error.value = "Couldn't confirm with a passkey."
        }
      } finally {
        if (current === attempt) passkeyBusy.value = false
      }
    }

    return { heading, recovery, password, code, enteringCode, error, passkeyBusy, submit, confirmPasskey }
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
