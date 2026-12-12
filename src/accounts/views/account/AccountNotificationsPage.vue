<template>
  <div class="not-wrap">
    <h1 class="a-sr">
      Notifications
    </h1>

    <ACard
      title="People and access"
      class="not-span"
      data-tid="account-notifications"
    >
      <p
        v-if="loadError"
        class="not-muted"
        role="alert"
        data-tid="notifications-load-error"
      >
        We couldn't load this page. Sign in again to continue.
      </p>
      <p
        v-else-if="unavailable"
        class="not-muted"
      >
        Email notification preferences will appear here once enabled on the account service.
      </p>
      <template v-else-if="prefs">
        <ARow
          title="Access requests"
          help="Email when someone asks to use one of your printers."
        >
          <ASwitch
            :value="prefs.email_access_requests"
            label="Access requests email"
            write
            :pending="pendingKey === 'email_access_requests'"
            @input="toggle('email_access_requests', $event)"
          />
        </ARow>
        <ARow
          title="Printers shared with you"
          help="Email when someone shares a printer with your account."
        >
          <ASwitch
            :value="prefs.email_shared_with_you"
            label="Shared printers email"
            write
            :pending="pendingKey === 'email_shared_with_you'"
            @input="toggle('email_shared_with_you', $event)"
          />
        </ARow>
        <ARow
          title="Community activity"
          help="Comments and updates on models you publish to the Library."
        >
          <ASwitch
            :value="prefs.email_community"
            label="Community email"
            write
            :pending="pendingKey === 'email_community'"
            @input="toggle('email_community', $event)"
          />
        </ARow>
      </template>
    </ACard>

    <ACard
      title="From Muon3D"
      class="not-span"
    >
      <ARow
        v-if="prefs"
        title="News and new features"
        help="A short note when something new ships. Never more than twice a month."
      >
        <ASwitch
          :value="prefs.email_news"
          label="News and new features"
          write
          :pending="pendingKey === 'email_news'"
          @input="toggle('email_news', $event)"
        />
      </ARow>
      <ARow
        title="Security"
        help="Sign-in alerts, password changes and recovery events."
      >
        <span class="not-always">Always on</span>
      </ARow>
    </ACard>
  </div>
</template>

<script lang="ts">
import { defineComponent, onMounted, ref, watch } from 'vue'
import { accountsApi, isUnauthorized, redirectToSignIn, type AccountPreferences } from '../../services/account-api'
import ACard from '../../ui/ACard.vue'
import ARow from '../../ui/ARow.vue'
import ASwitch from '../../ui/ASwitch.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from './page-state'

export default defineComponent({
  name: 'AccountNotificationsPage',
  components: { ACard, ARow, ASwitch },
  setup () {
    const page = useAccountPage()
    const prefs = ref<AccountPreferences | null>(null)
    const unavailable = ref(false)
    const loadError = ref(false)
    const pendingKey = ref('')

    async function load () {
      try {
        const res = await accountsApi.preferences()
        if (!res) unavailable.value = true
        else prefs.value = res
      } catch (err) {
        if (isUnauthorized(err)) {
          // Sent to sign-in, or refused a second trip within a minute: then say so, never a blank page.
          if (!redirectToSignIn()) loadError.value = true
          return
        }
        unavailable.value = true
      }
    }

    async function toggle (key: keyof AccountPreferences, value: boolean) {
      if (!prefs.value) return
      const prev = prefs.value[key]
      prefs.value = { ...prefs.value, [key]: value }
      pendingKey.value = key
      try {
        prefs.value = await accountsApi.setPreferences({ [key]: value })
      } catch {
        prefs.value = { ...prefs.value, [key]: prev }
        showToast({ kind: 'error', text: "That didn't save. Try again." })
      } finally {
        pendingKey.value = ''
      }
    }

    onMounted(load)
    watch(() => page.reloadKey.value, load)

    return { prefs, unavailable, loadError, pendingKey, toggle }
  }
})
</script>

<style scoped>
.not-wrap {
  display: contents;
}

.a-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.not-span {
  grid-column: span 8;
}

.not-muted {
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.not-always {
  color: var(--m3d-text-muted);
  font-size: 13px;
}

@media (max-width: 1099px) {
  .not-span {
    grid-column: 1 / -1;
  }
}
</style>
