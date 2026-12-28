<template>
  <div class="phones">
    <div class="phones-list">
      <button
        type="button"
        class="phones-back"
        data-tid="approvers-back"
        @click="$emit('back')"
      >
        <AIcon
          name="arrow-right"
          :size="15"
        />
        Sign-in &amp; security
      </button>
      <h2
        ref="heading"
        tabindex="-1"
      >
        Phones that approve sign-ins
      </h2>
      <div
        v-for="device in devices"
        :key="device.id"
        class="phone"
        data-tid="approver-card"
      >
        <span class="phone-disc"><AIcon
          name="smartphone"
          :size="20"
        /></span>
        <div class="phone-name">
          <b>{{ device.name }} · {{ device.app || 'Muon app' }}</b>
          <span>
            <template v-if="device.created_at">Added {{ dayText(device.created_at) }} · </template>
            last used {{ device.last_used_at ? shortAgo(device.last_used_at).toLowerCase() : 'not yet' }}
          </span>
        </div>
        <AMenu
          :label="`More for ${device.name}`"
          :width="168"
        >
          <template #trigger="{ open }">
            <button
              type="button"
              class="phone-disc phone-menu"
              :aria-label="`More for ${device.name}`"
              :aria-expanded="open"
              aria-haspopup="menu"
              :disabled="locked"
              data-tid="approver-menu"
            >
              <AIcon
                name="more-horizontal"
                :size="18"
              />
            </button>
          </template>
          <template #default="{ close }">
            <button
              type="button"
              role="menuitem"
              class="phone-option"
              :disabled="locked"
              @click="edit('rename', device); close()"
            >
              Rename
            </button>
            <button
              type="button"
              role="menuitem"
              class="phone-option phone-option--danger"
              :disabled="locked || lastStep"
              @click="edit('remove', device); close()"
            >
              Remove
            </button>
          </template>
        </AMenu>
      </div>
      <button
        type="button"
        class="phone phone-add"
        @click="dialog = 'add'"
      >
        <span class="phone-disc"><AIcon
          name="plus"
          :size="18"
        /></span>
        Add a phone
      </button>
      <p>Add a phone by signing in to the MUON3D app on it. You approve the new phone from one you already have.</p>
    </div>

    <ACard class="phones-steps">
      <ARow title="Approve sign-ins in the app">
        <template #help>
          <span
            v-if="enabled"
            class="phones-first"
          >First choice</span>
          <span>{{ enabled ? 'On · you match a number' : 'Off' }} · {{ devices.length }} {{ devices.length === 1 ? 'phone' : 'phones' }}</span>
        </template>
        <ASwitch
          label="Approve sign-ins in the app"
          :value="enabled"
          :disabled="!devices.length || (enabled && !authenticator)"
          :pending="busy"
          write
          @input="toggle"
        />
      </ARow>
      <ARow
        title="Authenticator app"
        :help="authenticator ? enabled ? 'On · used if no phone can answer' : 'On' : 'Off'"
      >
        <AButton
          v-if="authenticator"
          size="sm"
          data-tid="approvers-authenticator"
          @click="$emit('view')"
        >
          View
        </AButton>
      </ARow>
      <ARow
        title="Recovery codes"
        :help="typeof recovery === 'number' ? recovery + ' left' : ''"
      >
        <AButton
          size="sm"
          data-tid="approvers-recovery"
          @click="dialog = 'codes'"
        >
          View
        </AButton>
      </ARow>
      <p>You can’t remove your last second step. Removing a phone signs it out of the app on that device.</p>
    </ACard>

    <ADialog
      :open="Boolean(dialog)"
      :title="title"
      :danger="dialog === 'remove'"
      :persistent="busy"
      @close="dialog = null"
    >
      <AuthField
        v-if="dialog === 'rename'"
        id="approver-name"
        v-model="draft"
        label="Phone name"
        :error="error"
        @keydown.enter="save"
      />
      <p v-else-if="dialog === 'remove' && target">
        Removing {{ target.name }} signs it out of the app. It can no longer approve sign-ins.
      </p>
      <p v-else-if="dialog === 'add'">
        Sign in to the MUON3D app on the new phone. Approve the sign-in on a phone you already use, then follow the instructions in the app.
      </p>
      <p v-else-if="dialog === 'codes'">
        <template v-if="typeof recovery === 'number'">
          {{ recovery }} left.
        </template>
        Use a saved recovery code if you can’t reach your phone. Each works once. You can get new codes under Two-step verification.
      </p>
      <template #actions>
        <AButton
          data-dialog-cancel
          :disabled="busy"
          @click="dialog = null"
        >
          {{ editing ? 'Cancel' : 'Done' }}
        </AButton>
        <AButton
          v-if="editing"
          :variant="dialog === 'remove' ? 'danger' : 'primary'"
          :loading="busy"
          write
          @click="save"
        >
          {{ dialog === 'remove' ? 'Remove phone' : 'Save' }}
        </AButton>
      </template>
    </ADialog>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, ref } from 'vue'
import AuthField from '../../components/AuthField.vue'
import { approverApi, type AccountApprover, type ReauthBody } from '../../services/account-api'
import { dayText, shortAgo } from '../../services/account-models'
import AButton from '../../ui/AButton.vue'
import ACard from '../../ui/ACard.vue'
import ADialog from '../../ui/ADialog.vue'
import AIcon from '../../ui/AIcon.vue'
import AMenu from '../../ui/AMenu.vue'
import ARow from '../../ui/ARow.vue'
import ASwitch from '../../ui/ASwitch.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from '../account/page-state'

const titles = { rename: 'Rename phone', remove: 'Remove phone?', add: 'Add a phone', codes: 'Recovery codes' }

export default defineComponent({
  name: 'PhoneApprovers',
  components: { AButton, ACard, ADialog, AIcon, AMenu, ARow, ASwitch, AuthField },
  emits: ['back', 'view'],
  setup () {
    const page = useAccountPage()
    const signIn = computed(() => page.me.value?.sign_in)
    const devices = computed(() => signIn.value?.approvers ?? [])
    const enabled = computed(() => Boolean(signIn.value?.app_approval))
    const authenticator = computed(() => Boolean(signIn.value?.authenticator))
    const recovery = computed(() => signIn.value?.recovery_left)
    const lastStep = computed(() => devices.value.length <= 1 && !authenticator.value)
    const dialog = ref<keyof typeof titles | null>(null)
    const editing = computed(() => dialog.value === 'rename' || dialog.value === 'remove')
    const title = computed(() => dialog.value ? titles[dialog.value] : '')
    const target = ref<AccountApprover>()
    const draft = ref('')
    const error = ref('')
    const busy = ref(false)
    const locked = computed(() => busy.value || page.writesDisabled.value)
    const heading = ref<HTMLElement>()
    onMounted(() => heading.value?.focus())

    function edit (action: 'rename' | 'remove', device: AccountApprover) {
      if (locked.value || (action === 'remove' && lastStep.value)) return
      error.value = ''
      target.value = device
      draft.value = device.name
      dialog.value = action
    }

    async function change (request: (reauth: ReauthBody) => Promise<{ ok: boolean }>) {
      if (locked.value) return
      busy.value = true
      try {
        const result = await page.withReauth(request, 'Confirm it’s you to change approval on your phone.')
        if (!result) return
        if (!result.ok) throw new Error()
        dialog.value = null
        await page.refreshMe()
      } catch {
        showToast({ kind: 'error', text: 'Couldn’t change phone approval. Try again.' })
      } finally {
        busy.value = false
      }
    }

    function save () {
      const api = approverApi
      if (!target.value || !api) return
      const id = target.value.id
      if (dialog.value === 'rename') {
        const name = draft.value.trim()
        if (!name) {
          error.value = 'Enter a name.'
          return
        }
        return change(body => api.rename(id, name, body))
      }
      if (dialog.value === 'remove' && !lastStep.value) return change(body => api.remove(id, body))
    }

    function toggle (next: boolean) {
      const api = approverApi
      if (!api || !devices.value.length || (!next && !authenticator.value)) return
      return change(body => api.setEnabled(next, body))
    }

    return {
      heading,
      devices,
      enabled,
      authenticator,
      recovery,
      lastStep,
      dialog,
      editing,
      title,
      target,
      draft,
      error,
      busy,
      locked,
      dayText,
      shortAgo,
      edit,
      save,
      toggle
    }
  }
})
</script>

<style scoped>
.phones { display: contents; }

.phones-list,
.phones-steps {
  grid-column: span 6;
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 12px;
}

.phones-steps { align-self: start; gap: 0; }

.phones h2 { margin: 0; font: 600 17px / 1.3 var(--m3d-font-title); }
.phones p, .phone-name span { color: var(--m3d-text-muted); font-size: 13px; line-height: 1.45; }
.phones p { margin: 0; }
.phones-steps p { border-top: 1px solid var(--m3d-border); padding-top: 14px; }

.phones-back svg { transform: rotate(180deg); }

.phones-back,
.phone-option {
  background: transparent;
  border: 0;
  padding: 0;
  color: var(--m3d-accent-text);
  font: 500 13px var(--m3d-font-sans);
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
}

.phone {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 64px;
  padding: 10px 12px 10px 14px;
  border-radius: var(--m3d-radius-md);
  background: var(--m3d-surface);
  font: 400 14px var(--m3d-font-sans);
}

.phone-disc {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 50%;
  background: var(--m3d-surface-2);
  color: var(--m3d-text-muted);
}

.phone-name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.phone-name b { display: block; font-weight: 600; }

.phone-add {
  cursor: pointer;
  background: transparent;
  border: 1px dashed var(--m3d-border);
  color: var(--m3d-accent-text);
  font-weight: 600;
}

.phone-menu { cursor: pointer; width: 32px; height: 32px; }
.phone-option { padding: 10px; border-radius: 8px; color: var(--m3d-text); }
.phone-option--danger { color: var(--m3d-danger); }
.phone-option:hover, .phone-add:hover { background: var(--m3d-hover); }
.phones button:disabled { opacity: 0.5; cursor: default; }

.phones-first {
  display: block;
  text-transform: uppercase;
  color: var(--m3d-accent-text);
  font: 600 11px / 1.6 var(--m3d-font-sans);
}

@media (max-width: 1099px) {
  .phones-list, .phones-steps { grid-column: 1 / -1; }
}
</style>
