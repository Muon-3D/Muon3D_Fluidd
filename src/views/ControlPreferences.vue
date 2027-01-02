<template>
  <div
    class="control-preferences acct-pane"
    data-tid="account-pane"
  >
    <router-link
      v-if="printerBack"
      :to="printerBack"
      class="acct-back"
      data-tid="account-printer-return"
    >
      Back to printer
    </router-link>
    <account-appearance v-if="section === 'appearance'" />
    <library-settings v-else-if="consoleHere && section === 'library'" />
    <p v-else-if="!ready">
      Loading…
    </p>
    <router-link
      v-else-if="!accountId"
      data-tid="account-signed-out"
      to="/sign-in"
    >
      Sign in to continue
    </router-link>
    <a
      v-else-if="!consoleHere"
      data-tid="account-open-console"
      :href="consoleUrl"
    >Open settings on {{ product }}</a>
    <account-plan
      v-else-if="section === 'plan'"
      :key="accountId"
    />
    <template v-else-if="section === 'community'">
      <a
        v-if="returnToLibrary"
        :href="returnToLibrary"
        class="acct-back"
        :class="{ 'acct-back--saved': profileSaved }"
        data-tid="account-library-return"
      >Back to Library</a>
      <library-profile
        :key="accountId"
        @saved="profileSaved = true"
      />
    </template>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import { activeSlug } from '@/services/printer-pages'
import { accountCameFrom, backTarget } from '@/services/account/came-from'
import { libraryReturnUrl } from '@/services/account/model'
import { cloudState } from '@/services/muon-cloud/state'
import { cloudBaseUrl } from '@/services/muon-cloud/api'
import { consoleServesPage } from '@/services/muon-cloud/centralLogin'
import '@/scss/muon3d-account.scss'
import { PRODUCT_FULL } from '@/services/suite/product-name'

export default defineComponent({
  components: {
    AccountAppearance: () => import('@/components/account/AccountAppearance.vue'),
    LibrarySettings: () => import('@/components/settings/LibrarySettings.vue'),
    LibraryProfile: () => import('@/components/account/LibraryProfile.vue'),
    AccountPlan: () => import('@/components/account/AccountPlan.vue')
  },
  props: { section: { type: String, required: true } },
  data: () => ({ profileSaved: false, product: PRODUCT_FULL }),
  computed: {
    printerBack (): string | null {
      const slug = activeSlug()
      return slug && !this.returnToLibrary ? backTarget(accountCameFrom.path, slug) : null
    },
    ready: () => cloudState.ready,
    accountId: () => cloudState.account?.id,
    consoleHere: () => consoleServesPage(),
    consoleUrl (): string { return cloudBaseUrl() + this.$route.path },
    returnToLibrary (): string | null { return libraryReturnUrl(this.$route.query.return) }
  }
})
</script>

<style scoped>
.control-preferences { max-width: 960px; padding: 24px; margin: auto; }
@media (max-width: 600px) {
  .control-preferences { padding: 12px; }
}
</style>
