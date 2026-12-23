<template>
  <div
    class="ams"
    data-tid="account-menu-sections"
  >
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
      <account-menu-settings
        @keys="$emit('keys')"
        @close="$emit('close')"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import AccountMenuSettings from './AccountMenuSettings.vue'

/** Settings in the signed-out menu ("More"); signed in, the shared account menu has its own row for it. */
@Component({ components: { AccountMenuSettings } })
export default class AccountMenuSections extends Vue {
  @Prop({ type: Boolean }) readonly open!: boolean

  expanded = false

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
