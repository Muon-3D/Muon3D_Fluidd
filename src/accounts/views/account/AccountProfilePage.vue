<template>
  <div class="prof-wrap">
    <h1 class="a-sr">
      Profile
    </h1>

    <ACard
      title="Your profile"
      class="prof-span"
      data-tid="account-profile"
    >
      <ARow
        title="Display name"
        :help="editing ? '' : (accountName || 'Not set')"
      >
        <template v-if="editing">
          <div class="prof-edit">
            <AuthField
              id="acct-profile-name"
              v-model="draftName"
              label="Display name"
              :error="nameError"
            />
            <div class="prof-edit__acts">
              <AButton
                size="sm"
                @click="editing = false"
              >
                Cancel
              </AButton>
              <AButton
                variant="primary"
                size="sm"
                write
                :loading="saving"
                @click="saveName"
              >
                Save
              </AButton>
            </div>
          </div>
        </template>
        <AButton
          v-else
          size="sm"
          write
          data-tid="profile-edit-name"
          @click="startEdit"
        >
          Change
        </AButton>
      </ARow>

      <ARow
        title="Email address"
        :help="accountEmail"
      >
        <AButton
          v-if="!pendingEmail"
          size="sm"
          write
          data-tid="profile-edit-email"
          @click="openEmail"
        >
          Change
        </AButton>
      </ARow>

      <ARow
        v-if="pendingEmail"
        title="New email address"
        :help="`Open the link we sent to ${pendingEmail}. Check your spam folder too. Until then nothing changes.`"
        data-tid="profile-email-pending"
      >
        <AButton
          size="sm"
          write
          :loading="cancellingEmail"
          data-tid="profile-email-cancel"
          @click="cancelEmail"
        >
          Cancel the change
        </AButton>
      </ARow>

      <ARow
        title="Email verification"
        :help="verified ? 'Verified' : 'Not verified yet'"
      >
        <AButton
          v-if="!verified"
          size="sm"
          write
          :loading="resending"
          @click="resend"
        >
          Resend the email
        </AButton>
      </ARow>

      <ARow
        v-if="since"
        title="Member since"
        :help="since"
      />
    </ACard>

    <ADialog
      :open="emailOpen"
      title="Change your email address"
      @close="emailOpen = false"
    >
      <p class="prof-copy">
        We send a link to the new address. Your address changes when you open it, and then you sign in again on every device.
      </p>
      <AuthField
        id="acct-new-email"
        v-model="draftEmail"
        label="New email address"
        type="email"
        autocomplete="email"
        :error="emailError"
        @keydown.enter="saveEmail"
      />
      <template #actions>
        <AButton
          data-dialog-cancel
          @click="emailOpen = false"
        >
          Cancel
        </AButton>
        <AButton
          variant="primary"
          write
          :loading="savingEmail"
          data-tid="profile-email-send"
          @click="saveEmail"
        >
          Send the link
        </AButton>
      </template>
    </ADialog>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, ref } from 'vue'
import AuthField from '../../components/AuthField.vue'
import { words } from '../../services/words'
import { accountsApi, changeMessage, ApiProblem } from '../../services/account-api'
import { monthYearText } from '../../services/account-models'
import AButton from '../../ui/AButton.vue'
import ACard from '../../ui/ACard.vue'
import ADialog from '../../ui/ADialog.vue'
import ARow from '../../ui/ARow.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from './page-state'

export default defineComponent({
  name: 'AccountProfilePage',
  components: { AButton, ACard, ADialog, ARow, AuthField },
  setup () {
    const page = useAccountPage()
    const editing = ref(false)
    const draftName = ref('')
    const nameError = ref('')
    const saving = ref(false)
    const resending = ref(false)

    const accountName = computed(() => page.me.value?.account.name || '')
    const accountEmail = computed(() => page.me.value?.account.email || '')
    const verified = computed(() => page.me.value?.email_verified !== false)
    const since = computed(() => {
      const ts = page.me.value?.account.created_at
      return ts ? monthYearText(ts) : ''
    })

    function startEdit () {
      draftName.value = accountName.value
      nameError.value = ''
      editing.value = true
    }

    async function saveName () {
      const trimmed = draftName.value.trim()
      if (!trimmed) {
        nameError.value = 'Enter your name.'
        return
      }
      if (trimmed.length > 80) {
        nameError.value = 'Keep your name to 80 characters or fewer.'
        return
      }
      saving.value = true
      nameError.value = ''
      try {
        await accountsApi.rename(trimmed)
        await page.refreshMe()
        editing.value = false
        showToast({ kind: 'success', text: 'Display name saved.' })
      } catch (err) {
        nameError.value = changeMessage(err)
      } finally {
        saving.value = false
      }
    }

    const emailOpen = ref(false)
    const draftEmail = ref('')
    const emailError = ref('')
    const savingEmail = ref(false)
    const cancellingEmail = ref(false)
    const pendingEmail = computed(() => page.me.value?.email_pending?.address || '')

    function openEmail () {
      draftEmail.value = ''
      emailError.value = ''
      emailOpen.value = true
    }

    async function saveEmail () {
      if (savingEmail.value) return
      const email = draftEmail.value.trim()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        emailError.value = 'Enter an email address like name@example.com.'
        return
      }
      if (email.toLowerCase() === accountEmail.value.toLowerCase()) {
        emailError.value = 'That is already your address.'
        return
      }
      savingEmail.value = true
      emailError.value = ''
      try {
        const res = await page.withReauth(reauth => accountsApi.changeEmail(email, reauth), 'Confirm it’s you to change your email address.', 'method')
        if (!res) return
        emailOpen.value = false
        await page.refreshMe()
      } catch (err) {
        emailError.value = err instanceof ApiProblem && err.status === 429
          ? 'Too many mails for now. Try again later.'
          : "We couldn't send the link. Try again in a moment."
      } finally {
        savingEmail.value = false
      }
    }

    async function cancelEmail () {
      cancellingEmail.value = true
      try {
        await accountsApi.cancelEmailChange()
        showToast({ kind: 'success', text: 'Your address stays as it is.' })
        await page.refreshMe()
      } catch {
        showToast({ kind: 'error', text: "That didn't work. Try again in a moment." })
      } finally {
        cancellingEmail.value = false
      }
    }

    async function resend () {
      resending.value = true
      try {
        const result = await accountsApi.resendVerification()
        if (result.already_verified) {
          showToast({ kind: 'info', text: words.verified })
          await page.refreshMe()
          return
        }
        showToast({ kind: 'success', text: `We sent a new link to ${accountEmail.value}.` })
      } catch (err) {
        showToast({ kind: 'error', text: changeMessage(err) })
      } finally {
        resending.value = false
      }
    }

    return {
      emailOpen,
      draftEmail,
      emailError,
      savingEmail,
      cancellingEmail,
      pendingEmail,
      openEmail,
      saveEmail,
      cancelEmail,
      editing,
      draftName,
      nameError,
      saving,
      resending,
      accountName,
      accountEmail,
      verified,
      since,
      startEdit,
      saveName,
      resend
    }
  }
})
</script>

<style scoped>
.prof-wrap {
  display: contents;
}

.a-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.prof-span {
  grid-column: span 8;
}

.prof-edit {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 240px;
}

.prof-edit__acts {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.prof-copy {
  margin: 0;
}

@media (max-width: 1099px) {
  .prof-span {
    grid-column: 1 / -1;
  }
}
</style>
