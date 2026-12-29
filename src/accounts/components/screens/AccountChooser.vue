<template>
  <div class="chooser">
    <h1
      tabindex="-1"
      class="auth-h1"
    >
      Welcome back
    </h1>
    <p class="auth-sub">
      Choose an account to continue to <b>{{ client }}</b>
    </p>
    <div
      v-for="{ account, provider, method } in rows"
      :key="account.handle"
      class="known-row"
      :class="{ 'known-row--last': account.last_used }"
    >
      <LastUsedBadge v-if="account.last_used" />
      <button
        type="button"
        class="known-choice"
        :disabled="disabled"
        @click="$emit('select', account)"
      >
        <span
          aria-hidden="true"
          class="known-avatar"
        >{{ account.initial }}</span>
        <span class="known-label">
          <b>{{ account.name }}</b>
          <span>{{ account.email }}</span>
          <span
            v-if="account.last_used"
            class="auth-visually-hidden"
          >Last used</span>
        </span>
        <span class="known-method">
          <ProviderMark
            v-if="provider"
            :provider="provider"
          />
          {{ method }}
        </span>
      </button>
      <AMenu
        :label="'Options for ' + account.email"
        :width="190"
      >
        <template #trigger="{ open }">
          <button
            type="button"
            class="known-more"
            :aria-label="'Options for ' + account.email"
            aria-haspopup="menu"
            :aria-expanded="open ? 'true' : 'false'"
            :disabled="disabled"
          >
            <AIcon name="more-horizontal" />
          </button>
        </template>
        <template #default="{ close }">
          <button
            type="button"
            role="menuitem"
            :disabled="disabled"
            class="known-remove"
            @click="close(); $emit('remove', account)"
          >
            Remove from this device
          </button>
        </template>
      </AMenu>
    </div>
    <button
      type="button"
      class="known-other"
      :disabled="disabled"
      @click="$emit('another')"
    >
      <span class="known-avatar"><AIcon name="plus" /></span>
      <b>Use another account</b>
    </button>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue'
import { providerIds, providerNames } from '../../services/providers'
import type { KnownAccount } from '../../views/SignIn.vue'
import AIcon from '../../ui/AIcon.vue'
import AMenu from '../../ui/AMenu.vue'
import LastUsedBadge from '../LastUsedBadge.vue'
import ProviderMark from '../ProviderMark.vue'

export default defineComponent({
  name: 'AccountChooser',
  components: { AIcon, AMenu, LastUsedBadge, ProviderMark },
  props: {
    accounts: { type: Array as PropType<KnownAccount[]>, required: true },
    client: { type: String, required: true },
    disabled: Boolean
  },
  emits: ['select', 'remove', 'another'],
  setup (props) {
    const rows = computed(() => props.accounts.map(account => {
      const provider = providerIds.find(id => id === account.last_method)
      const method = provider ? providerNames[provider] : account.has_passkey ? 'Passkey' : account.has_password ? 'Password' : 'Email link'
      return { account, provider, method }
    }))
    return { rows }
  }
})
</script>

<style lang="scss" scoped>
.chooser {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.known-row,
.known-other,
.known-choice {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 72px;
  border-radius: 22px;
  background: var(--m3d-surface);
}

.known-row {
  padding-right: 8px;
}

.known-row--last {
  box-shadow: 0 0 0 2px var(--m3d-accent);
}

.last-used-badge {
  font-size: 10px;
  letter-spacing: 0;
  text-transform: none;
}

button {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--m3d-text);
  font: 400 14px / 20px var(--m3d-font-sans);
  text-align: left;
  cursor: pointer;

  &:hover,
  &[aria-expanded=true] {
    background: var(--m3d-fill);
  }

  &:focus-visible {
    outline: 3px solid var(--m3d-focus-ring);
    outline-offset: 2px;
  }
}

.known-other,
.known-choice {
  flex: 1;
  min-width: 0;
  padding: 10px 8px 10px 16px;
  gap: 16px;

  b {
    font-weight: 600;
  }
}

.known-avatar {
  flex: 0 0 44px;
  display: grid;
  place-items: center;
  height: 44px;
  border-radius: 50%;
  color: var(--m3d-accent-text);
  background: var(--m3d-accent-soft);
  font: 600 17px / 1 var(--m3d-font-sans);
}

.known-other .known-avatar {
  background: transparent;
  outline: 1px dashed var(--m3d-border-strong);
}

.known-label {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;

  span {
    color: var(--m3d-text-muted);
    font-size: 13px;
  }
}

.known-method {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  color: var(--m3d-text-muted);
  font: 500 11px / 16px var(--m3d-font-mono);

  .provider-mark {
    width: 14px;
    height: 14px;
  }
}

.known-more {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
}

.known-remove {
  min-height: 40px;
  padding: 0 12px;
  border-radius: 14px;
}

@media (width < 480px) {
  .known-other,
  .known-choice {
    gap: 10px;
    padding-inline: 10px 4px;
  }

  .known-choice {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr);
    row-gap: 2px;
  }

  .known-avatar {
    grid-row: span 2;
  }
}
</style>
