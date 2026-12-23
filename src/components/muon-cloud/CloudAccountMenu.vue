<template>
  <div class="muon-account">
    <!-- No Muon3D service reachable (a printer's hotspot has no internet): its sign-in could only fail. -->
    <app-btn
      v-if="!account && !printerUser && cloudReachable"
      small
      outlined
      class="muon-account__sign-in"
      data-tid="topbar-sign-in"
      @click="dialog = true"
    >
      Sign in
    </app-btn>

    <!-- Signed in: the button and menu every Muon3D site shares. -->
    <account-menu-host
      v-else-if="account && !printerPage"
      ref="shared"
      :person="person"
      :items="items"
      :manage="{ href: accountsAccountUrl, newTab: true }"
      :sign-out="doSignOut"
      :opened="onOpened"
      banner
      panel-of="settings"
    >
      <template #banner>
        <!-- From the first time the menu opens: the page does not load the picture before. -->
        <account-banner v-if="seen" />
      </template>
      <account-menu-settings
        signed-in
        @keys="openKeys"
        @forget="doForgetDevice"
        @close="closeMenu"
      />
      <app-user-menu @click="closeMenu" />
    </account-menu-host>

    <v-menu
      v-else-if="account || printerUser"
      v-model="menu"
      bottom
      left
      offset-y
      :close-on-content-click="false"
      nudge-bottom="8"
      min-width="320"
      max-width="320"
      content-class="muon-account__menu"
    >
      <template #activator="{ on, attrs }">
        <button
          type="button"
          class="muon-account__avatar"
          :class="{ 'muon-account__avatar--open': menu }"
          aria-label="Account"
          data-tid="account"
          v-bind="attrs"
          v-on="on"
        >
          <span
            class="muon-account__initials"
            data-tid="account-face"
          ><photo-face
            :photo="photo"
            :letter="initials"
          /></span>
        </button>
      </template>
      <div
        class="acct-menu"
        role="menu"
        aria-label="Account"
      >
        <!-- A printer's own page (KAN-532 §2.1): the account's settings open on the console. -->
        <template v-if="printerPage">
          <span class="acct-menu__caps">Muon3D account</span>
          <template v-if="account">
            <div class="acct-menu__who">
              <span class="acct-menu__avatar"><photo-face
                :photo="photo"
                :letter="initials"
              /></span>
              <span class="acct-menu__names">
                <b>{{ account.name }}</b>
                <span>{{ account.email }}</span>
              </span>
            </div>
            <p class="acct-menu__note">
              <frame-icon
                name="info"
                small
              />You're on {{ printerName }}'s own page. Manage your account on accounts.muon3d.com.
            </p>
            <a
              :href="accountsAccountUrl"
              target="_blank"
              rel="noopener"
              class="acct-menu__item"
              role="menuitem"
              data-tid="account-manage"
              @click="menu = false"
            >
              <frame-icon
                name="user"
                small
              />Manage your account<frame-icon
                name="external"
                small
                class="acct-menu__out"
              />
            </a>
            <button
              type="button"
              class="acct-menu__item"
              role="menuitem"
              data-tid="account-sign-out"
              @click="doSignOut"
            >
              <frame-icon
                name="logout"
                small
              />Sign out of Muon3D on this page
            </button>
          </template>
          <button
            v-else
            type="button"
            class="acct-menu__item"
            role="menuitem"
            data-tid="account-sign-in"
            @click="menu = false; dialog = true"
          >
            <frame-icon
              name="signIn"
              small
            />Sign in to Muon3D
          </button>
          <div class="acct-menu__rule" />
          <account-menu-theme />
          <button
            type="button"
            class="acct-menu__item"
            role="menuitem"
            data-tid="account-keys"
            @click="openKeys"
          >
            <frame-icon
              name="keyboard"
              small
            />Keyboard shortcuts<span class="acct-menu__key">?</span>
          </button>
          <template v-if="printerConnected">
            <div class="acct-menu__rule" />
            <span class="acct-menu__caps">This printer</span>
            <span
              v-if="ownsPrinter"
              class="acct-menu__note"
              data-tid="account-printer-owner"
            >You own it</span>
            <router-link
              :to="accessTo"
              class="acct-menu__item"
              role="menuitem"
              @click.native="menu = false"
            >
              <frame-icon
                name="shield"
                small
              />People and access
            </router-link>
            <button
              v-if="printerUser && printerPasswordHere"
              type="button"
              class="acct-menu__item"
              role="menuitem"
              @click="menu = false; passwordDialog = true"
            >
              <frame-icon
                name="lock"
                small
              />Change {{ printerName }}'s password
            </button>
            <button
              v-if="printerUser"
              type="button"
              class="acct-menu__item"
              role="menuitem"
              data-tid="account-lock-printer"
              @click="lockPrinter"
            >
              <frame-icon
                name="logout"
                small
              />Lock {{ printerName }} on this browser
            </button>
          </template>
        </template>

        <template v-else>
          <sign-in-card
            @sign-in="menu = false; openDialog('sign-in')"
            @sign-up="menu = false; openDialog('sign-up')"
          />
          <account-menu-sections
            :open="menu"
            @keys="openKeys"
            @close="menu = false"
          />
          <app-user-menu @click="menu = false" />
        </template>
      </div>
    </v-menu>

    <!-- Signed out (frame 2.8): the same menu without an account, behind the "more" button. -->
    <v-menu
      v-if="!account && !printerUser"
      v-model="menu"
      bottom
      left
      offset-y
      :close-on-content-click="false"
      nudge-bottom="8"
      min-width="320"
      max-width="320"
      content-class="muon-account__menu"
    >
      <template #activator="{ on, attrs }">
        <button
          type="button"
          class="muon-account__more"
          aria-label="More"
          data-tid="topbar-more"
          v-bind="attrs"
          v-on="on"
        >
          <frame-icon name="more" />
        </button>
      </template>
      <div
        class="acct-menu"
        role="menu"
        aria-label="More"
        data-tid="signed-out-menu"
      >
        <sign-in-card
          @sign-in="menu = false; openDialog('sign-in')"
          @sign-up="menu = false; openDialog('sign-up')"
        />
        <account-menu-sections
          :open="menu"
          @keys="openKeys"
          @close="menu = false"
        />
      </div>
    </v-menu>
    <user-password-dialog
      v-if="passwordDialog"
      v-model="passwordDialog"
    />

    <cloud-account-dialog
      v-if="dialog"
      v-model="dialog"
      :initial-mode="dialogMode"
    />
  </div>
</template>

<script lang="ts">
import { openSharingCentre } from '@/services/share/share-intent'
import { accountState, loadApprovals } from '@/services/account/state'
import { Component, Vue, Watch } from 'vue-property-decorator'
import { cloudState } from '@/services/muon-cloud/state'
import { accountsHostAccountUrl } from '@/services/account/links'
import { reachState, watchCloudReachable } from '@/services/muon-cloud/reachable'
import type { InstanceConfig } from '@/store/config/types'
import { entryAt } from '@/store/config/entry-at'
import { consoleServesPage } from '@/services/muon-cloud/centralLogin'
import { beginSignOut, forgetThisDevice } from '@/services/account/sign-out'
import { printerNameParts } from '@/util/printer-name'
import { activeSlug } from '@/services/printer-pages'
import { scopedPath } from '@/router/printerPagePaths'
import { initialsOf } from '@/services/account/model'
import type { AccountItem, AccountPerson } from '@/services/suite/account-menu'
import { EventBus } from '@/eventBus'
import CloudAccountDialog from './CloudAccountDialog.vue'
import AccountMenuHost from './AccountMenuHost.vue'
import AccountMenuSections from './AccountMenuSections.vue'
import AccountMenuSettings from './AccountMenuSettings.vue'
import AccountMenuTheme from './AccountMenuTheme.vue'
import SignInCard from './SignInCard.vue'
import AccountBanner from './AccountBanner.vue'
import PhotoFace from '@/components/account/profile/PhotoFace.vue'
import { forgetOwnAvatar, loadOwnAvatar, ownAvatar } from '@/services/account/avatar'
import AppUserMenu from '@/components/layout/AppUserMenu.vue'
import UserPasswordDialog from '@/components/settings/auth/UserPasswordDialog.vue'

const SHARE = 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6'
const SETTINGS = 'M4 6h10M18 6h2M4 12h2M10 12h10M4 18h8M16 18h4M16 4v4M8 10v4M14 16v4'

/** A trusted client or an API key has no name to show, password or log out. */
const NAMELESS_USERS = ['_TRUSTED_USER_', '_API__API_KEY_USER_USER_']

/** Cloud account actions and the separate Moonraker login on a printer's own page. */
@Component({ components: { CloudAccountDialog, AccountMenuHost, AccountMenuSections, AccountMenuSettings, AccountMenuTheme, SignInCard, AccountBanner, AppUserMenu, UserPasswordDialog, PhotoFace } })
export default class CloudAccountMenu extends Vue {
  dialog = false
  dialogMode: 'sign-in' | 'sign-up' = 'sign-in'
  menu = false
  seen = false
  passwordDialog = false

  /** Not the console's page: passkeys, its cookie and the Library's CORS don't reach here. */
  get printerPage (): boolean {
    return !consoleServesPage()
  }

  get accountsAccountUrl (): string {
    return accountsHostAccountUrl()
  }

  get canShare (): boolean {
    // Match ShareHost: older consoles omit the shared flag for owned printers.
    return !!this.account && cloudState.printers.some(p => !p.shared)
  }

  get person (): AccountPerson {
    return { name: this.account?.name, email: this.account?.email, picture: this.photo }
  }

  /** Control's own rows of the shared menu. */
  get items (): AccountItem[] {
    const settings = { id: 'settings', label: 'Settings', icon: SETTINGS }
    if (!this.canShare) return [settings]
    const badge = this.waiting ? { text: String(this.waiting), label: `${this.waiting} waiting` } : undefined
    return [{ id: 'share', label: 'Share printers', icon: SHARE, badge, select: openSharingCentre }, settings]
  }

  closeMenu () {
    this.menu = false
    ;(this.$refs.shared as { close?: () => void } | undefined)?.close?.()
  }

  /** Requests to use one of your printers, waiting for you. */
  get waiting (): number {
    return accountState.approvals?.length ?? 0
  }

  onOpened () {
    this.seen = true
    loadApprovals().catch(() => {})
  }

  get printerName (): string {
    return printerNameParts(this.$store.getters['config/getDisplayName'] as string).name || 'this printer'
  }

  /** A printer is open on this page: its own section has something to offer. */
  get printerConnected (): boolean {
    return !!this.$store.state.socket?.open
  }

  get ownsPrinter (): boolean {
    if (!this.account) return false
    const instances = (this.$store.getters['config/getInstances'] ?? []) as InstanceConfig[]
    const id = entryAt(instances, this.$store.state.config.apiUrl)?.endpointId
    return !!id && cloudState.printers.some(p => p.id === id && p.shared === false)
  }

  /** The printer keeps this login's password itself (not a system login). */
  get printerPasswordHere (): boolean {
    const user = this.$store.getters['auth/getCurrentUser'] as { source?: string } | null
    return user?.source === 'moonraker'
  }

  get accessTo () {
    return { path: scopedPath('/settings', activeSlug()), hash: '#access' }
  }

  /** Logs this browser out of the printer's own login, as AppUserMenu does. */
  async lockPrinter () {
    this.menu = false
    await this.$store.dispatch('auth/checkTrust')
  }

  /** Signed in to this printer by name (Moonraker's own login). */
  get printerUser (): string | null {
    const user = this.$store.getters['auth/getCurrentUser'] as { username: string } | null
    if (!user || NAMELESS_USERS.includes(user.username)) return null
    return user.username
  }

  get account () {
    return cloudState.account
  }

  get initials () {
    return initialsOf(cloudState.account?.name || this.printerUser, cloudState.account?.email)
  }

  /** Your photo (one fetch, shared with Account › Profile), or null: the initials stand in. */
  get photo (): string | null {
    return ownAvatar.url
  }

  get accountId (): string {
    return cloudState.account?.id ?? ''
  }

  stopWatching: (() => void) | null = null

  get cloudReachable (): boolean {
    return reachState.reachable
  }

  created () {
    this.loadPhoto()
    // Signed out: is there a Muon3D service to sign in to?
    if (!this.account) this.stopWatching = watchCloudReachable()
  }

  beforeDestroy () {
    this.stopWatching?.()
  }

  /** Another account or none: nothing of the last photo stays. */
  @Watch('accountId')
  onAccount () {
    forgetOwnAvatar()
    this.loadPhoto()
  }

  loadPhoto () {
    // The Library's service answers where the console serves Control, to a signed-in account.
    if (this.accountId && consoleServesPage()) loadOwnAvatar().catch(() => {})
  }

  openKeys () {
    this.closeMenu()
    EventBus.bus.$emit('keyboard-shortcuts')
  }

  openDialog (mode: 'sign-in' | 'sign-up') {
    this.dialogMode = mode
    this.dialog = true
  }

  doForgetDevice () {
    this.closeMenu()
    return forgetThisDevice(this.$router)
  }

  doSignOut () {
    this.menu = false
    return beginSignOut(this.$router)
  }
}
</script>

<style lang="scss" scoped>
  .muon-account {
    display: flex;
    align-items: center;
  }

  .muon-account__avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;

    &:hover {
      background: var(--m3d-hover);
    }
  }

  .muon-account__more {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    color: var(--m3d-text-muted);

    &:hover {
      background: var(--m3d-hover);
    }
  }

  .muon-account__avatar--open {
    box-shadow: 0 0 0 2px var(--m3d-accent);
  }

  .muon-account__initials {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    overflow: hidden;
    background: color-mix(in srgb, var(--m3d-accent) 32%, var(--m3d-surface-2));
    color: var(--m3d-text);
    font-size: 13px;
    font-weight: 600;
  }
</style>

<style lang="scss">
  // Global: the menu mounts outside the header.
  .muon-account__menu {
    border-radius: 14px !important;
    background: var(--m3d-surface) !important;
    box-shadow: var(--m3d-shadow-float, 0 8px 24px rgb(0 0 0 / 45%)), 0 0 0 1px var(--m3d-border-strong) !important;
  }

  .acct-menu {
    display: flex;
    flex-direction: column;
    padding: 6px;
    color: var(--m3d-text);
    font-size: 14px;
  }

  .acct-menu__who {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
  }

  .acct-menu__avatar {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    overflow: hidden;
    background: color-mix(in srgb, var(--m3d-accent) 32%, var(--m3d-surface-2));
    font-size: 19px;
    font-weight: 600;
  }

  .acct-menu__names {
    display: flex;
    flex-direction: column;
    min-width: 0;

    b,
    span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    b {
      font-weight: 600;
    }

    span {
      color: var(--m3d-text-muted);
      font-size: 13px;
    }
  }

  // The signed-out header card (frame 2.8): the hanging contours across the top.
  // (Also the account pages' card class: its side padding does not apply in the menu.)
  .acct-menu .acct-card {
    display: flex;
    flex-direction: column;
    margin-bottom: 4px;
    padding: 0;
    overflow: hidden;
    border-radius: 14px;
    background: var(--m3d-surface-2);
  }

  .acct-signin__banner {
    flex: none;
    height: 64px;
  }

  .acct-menu__item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 32px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--m3d-text) !important;
    font: inherit;
    font-size: 14px;
    font-weight: 400;
    text-align: left;
    text-decoration: none;
    cursor: pointer;

    .frame-icon {
      color: var(--m3d-text-muted);
    }

    &:hover,
    &:focus-visible {
      background: var(--m3d-surface-2);
      outline: none;
    }
  }

  .acct-menu__key {
    margin-left: auto;
    color: var(--m3d-text-subtle);
    font-family: var(--m3d-font-mono);
    font-size: 10.5px;
    letter-spacing: 0.08em;
  }

  // A group edge (frame 2.8): a hairline, then 3 px above its first row and 2 px below its last.
  .acct-menu__rule {
    height: 1px;
    margin: 2px 0 3px;
    background: var(--m3d-border);
  }

  .acct-menu__caps {
    margin: 6px 10px 2px;
    color: var(--m3d-text-muted);
    font-size: 12px;
    font-weight: 600;
    line-height: 16px;
  }

  .acct-menu__note {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    margin: 0 6px 6px;
    padding: 10px 12px;
    border-radius: 9px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
    font-size: 13px;

    .frame-icon {
      flex: none;
      margin-top: 2px;
      color: var(--m3d-accent);
    }
  }

  .acct-menu__out {
    margin-left: auto;
  }

  // The printer's own login, under the account (AppUserMenu).
  .acct-menu .v-list {
    padding: 0;
    background: transparent !important;
  }
</style>
