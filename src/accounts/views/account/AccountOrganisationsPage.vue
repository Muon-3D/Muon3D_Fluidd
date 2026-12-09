<template>
  <div class="org-wrap">
    <h1 class="a-sr">
      Organisations
    </h1>

    <AErrorCard
      v-if="loadError"
      class="org-span-12"
      @retry="load"
    />

    <ACard
      v-else-if="loaded && !orgs.length"
      class="org-span-12"
      data-tid="orgs-empty"
    >
      <AEmpty
        title="You're not in an organisation yet"
        line="Ask an admin to invite you, or accept an invite from your email."
      />
    </ACard>

    <ACard
      v-else-if="orgs.length"
      class="org-span-12"
      data-tid="orgs-list"
    >
      <template #header>
        <h2 class="org-h2">
          Your organisations
          <span class="org-count">{{ orgs.length }}</span>
        </h2>
      </template>

      <ul class="org-list">
        <li
          v-for="org in orgs"
          :key="org.id"
          class="org-row"
          data-tid="orgs-row"
        >
          <div class="org-id">
            <b class="org-name">{{ org.name }}</b>
            <span class="org-meta">
              {{ org.my_role.label }}<template v-if="joined(org)"> · joined {{ joined(org) }}</template><template v-if="org.status === 'suspended'"> · suspended</template>
            </span>
          </div>
          <span
            v-if="org.id === defaultOrg"
            class="org-tag"
            data-tid="orgs-default-tag"
          >Default</span>
          <div class="org-actions">
            <AButton
              v-if="org.id !== defaultOrg && org.status !== 'suspended'"
              size="sm"
              write
              :loading="pending === org.id"
              :data-tid="`orgs-make-default-${org.id}`"
              @click="makeDefault(org)"
            >
              Make default
            </AButton>
            <AButton
              size="sm"
              external
              :href="openUrl(org)"
              :data-tid="`orgs-open-${org.id}`"
            >
              Open in Control
            </AButton>
          </div>
        </li>
      </ul>
    </ACard>
  </div>
</template>

<script lang="ts">
import { defineComponent, onMounted, ref, watch } from 'vue'
import { accountsApi, ApiProblem, isUnauthorized, redirectToSignIn, type AccountOrg } from '../../services/account-api'
import { dayText } from '../../services/account-models'
import { CONTROL_URL } from '../../services/links'
import AButton from '../../ui/AButton.vue'
import ACard from '../../ui/ACard.vue'
import AEmpty from '../../ui/AEmpty.vue'
import AErrorCard from '../../ui/AErrorCard.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from './page-state'

export default defineComponent({
  name: 'AccountOrganisationsPage',
  components: { AButton, ACard, AEmpty, AErrorCard },
  setup () {
    const page = useAccountPage()
    const orgs = ref<AccountOrg[]>([])
    const defaultOrg = ref<string | null>(null)
    const loaded = ref(false)
    const loadError = ref(false)
    const pending = ref<string | null>(null)

    function joined (org: AccountOrg): string {
      if (org.joined_at === undefined) return ''
      const seconds = typeof org.joined_at === 'number' ? org.joined_at : Date.parse(org.joined_at) / 1000
      return Number.isFinite(seconds) ? dayText(seconds) : ''
    }

    // A tab that opens straight on this organisation (Control reads ?org= as a tab-only choice).
    const openUrl = (org: AccountOrg) => `${CONTROL_URL}/?org=${encodeURIComponent(org.id)}`

    async function load () {
      loadError.value = false
      try {
        // The console may not serve the list yet: fall back to what /v1/me already told us.
        const list = await accountsApi.orgs()
        orgs.value = list ? list.items : page.me.value?.orgs ?? []
        defaultOrg.value = list?.default_org ?? null
        loaded.value = true
      } catch (err) {
        if (isUnauthorized(err)) return redirectToSignIn()
        loadError.value = true
      }
    }

    async function makeDefault (org: AccountOrg) {
      if (pending.value) return
      pending.value = org.id
      try {
        await accountsApi.setDefaultOrg(org.id)
        defaultOrg.value = org.id
        showToast({ kind: 'success', text: `${org.name} is now your default.` })
      } catch (err) {
        if (isUnauthorized(err)) return redirectToSignIn()
        showToast({ kind: 'error', text: err instanceof ApiProblem && err.title ? err.title : "Couldn't change your default. Try again." })
      } finally {
        pending.value = null
      }
    }

    onMounted(load)
    watch(() => page.reloadKey.value, load)
    return { orgs, defaultOrg, loaded, loadError, pending, joined, openUrl, load, makeDefault }
  }
})
</script>

<style scoped>
.org-wrap {
  display: contents;
}

.a-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.org-span-12 {
  grid-column: span 12;
}

.org-h2 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font: 600 16px / 1.25 var(--m3d-font-title);
}

.org-count {
  color: var(--m3d-text-muted);
  font: 500 13px / 1 var(--m3d-font-sans);
}

.org-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.org-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-top: 1px solid var(--m3d-border);
}

.org-row:first-child {
  border-top: 0;
}

.org-id {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.org-name {
  overflow: hidden;
  font-size: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.org-meta {
  color: var(--m3d-text-muted);
  font-size: 13px;
}

.org-tag {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--m3d-surface-2);
  color: var(--m3d-text-muted);
  font: 600 12px / 1.4 var(--m3d-font-sans);
}

.org-actions {
  display: flex;
  flex: none;
  gap: 8px;
}

@media (max-width: 599px) {
  .org-row {
    flex-wrap: wrap;
  }

  .org-actions {
    flex: 1 1 100%;
  }

  .org-actions > * {
    flex: 1 1 0;
  }
}
</style>
