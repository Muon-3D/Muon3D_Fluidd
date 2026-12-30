<template>
  <site-header :options="options" />
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { isNavigationFailure } from 'vue-router'
import { cloudState } from '@/services/muon-cloud/state'
import { ownAvatar } from '@/services/account/avatar-state'
import { accountsHostAccountUrl } from '@/services/account/links'
import { accountProducts } from '@/services/admin/membership'
import { controlHomeV3 } from '@/services/flags'
import { leavingLoses } from '@/services/control/leaving-loses'
import { CONTROL_ROUTES } from '@/services/suite/products'
import type { HeaderOptions } from '@/services/suite/header'
import SiteHeader from './SiteHeader.vue'
import { productNote } from './product-note'

// Standalone Control routes have no printer toolbar. Use their existing session
// and confirmation flow without another request or a new way to end a session.
@Component({ components: { SiteHeader } })
export default class ControlPageHeader extends Vue {
  @Prop(Function) readonly signIn?: () => void
  @Prop(Function) readonly reviewSignOut?: () => void

  go (path: string) {
    return async () => {
      try { await this.$router.push(path) } catch (error) {
        if (!isNavigationFailure(error)) throw error
      }
    }
  }

  get options (): HeaderOptions {
    const account = this.signIn ? null : cloudState.account
    return {
      product: 'control',
      person: account
        ? { name: account.name, email: account.email, picture: ownAvatar.url }
        : this.signIn || cloudState.ready ? null : undefined,
      staff: accountProducts(account),
      links: { account: accountsHostAccountUrl() },
      routes: { control: this.go(CONTROL_ROUTES.control) },
      keep: () => leavingLoses(this.$store),
      newTab: true,
      productNote: productNote(!controlHomeV3(this.$store?.getters?.['config/getHostConfig'])),
      settings: this.go('/settings/appearance'),
      signIn: this.signIn || this.go('/sign-in'),
      signOut: this.reviewSignOut || this.go('/sign-out')
    }
  }
}
</script>
