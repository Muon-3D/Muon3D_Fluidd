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
        <router-link
          to="/account/security"
          class="prof-link"
        >
          Manage in Sign-in &amp; security
        </router-link>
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
    <ProfileImages class="prof-span" />
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, ref } from 'vue'
import ProfileImages from './ProfileImages.vue'
import AuthField from '../../components/AuthField.vue'
import { accountsApi, ApiProblem } from '../../services/account-api'
import { monthYearText } from '../../services/account-models'
import AButton from '../../ui/AButton.vue'
import ACard from '../../ui/ACard.vue'
import ARow from '../../ui/ARow.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from './page-state'

export default defineComponent({
  name: 'AccountProfilePage',
  components: { AButton, ACard, ARow, AuthField, ProfileImages },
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
        nameError.value = err instanceof ApiProblem ? (err.detail || err.title) : "Couldn't save your name."
      } finally {
        saving.value = false
      }
    }

    async function resend () {
      resending.value = true
      try {
        await accountsApi.resendVerification()
        showToast({ kind: 'success', text: `We sent a new link to ${accountEmail.value}.` })
      } catch (err) {
        showToast({ kind: 'error', text: err instanceof ApiProblem ? err.title : "Couldn't send verification email." })
      } finally {
        resending.value = false
      }
    }

    return {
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

.prof-link {
  color: var(--m3d-accent-text);
  font: 500 13px / 1 var(--m3d-font-sans);
  text-decoration: none;
}

.prof-link:hover {
  text-decoration: underline;
}

@media (max-width: 1099px) {
  .prof-span {
    grid-column: 1 / -1;
  }
}
</style>
