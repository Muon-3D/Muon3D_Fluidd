<template>
  <div
    class="ams"
    data-tid="account-menu-sections"
  >
    <button
      v-if="canShare"
      type="button"
      class="acct-menu__item"
      role="menuitem"
      data-tid="menu-share"
      @click="$emit('share')"
    >
      <frame-icon
        name="userPlus"
        small
      />Share printers<span
        v-if="waiting"
        class="acct-menu__badge"
        :aria-label="`${waiting} waiting`"
        data-tid="menu-share-waiting"
      >{{ waiting }}</span>
    </button>
    <button
      type="button"
      class="acct-menu__item"
      role="menuitem"
      data-tid="account-settings"
      :aria-expanded="expanded ? 'true' : 'false'"
      @click="expanded = !expanded"
    >
      <frame-icon
        name="settings"
        small
      />Settings<frame-icon
        :name="expanded ? 'chevronDown' : 'chevronRight'"
        small
        class="acct-menu__out"
      />
    </button>
    <div
      v-if="expanded"
      role="group"
      aria-label="Settings"
    >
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
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { Globals } from '@/globals'
import AccountMenuTheme from './AccountMenuTheme.vue'

@Component({ components: { AccountMenuTheme } })
export default class AccountMenuSections extends Vue {
  @Prop({ type: Boolean }) readonly open!: boolean
  @Prop({ type: Boolean }) readonly signedIn!: boolean
  @Prop({ type: Boolean }) readonly canShare!: boolean
  /** People waiting to be let in to one of your printers. */
  @Prop({ type: Number, default: 0 }) readonly waiting!: number

  expanded = false
  readonly helpUrl = Globals.DOCS_ROOT

  @Watch('open')
  onOpen (open: boolean) {
    if (!open) this.expanded = false
  }
}
</script>

<style lang="scss">
  // The first group sits under the header card with its own hairline and 3 px (frame 2.8).
  .ams {
    display: flex;
    flex-direction: column;
    padding-top: 3px;
    border-top: 1px solid var(--m3d-border);
  }

  .acct-menu__badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 22px;
    height: 22px;
    margin-left: auto;
    padding: 0 7px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--m3d-warning) 14%, transparent);
    color: var(--m3d-warning);
    font-size: 11.5px;
    font-weight: 600;
  }

  .ams__row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 32px;
    padding: 0 10px;
    font-size: 14px;
    font-weight: 400;

    .frame-icon {
      color: var(--m3d-text-muted);
    }
  }

  .ams__label {
    flex: none;
  }

  // Theme (frame 2.8): a 46 px row, the label and a 144 x 30 pill at its top, 4 px in from the edge.
  .ams__row--theme {
    align-items: flex-start;
    height: 46px;
    padding: 5px 4px 0 10px;
    font-size: 13px;
    line-height: 30px;
  }

  .ams__pill {
    display: inline-flex;
    margin-left: auto;
    border-radius: 999px;
    background: var(--m3d-surface-2);
  }

  .ams__pill-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 48px;
    height: 30px;
    border: 2px solid transparent;
    border-width: 2px 1px;
    background-clip: padding-box;
    border-radius: 999px;
    color: var(--m3d-text-muted);
    font-size: 12px;

    &:focus-visible {
      outline: 2px solid var(--m3d-accent);
    }
  }

  .ams__pill-btn--on {
    background: var(--m3d-text);
    color: var(--m3d-surface);
  }
</style>
