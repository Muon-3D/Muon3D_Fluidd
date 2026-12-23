<template>
  <div>
    <account-menu-theme />
    <a
      :href="helpUrl"
      target="_blank"
      rel="noopener"
      class="acct-menu__item"
      role="menuitem"
      data-tid="menu-help"
      @click="$emit('close')"
    >
      <frame-icon
        name="help"
        small
      />Help centre<frame-icon
        name="external"
        small
        class="acct-menu__out"
      />
    </a>
    <button
      type="button"
      class="acct-menu__item"
      role="menuitem"
      data-tid="account-keys"
      @click="$emit('keys')"
    >
      <frame-icon
        name="keyboard"
        small
      />Keyboard shortcuts<span class="acct-menu__key">?</span>
    </button>
    <button
      v-if="signedIn"
      type="button"
      class="acct-menu__item"
      role="menuitem"
      data-tid="account-forget-device"
      @click="$emit('forget')"
    >
      <frame-icon
        name="logout"
        small
      />Sign out and forget this device
    </button>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { Globals } from '@/globals'
import AccountMenuTheme from './AccountMenuTheme.vue'

/** What Settings unfolds in the account menu, signed in or not. */
@Component({ components: { AccountMenuTheme } })
export default class AccountMenuSettings extends Vue {
  @Prop({ type: Boolean }) readonly signedIn!: boolean

  readonly helpUrl = Globals.DOCS_ROOT
}
</script>
