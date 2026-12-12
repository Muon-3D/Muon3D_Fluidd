<template>
  <component
    :is="to ? 'router-link' : 'span'"
    v-if="access"
    :to="to || undefined"
    class="acct-menu__item ams__remote"
    :class="{ ams__off: !to }"
    role="menuitem"
    :aria-disabled="to ? undefined : 'true'"
    data-tid="menu-remote"
    @click.native="to && $emit('close')"
  >
    <frame-icon
      name="cloud"
      small
    />
    <span class="ams__remote-copy">
      <span>{{ $t('app.remote_access.label') }}</span>
      <span class="ams__remote-caption">{{ $t(`app.remote_access.${access.status}`) }}<template v-if="access.status === 'not_available'"> · {{ $t('app.remote_access.owner_share') }}</template></span>
    </span>
    <frame-icon
      v-if="to"
      name="chevronRight"
      small
      class="acct-menu__out"
    />
  </component>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { Location } from 'vue-router'

export interface RemoteAccess {
  owner: boolean;
  status: 'not_available' | 'reachable' | 'unreachable';
}

@Component
export default class AccountMenuRemoteAccess extends Vue {
  @Prop({ type: Object, default: null }) readonly access!: RemoteAccess | null
  @Prop({ type: Object, default: null }) readonly to!: Location | null
}
</script>

<style lang="scss">
  .acct-menu__item.ams__remote {
    font-size: 13px;
  }

  .ams__remote-copy {
    display: flex;
    flex-direction: column;
    min-width: 0;
    line-height: 15px;
  }

  .ams__remote-caption {
    color: var(--m3d-text-muted);
    font-size: 11px;
    line-height: 13px;
  }
</style>
