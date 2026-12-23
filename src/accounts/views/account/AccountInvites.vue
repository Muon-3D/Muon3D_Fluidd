<template>
  <ACard
    v-if="invites.length || notHere"
    class="inv"
    data-tid="invites"
  >
    <template #header>
      <h2 class="inv-h2">
        {{ invites.length > 1 ? 'Printers shared with you' : 'A printer shared with you' }}
      </h2>
    </template>

    <p
      v-if="notHere"
      class="inv-text"
      role="status"
      data-tid="invite-not-here"
    >
      <template v-if="unverified">
        Confirm your email address first. Then this invite shows here.
      </template>
      <template v-else>
        This invite was sent to another address, or it has ended. You are signed in as {{ address }}.
      </template>
    </p>

    <ul
      v-if="invites.length"
      class="inv-list"
    >
      <li
        v-for="invite in invites"
        :key="invite.id"
        class="inv-row"
        data-tid="invite-row"
      >
        <div class="inv-what">
          <strong>{{ invite.printer_name }}</strong>
          <span class="inv-text">{{ line(invite) }}</span>
        </div>
        <div class="inv-acts">
          <AButton
            size="sm"
            write
            :loading="busy === `no:${invite.id}`"
            :disabled="Boolean(busy)"
            :aria-label="`Decline ${invite.printer_name}`"
            @click="decline(invite)"
          >
            Decline
          </AButton>
          <AButton
            variant="primary"
            size="sm"
            write
            :loading="busy === `yes:${invite.id}`"
            :disabled="Boolean(busy)"
            :aria-label="`Accept ${invite.printer_name}`"
            @click="accept(invite)"
          >
            Accept
          </AButton>
        </div>
      </li>
    </ul>

    <p
      v-if="error"
      class="inv-error"
      role="alert"
    >
      {{ error }}
    </p>
  </ACard>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router/composables'
import { accountsApi, ApiProblem, type AccountMyInvite } from '../../services/account-api'
import AButton from '../../ui/AButton.vue'
import ACard from '../../ui/ACard.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from './page-state'

/** Printers other people offer to this account by email (KAN-12614). The mail opens the page with `?invite=<id>`. */
export default defineComponent({
  name: 'AccountInvites',
  components: { AButton, ACard },
  setup () {
    const page = useAccountPage()
    const route = useRoute()
    const invites = ref<AccountMyInvite[]>([])
    const loaded = ref(false)
    const answered = ref(false)
    const busy = ref('')
    const error = ref('')

    const asked = typeof route.query.invite === 'string' ? route.query.invite : ''
    const address = computed(() => page.me.value?.account.email ?? '')
    const unverified = computed(() => page.me.value?.email_verified === false)
    const notHere = computed(() => Boolean(asked && loaded.value && !answered.value && page.me.value && !invites.value.some(i => i.id === asked)))

    async function load () {
      try {
        const list = await accountsApi.myInvites()
        // The one from the mail comes first.
        invites.value = [...list].sort((a, b) => Number(b.id === asked) - Number(a.id === asked))
        loaded.value = true
        error.value = ''
      } catch (err) {
        // Somebody who came for an invite is told; on an ordinary visit the page works without this card.
        if (asked) page.reportFirstLoadError(err)
      }
    }

    function line (invite: AccountMyInvite) {
      const what = invite.role === 'viewer' ? 'you can watch' : 'you can print'
      const until = invite.ends_at ? ` until ${new Date(invite.ends_at * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''
      return `From ${invite.invited_by} · ${what}${until}`
    }

    async function answer (invite: AccountMyInvite, key: string, run: () => Promise<unknown>, done: string) {
      if (busy.value) return
      busy.value = key
      error.value = ''
      try {
        await run()
        answered.value = true
        invites.value = invites.value.filter(i => i.id !== invite.id)
        showToast({ kind: 'success', text: done })
        await page.refreshPrinters()
      } catch (err) {
        if (err instanceof ApiProblem && (err.status === 404 || err.status === 410)) {
          answered.value = true
          invites.value = invites.value.filter(i => i.id !== invite.id)
          showToast({ kind: 'error', text: 'This invite has ended. Ask for a new one.' })
        } else {
          error.value = "That didn't work. Try again in a moment."
        }
      } finally {
        busy.value = ''
      }
    }

    const accept = (invite: AccountMyInvite) => answer(invite, `yes:${invite.id}`,
      () => accountsApi.acceptInvite(invite.id), `${invite.printer_name} is on your account.`)
    const decline = (invite: AccountMyInvite) => answer(invite, `no:${invite.id}`,
      () => accountsApi.withdrawInvite(invite.printer_id, invite.id), 'Invite declined.')

    onMounted(load)
    watch(() => page.reloadKey.value, load)

    return { accept, address, busy, decline, error, invites, line, notHere, unverified }
  }
})
</script>

<style scoped>
.inv {
  grid-column: span 12;
}

@media (max-width: 1099px) {
  .inv {
    grid-column: 1 / -1;
  }
}

.inv-h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}

.inv-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.inv-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.inv-what {
  display: flex;
  flex: 1 1 200px;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.inv-text {
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
  overflow-wrap: anywhere;
}

.inv-acts {
  display: flex;
  gap: 8px;
}

.inv-error {
  margin: 0;
  color: color-mix(in srgb, var(--m3d-danger) 88%, var(--m3d-text));
  font-size: 13px;
}
</style>
