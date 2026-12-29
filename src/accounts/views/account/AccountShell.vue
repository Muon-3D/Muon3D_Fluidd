<template>
  <div class="acct-shell">
    <a
      href="#acct-content"
      class="acct-skip"
    >Skip to content</a>

    <site-header
      class="acct-topbar"
      :options="options"
    />

    <div class="acct-body">
      <nav
        class="acct-rail"
        aria-label="Account sections"
        data-tid="account-rail"
      >
        <router-link
          v-for="item in navItems"
          :key="item.id"
          :to="item.to"
          class="acct-rail__item"
          :class="{ 'acct-rail__item--on': isCurrent(item.to) }"
          :aria-current="isCurrent(item.to) ? 'page' : undefined"
          :data-tid="`account-nav-${item.id}`"
        >
          <AIcon
            :name="item.icon"
            :size="19"
            class="acct-rail__icon"
          />
          <span>{{ item.label }}</span>
        </router-link>

        <a
          :href="helpUrl"
          target="_blank"
          rel="noopener"
          class="acct-rail__item acct-rail__item--bottom"
          data-tid="account-nav-help"
        >
          <AIcon
            name="life-buoy"
            :size="19"
            class="acct-rail__icon"
          />
          <span>Help</span>
          <AIcon
            name="external-link"
            :size="13"
            class="acct-rail__ext"
          />
        </a>
      </nav>

      <div class="acct-col">
        <AccountBand
          :name="accountName"
          :email="accountEmail"
          :avatar-url="avatarUrl"
          :banner-url="state.me.value?.account.images?.banner"
          :created-at="createdAt"
          :printer-count="printerCount"
          :editable="!!state.me.value && !state.writesDisabled.value"
          @edit="imageKind = $event"
        />

        <nav
          ref="phoneNav"
          class="acct-phone-nav"
          aria-label="Account sections"
          data-tid="account-phone-nav"
        >
          <router-link
            v-for="item in navItems"
            :key="item.id"
            :to="item.to"
            class="acct-phone-nav__tab"
            :class="{ 'acct-phone-nav__tab--on': isCurrent(item.to) }"
            :aria-current="isCurrent(item.to) ? 'page' : undefined"
            :data-tid="`account-phone-nav-${item.id}`"
          >
            {{ item.phoneLabel }}
          </router-link>
          <a
            :href="helpUrl"
            target="_blank"
            rel="noopener"
            class="acct-phone-nav__tab"
          >Help ↗</a>
        </nav>

        <main
          id="acct-content"
          class="acct-main"
          tabindex="-1"
          :aria-busy="state.loading.value ? 'true' : undefined"
        >
          <div
            v-if="!state.online.value"
            id="acct-offline-banner"
            class="acct-banner acct-banner--warn"
            role="status"
            data-tid="account-offline-banner"
          >
            You're offline. Changes can't be saved until you're back online.
          </div>

          <div
            v-if="deletionDate"
            class="acct-banner acct-banner--danger"
            role="status"
            data-tid="account-deletion-banner"
          >
            <span>Your account will be deleted on {{ deletionDate }}. Until then you can keep it.</span>
            <AButton
              variant="primary"
              size="sm"
              :loading="cancellingDeletion"
              @click="keepAccount"
            >
              Keep my account
            </AButton>
          </div>

          <div class="acct-grid">
            <AErrorCard
              v-if="state.firstLoadError.value"
              class="acct-span-12"
              :code="errorCode"
              :request-id="errorRequestId"
              v-bind="signedOut ? { title: 'You are signed out.', unaffected: 'Your printers keep working. Sign in to see your account.', action: 'Sign in' } : {}"
              @retry="signedOut ? signIn() : state.retry()"
            />
            <router-view v-else />
          </div>
        </main>
      </div>
    </div>

    <ProfileImages
      :kind="imageKind"
      @close="imageKind = null"
    />
    <AccountReauthDialog
      :open="state.reauth.value.open"
      :account-id="state.reauth.value.accountId"
      :staff="state.reauth.value.staff"
      :listed="state.reauth.value.listed"
      :later="state.reauth.value.later"
      :allow-recovery="state.reauth.value.allowRecovery"
      :code-only="state.reauth.value.codeOnly"
      :recent-only="state.reauth.value.recentOnly"
      :needs-code="state.reauth.value.needsCode"
      :has-password="state.reauth.value.hasPassword"
      :has-passkey="state.reauth.value.hasPasskey"
      :reason="state.reauth.value.reason"
      @submit="state.submitReauth($event)"
      @cancel="state.cancelReauth()"
    />
    <AToast />
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router/composables'
import { staffProducts, type HeaderOptions } from '@/services/suite/header'
import { HELP_URL } from '../../services/links'
import { signOut } from '../../services/session'
import { accountsApi, ApiProblem, changeMessage, isUnauthorized } from '../../services/account-api'
import { fullDateText } from '../../services/account-models'
import AButton from '../../ui/AButton.vue'
import AErrorCard from '../../ui/AErrorCard.vue'
import AIcon from '../../ui/AIcon.vue'
import AToast from '../../ui/AToast.vue'
import { showToast } from '../../ui/toast'
import ProfileImages from './ProfileImages.vue'
import SiteHeader from '@/components/layout/SiteHeader.vue'
import AccountBand from './AccountBand.vue'
import AccountReauthDialog from './AccountReauthDialog.vue'
import { ACCOUNT_NAV_ITEMS } from './nav'
import { provideAccountPage } from './page-state'

export default defineComponent({
  name: 'AccountShell',
  components: { AButton, AErrorCard, AIcon, AToast, SiteHeader, ProfileImages, AccountBand, AccountReauthDialog },
  setup () {
    const state = provideAccountPage()
    const imageKind = ref<'picture' | 'banner' | null>(null)
    const route = useRoute()
    const phoneNav = ref<HTMLElement>()
    const cancellingDeletion = ref(false)

    const accountName = computed(() => state.me.value?.account.name || '')
    const accountEmail = computed(() => state.me.value?.account.email || '')
    const avatarUrl = computed(() => state.me.value?.account.images?.picture || state.me.value?.account.avatar_url || '')
    const createdAt = computed(() => state.me.value?.account.created_at || 0)
    const printerCount = computed(() => (state.printersLoaded.value ? state.printers.value.length : undefined))

    const deletionDate = computed(() => {
      const del = state.me.value?.account.deletion
      return del?.delete_after ? fullDateText(del.delete_after) : ''
    })

    const errorCode = computed(() => {
      const err = state.firstLoadError.value
      return err instanceof ApiProblem ? err.code : ''
    })

    const signedOut = computed(() => isUnauthorized(state.firstLoadError.value))

    function signIn () {
      window.location.assign(`/signin?return=${encodeURIComponent(window.location.pathname)}`)
    }

    const errorRequestId = computed(() => {
      const err = state.firstLoadError.value
      return err instanceof ApiProblem ? (err.request_id || '') : ''
    })

    function isCurrent (to: string): boolean {
      const p = route.path.replace(/\/+$/, '') || '/'
      if (to === '/account') return p === '/account'
      return p === to || p.startsWith(`${to}/`)
    }

    function updateTitle () {
      const match = ACCOUNT_NAV_ITEMS.find(i => isCurrent(i.to))
      const label = match?.label || 'Overview'
      document.title = `${label} · Muon3D account`
    }

    const options = computed<HeaderOptions>(() => {
      const me = signedOut.value ? null : state.me.value
      return {
        product: 'account',
        links: { account: '/account' },
        person: me
          ? { name: accountName.value, email: accountEmail.value, picture: avatarUrl.value }
          : signedOut.value ? null : undefined,
        staff: !me || me.account.staff_suspended || me.account.deletion
          ? []
          : staffProducts(me.staff_roles, me.staff_role === undefined ? me.account.staff_role : me.staff_role),
        settings: '/account/profile',
        signIn,
        signOut: () => signOut()
      }
    })

    async function keepAccount () {
      cancellingDeletion.value = true
      try {
        await accountsApi.cancelDeletion()
        showToast({ kind: 'success', text: 'Your account is kept.' })
        // Everything on the page was refused while the account waited to be deleted: load it all again.
        state.retry()
      } catch (err) {
        showToast({ kind: 'error', text: changeMessage(err) })
        if (err instanceof ApiProblem && err.status === 409) state.retry()
      } finally {
        cancellingDeletion.value = false
      }
    }

    const onOnline = () => { state.online.value = true }
    const onOffline = () => { state.online.value = false }

    onMounted(() => {
      window.addEventListener('online', onOnline)
      window.addEventListener('offline', onOffline)
      updateTitle()
      state.refreshMe()
      state.refreshPrinters()
      // Reads the reports switch, so that a choice made on another device counts in this browser too.
      accountsApi.preferences().catch(() => { /* The page works without it. */ })
    })

    onBeforeUnmount(() => {
      state.cancelReauth()
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    })

    watch(() => route.path, async () => {
      state.cancelReauth()
      updateTitle()
      await nextTick()
      const activeTab = phoneNav.value?.querySelector<HTMLElement>('[aria-current="page"]')
      activeTab?.scrollIntoView?.({ inline: 'center', block: 'nearest' })
      window.scrollTo(0, 0)
    })

    return {
      state,
      imageKind,
      phoneNav,
      navItems: ACCOUNT_NAV_ITEMS,
      helpUrl: HELP_URL,
      options,
      accountName,
      accountEmail,
      avatarUrl,
      createdAt,
      printerCount,
      deletionDate,
      cancellingDeletion,
      errorCode,
      errorRequestId,
      signedOut,
      signIn,
      isCurrent,
      keepAccount
    }
  }
})
</script>

<style scoped>
.acct-shell {
  min-height: 100vh;
  background: var(--m3d-bg);
  color: var(--m3d-text);
  font-family: var(--m3d-font-sans);
}

.acct-skip {
  position: fixed;
  top: -100px;
  left: 8px;
  z-index: 80;
  padding: 8px 14px;
  border-radius: var(--m3d-radius-pill);
  background: var(--m3d-accent);
  color: var(--m3d-on-accent);
  font: 600 13px / 1 var(--m3d-font-sans);
  text-decoration: none;
}

.acct-skip:focus {
  top: 8px;
}

.acct-topbar {
  position: sticky;
  top: 0;
  z-index: 20;
}

.acct-body {
  display: grid;
  grid-template-columns: 248px minmax(0, 1fr);
  min-height: calc(100vh - var(--mh-height));
}

.acct-rail {
  position: sticky;
  top: var(--mh-height);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 248px;
  height: calc(100vh - var(--mh-height));
  overflow-y: auto;
  padding: 24px 12px 16px;
  background: var(--m3d-bg);
  border-right: 1px solid var(--m3d-border);
}

.acct-rail__item {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 42px;
  padding: 0 12px;
  border-radius: 12px;
  color: var(--m3d-text-muted);
  font: 500 15px / 1 var(--m3d-font-sans);
  text-decoration: none;
}

.acct-rail__item:hover {
  background: var(--m3d-hover);
  color: var(--m3d-text);
}

.acct-rail__item--on {
  background: var(--m3d-surface);
  color: var(--m3d-text);
  font-weight: 600;
}

.acct-rail__item--on .acct-rail__icon {
  color: var(--m3d-accent);
}

.acct-rail__item--bottom {
  margin-top: auto;
}

.acct-rail__ext {
  margin-left: auto;
  opacity: 0.7;
}

.acct-col {
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.acct-phone-nav {
  display: none;
}

.acct-main {
  flex: 1 1 auto;
  outline: none;
}

.acct-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 16px 32px 0;
  padding: 10px 16px;
  border-radius: var(--m3d-radius-float);
  font-size: 13px;
}

.acct-banner--warn {
  background: color-mix(in srgb, var(--m3d-warning) 14%, transparent);
  color: var(--m3d-text);
}

.acct-banner--danger {
  background: color-mix(in srgb, var(--m3d-danger) 14%, transparent);
  color: var(--m3d-text);
}

.acct-grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 24px;
  padding: 24px 32px 48px;
  max-width: 1600px;
  align-content: start;
}

.acct-span-12 {
  grid-column: span 12;
}

@media (max-width: 1099px) {
  .acct-grid {
    grid-template-columns: minmax(0, 1fr);
    padding: 24px;
  }

  .acct-span-12 {
    grid-column: 1 / -1;
  }
}

@media (max-width: 899px) {
  .acct-body {
    grid-template-columns: minmax(0, 1fr);
    min-height: calc(100vh - var(--mh-height));
  }

  .acct-rail {
    display: none;
  }

  .acct-phone-nav {
    position: sticky;
    top: var(--mh-height);
    z-index: 10;
    display: flex;
    gap: 8px;
    overflow-x: auto;
    padding: 10px 16px;
    background: var(--m3d-bg);
    border-bottom: 1px solid var(--m3d-border);
    scrollbar-width: none;
  }

  .acct-phone-nav::-webkit-scrollbar {
    display: none;
  }

  .acct-phone-nav__tab {
    display: inline-flex;
    flex: none;
    align-items: center;
    height: 36px;
    padding: 0 14px;
    border-radius: var(--m3d-radius-pill);
    color: var(--m3d-text-muted);
    font: 500 14px / 1 var(--m3d-font-sans);
    text-decoration: none;
    white-space: nowrap;
  }

  .acct-phone-nav__tab--on {
    background: var(--m3d-fill);
    color: var(--m3d-text);
    font-weight: 600;
  }

  .acct-banner {
    margin: 12px 16px 0;
  }

  .acct-grid {
    gap: 12px;
    padding: 16px;
  }
}
</style>
