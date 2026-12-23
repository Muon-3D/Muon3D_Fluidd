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
          <account-menu-remote-access
            :access="remoteAccess"
            :to="remoteAccess?.owner ? accessTo : null"
            @close="menu = false"
          />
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
          <div
            v-if="account"
            class="acct-card"
            data-tid="account-card"
          >
            <div class="acct-card__banner">
              <account-banner />
            </div>
            <div class="acct-card__who">
              <span
                class="acct-menu__avatar acct-card__avatar"
                data-tid="account-card-avatar"
              ><photo-face
                :photo="photo"
                :letter="initials"
              /></span>
              <span class="acct-card__names">
                <b data-tid="account-card-name">{{ account.name }}</b>
                <span data-tid="account-card-email">{{ account.email }}</span>
              </span>
            </div>
            <a
              :href="accountsAccountUrl"
              target="_blank"
              rel="noopener"
              class="acct-card__manage"
              role="menuitem"
              data-tid="account-open"
              @click="menu = false"
            >
              Manage your MUON3D account
            </a>
          </div>
          <sign-in-card
            v-else
            @sign-in="menu = false; openDialog('sign-in')"
            @sign-up="menu = false; openDialog('sign-up')"
          />
          <account-menu-sections
            :waiting="waiting"
            :remote-access="remoteAccess"
            :remote-to="remoteAccess?.owner ? accessTo : null"
            @keys="openKeys"
            @share="goShare"
            @close="menu = false"
          />
          <!-- Muon3D staff only (KAN-5207): the console says who they are; nobody else sees this group. -->
          <template v-if="staffItems.length">
            <div class="acct-menu__rule" />
            <span
              class="acct-menu__caps"
              data-tid="account-staff-group"
            >Muon3D staff</span>
            <router-link
              v-if="staffItems.includes('admin') && !adminOnItsSite"
              to="/admin"
              class="acct-menu__item"
              role="menuitem"
              data-tid="account-admin"
              @click.native="menu = false"
            >
              <frame-icon
                name="shield"
                small
              />Admin
            </router-link>
            <a
              v-else-if="staffItems.includes('admin')"
              :href="adminUrl"
              target="_blank"
              rel="noopener"
              class="acct-menu__item"
              role="menuitem"
              data-tid="account-admin"
              @click="menu = false"
            >
              <frame-icon
                name="shield"
                small
              />Admin<frame-icon
                name="external"
                small
                class="acct-menu__out"
              />
            </a>
            <a
              v-if="staffItems.includes('fleet')"
              :href="fleetUrl"
              target="_blank"
              rel="noopener"
              class="acct-menu__item"
              role="menuitem"
              data-tid="account-fleet"
              @click="menu = false"
            >
              <frame-icon
                name="printers"
                small
              />Fleet<frame-icon
                name="external"
                small
                class="acct-menu__out"
              />
            </a>
            <a
              v-if="staffItems.includes('observability')"
              :href="observabilityUrl"
              target="_blank"
              rel="noopener"
              class="acct-menu__item"
              role="menuitem"
              data-tid="account-observability"
              @click="menu = false"
            >
              <frame-icon
                name="pulse"
                small
              />Observability<frame-icon
                name="external"
                small
                class="acct-menu__out"
              />
            </a>
          </template>
          <template v-if="account">
            <div class="acct-menu__rule" />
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
              />Sign out
            </button>
            <button
              type="button"
              class="acct-menu__item"
              role="menuitem"
              data-tid="account-forget-device"
              @click="doForgetDevice"
            >
              <frame-icon
                name="logout"
                small
              />Sign out and forget this device
            </button>
          </template>
          <app-user-menu @click="menu = false" />
        </template>
      </div>
    </v-menu>

    <!-- Signed out (frame 2.8): the same menu without an account, behind the "more" button. -->
    <v-menu
      v-if="!account && !printerUser"
      v-model="menu"
      :z-index="stopNameOf ? 10001 : undefined"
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
          :class="{ 'app-header__stop': !!stopNameOf }"
          aria-label="More"
          data-tid="topbar-more"
          :data-stop-menu="stopNameOf ? '' : undefined"
          v-bind="attrs"
          v-on="on"
          @mousedown.prevent
          @click="focusStop($event)"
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
        <!-- On a printer's pages, first and red (KAN-13126): one press, never asked about. -->
        <button
          v-if="stopNameOf"
          ref="stop"
          type="button"
          class="acct-menu__item acct-menu__stop"
          role="menuitem"
          data-tid="estop"
          @keydown.enter="$event.repeat && $event.preventDefault()"
          @click="menu = false; $emit('stop')"
        >
          <frame-icon
            name="estop"
            small
          />{{ stopWords }}
        </button>
        <sign-in-card
          @sign-in="menu = false; openDialog('sign-in')"
          @sign-up="menu = false; openDialog('sign-up')"
        />
        <account-menu-sections
          @keys="openKeys"
          @share="goShare"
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
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { cloudState } from '@/services/muon-cloud/state'
import { printerRelayReachable } from '@/services/muon-cloud/connection-facts'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { accountsOrigin } from '@/services/muon-cloud/accounts'
import { FLEET_URL, adminSiteLink, observabilityUrl, staffMenuItems, staffRole } from '@/services/admin/membership'
import { ADMIN_URL } from '@/services/account/links'
import { reachState, watchCloudReachable } from '@/services/muon-cloud/reachable'
import { deletionState } from '@/services/muon-cloud/deletion'
import type { InstanceConfig } from '@/store/config/types'
import { entryAt } from '@/store/config/entry-at'
import { consoleServesPage } from '@/services/muon-cloud/centralLogin'
import { beginSignOut, forgetThisDevice } from '@/services/account/sign-out'
import { printerNameParts } from '@/util/printer-name'
import { activeSlug } from '@/services/printer-pages'
import { scopedPath } from '@/router/printerPagePaths'
import { ACCOUNT_SECTIONS, initialsOf, type AccountSectionId } from '@/services/account/model'
import { accountState, loadApprovals } from '@/services/account/state'
import { EventBus } from '@/eventBus'
import { Globals } from '@/globals'
import CloudAccountDialog from './CloudAccountDialog.vue'
import AccountMenuRemoteAccess, { type RemoteAccess } from './AccountMenuRemoteAccess.vue'
import AccountMenuSections from './AccountMenuSections.vue'
import AccountMenuTheme from './AccountMenuTheme.vue'
import SignInCard from './SignInCard.vue'
import AccountBanner from './AccountBanner.vue'
import PhotoFace from '@/components/account/profile/PhotoFace.vue'
import { forgetOwnAvatar, loadOwnAvatar, ownAvatar } from '@/services/account/avatar'
import AppUserMenu from '@/components/layout/AppUserMenu.vue'
import UserPasswordDialog from '@/components/settings/auth/UserPasswordDialog.vue'

/** A trusted client or an API key has no name to show, password or log out. */
const NAMELESS_USERS = ['_TRUSTED_USER_', '_API__API_KEY_USER_USER_']

/** No account and no name at the printer: the header offers Sign in and a three-dot menu. */
export function signedOut (store: { getters: Record<string, any> }): boolean {
  const user = store.getters['auth/getCurrentUser'] as { username: string } | null
  return !cloudState.account && (!user || NAMELESS_USERS.includes(user.username))
}

/**
 * The person (the canvas's "Header account menu"): their Muon3D account and
 * its pages, linking a printer, the keys and help, and signing
 * out; then the printer's own login when it has one (password, accounts,
 * log out).
 *
 * On a printer's own page (the canvas's "Account menu on a printer's own
 * page") the account's settings open on the console instead, and the
 * printer's login is "This printer": who can use it, its password, and
 * locking it in this browser.
 */
@Component({ components: { CloudAccountDialog, AccountMenuSections, AccountMenuRemoteAccess, AccountMenuTheme, SignInCard, AccountBanner, AppUserMenu, UserPasswordDialog, PhotoFace } })
export default class CloudAccountMenu extends Vue {
  /** Set on a printer's pages: the signed-out menu starts with that printer's emergency stop. */
  @Prop({ type: Function, default: null }) readonly stopNameOf!: (() => string) | null

  get stopWords (): string {
    const name = this.menu && this.$route?.fullPath !== undefined ? this.stopNameOf?.() : ''
    return name ? `Emergency stop, ${name}` : 'Emergency stop'
  }

  /** Opened by a key, the menu puts the keyboard on the stop, its first entry: it is drawn outside the bar. */
  focusStop (event: MouseEvent) {
    if (event.detail || !this.stopNameOf) return
    setTimeout(() => (this.$refs.stop as HTMLElement | undefined)?.focus(), 50)
  }

  dialog = false
  dialogMode: 'sign-in' | 'sign-up' = 'sign-in'
  menu = false
  passwordDialog = false
  helpUrl = Globals.DOCS_ROOT

  /** Not the console's page: passkeys, its cookie and the Library's CORS don't reach here. */
  get printerPage (): boolean {
    return !consoleServesPage()
  }

  get accountsAccountUrl (): string {
    return `${accountsOrigin()}/account`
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

  get remoteAccess (): RemoteAccess | null {
    if (!this.account) return null
    const apiUrl = this.$store.state.config.apiUrl
    const instances = (this.$store.getters['config/getInstances'] ?? []) as InstanceConfig[]
    const id = isManagedApiUrl(apiUrl) ? cloudState.activePrinterId : entryAt(instances, apiUrl)?.endpointId
    const printer = id ? cloudState.printers.find(p => p.id === id) : undefined
    if (!printer) return { owner: false, status: 'not_available' }
    // People and access treats records from older consoles without a shared flag as owned.
    return { owner: !printer.shared, status: printerRelayReachable(printer) ? 'reachable' : 'unreachable' }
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

  /** Requests to use one of your printers, waiting for you. */
  get waiting (): number {
    return accountState.approvals?.length ?? 0
  }

  @Watch('menu')
  onMenu (open: boolean) {
    if (open && this.account && this.built('printers')) loadApprovals().catch(() => {})
  }

  readonly fleetUrl = FLEET_URL
  readonly adminUrl = ADMIN_URL
  readonly observabilityUrl = observabilityUrl() ?? ''
  /** Admin opens admin.muon3d.com in a new tab only once that site is live (flag); until then it is Control's own /admin. */
  readonly adminOnItsSite = adminSiteLink()

  get staffItems () {
    return staffMenuItems(staffRole(this.account))
  }

  built (id: AccountSectionId): boolean {
    if (deletionState.deleteAfter !== null && !['privacy', 'delete'].includes(id)) return false
    return ACCOUNT_SECTIONS.some(s => s.id === id && s.built)
  }

  /** Share printers: `?share` opens the account-needed sheet signed out and the share sheet signed in (ShareHost). */
  goShare () {
    this.menu = false
    Promise.resolve(this.$router.push({ query: { ...this.$route.query, share: '1' } })).catch(() => {})
  }

  openKeys () {
    this.menu = false
    EventBus.bus.$emit('keyboard-shortcuts')
  }

  openDialog (mode: 'sign-in' | 'sign-up') {
    this.dialogMode = mode
    this.dialog = true
  }

  doForgetDevice () {
    this.menu = false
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

  // The signed-in header card (frame 2.9): the hanging contours across the top, the picture over its edge
  // (18 px of the banner), then who you are, then Manage. Signed out (2.8) uses the same card and banner.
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

  .acct-card__banner,
  .acct-signin__banner {
    flex: none;
    height: 64px;
  }

  .acct-card__who {
    display: flex;
    gap: 10px;
    position: relative;
    z-index: 1;
    margin-top: -18px;
    padding: 0 12px;
  }

  .acct-card__avatar {
    width: 52px;
    height: 52px;
    font-size: 19px;
    box-shadow: 0 0 0 3px var(--m3d-surface-2);
  }

  .acct-card__names {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding-top: 30px;

    b {
      font-size: 14px;
      font-weight: 700;
      line-height: 18px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    span {
      overflow: hidden;
      color: var(--m3d-text-muted);
      font-size: 12.5px;
      line-height: 15px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .acct-card__manage {
    margin: 10px 12px 12px;
    color: var(--m3d-accent) !important;
    font-size: 12.5px;
    font-weight: 500;
    line-height: 18px;
    text-decoration: none;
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

  .acct-menu .acct-menu__item.acct-menu__stop {
    flex: none;
    min-height: 44px;
    margin-bottom: 4px;
    background: var(--m3d-estop, #e0241f);
    color: #fff !important;
    font-weight: 700;

    .frame-icon { color: #fff; }
  }

  // The printer's own login, under the account (AppUserMenu).
  .acct-menu .v-list {
    padding: 0;
    background: transparent !important;
  }
</style>
