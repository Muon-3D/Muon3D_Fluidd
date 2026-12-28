<template>
  <div
    class="mh-rows"
    data-tid="account-menu-sections"
    :data-signed="signedIn ? '' : null"
  />
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { accountsHostAccountUrl } from '@/services/account/links'
import { leavingLoses } from '@/services/control/leaving-loses'
import { themeModeOf } from '@/services/settings/general'
import { accountRows } from '@/services/suite/header'
import type { Mode } from '@/services/suite/theme'

// The parent already owns the portrait, the signed-out card and both sign-out flows.
@Component
export default class AccountMenuSections extends Vue {
  @Prop({ type: Boolean }) readonly open!: boolean
  @Prop({ type: Boolean }) readonly signedIn!: boolean
  @Prop({ type: Boolean }) readonly canShare!: boolean
  @Prop({ type: Number, default: 0 }) readonly waiting!: number

  private rows?: ReturnType<typeof accountRows>

  get mode () {
    return themeModeOf(this.$store.state.config.uiSettings.theme)
  }

  @Watch('mode')
  onMode (mode: Mode) {
    this.rows?.update(mode)
  }

  @Watch('open')
  onOpen (open: boolean) {
    if (!open) this.draw()
  }

  mounted () {
    this.draw()
  }

  @Watch('waiting')
  @Watch('canShare')
  @Watch('signedIn')
  draw () {
    const host = this.$el as HTMLElement
    const previous = host.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.tid : null
    this.rows?.destroy()
    host.replaceChildren()
    const settings = [{
      id: 'menu-look',
      label: 'Appearance',
      action: () => {
        if (this.$route.path !== '/settings/appearance') this.$router.push('/settings/appearance')
      }
    }]
    if (this.signedIn) {
      settings.push({
        id: 'account-forget-device',
        label: 'Sign out and forget this device',
        action: () => this.$emit('forget')
      })
    }
    this.rows = accountRows(host, {
      product: 'control',
      keep: () => leavingLoses(this.$store),
      person: this.signedIn ? {} : null,
      links: { account: accountsHostAccountUrl() },
      theme: this.mode,
      choose: mode => this.$store.dispatch('config/setAppearance', { mode }),
      shortcuts: () => this.$emit('keys'),
      shortcutKey: '?',
      settings,
      share: this.canShare ? { action: () => this.$emit('share'), waiting: this.waiting } : undefined
    }, () => this.$emit('close'))
    if (previous) Array.from(host.querySelectorAll<HTMLElement>('[data-tid]')).find(el => el.dataset.tid === previous)?.focus()
  }

  beforeDestroy () {
    this.rows?.destroy()
  }
}
</script>

<style>
.acct-menu:has(> .mh-rows[data-signed]) .acct-card__manage { display: none; }
.acct-menu:has(> .mh-rows[data-signed]) .acct-card__who { padding-bottom: 10px; }
.acct-menu .mh-rows { padding-top: 3px; border-top: 1px solid var(--m3d-border); }
.acct-menu .mh-rows [data-tid=menu-share-waiting] { margin-left: auto; }
.acct-menu .mh-rows:not([data-signed]) > .mh-details { padding: 0; }
.acct-menu .mh-rows .mh-row { padding-inline: 12px; min-height: 32px; }
.acct-menu .mh-rows .mh-theme { padding: 5px 4px 0 10px; }
</style>
