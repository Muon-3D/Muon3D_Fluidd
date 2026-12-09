<template>
  <div class="muon-account">
    <!-- Signed out: filled accent Sign in button + ⋯ menu (V3-SPEC §1.5, frame 2.8). -->
    <app-btn
      v-if="!account && !printerUser && cloudReachable"
      small
      color="primary"
      class="muon-account__sign-in"
      data-tid="topbar-sign-in"
      @click="openSignIn('sign-in')"
    >
      Sign in
    </app-btn>

    <v-menu
      v-model="menu"
      bottom
      left
      offset-y
      nudge-bottom="8"
      min-width="320"
      max-width="320"
      :close-on-content-click="false"
      content-class="muon-account__menu"
    >
      <template #activator="{ on, attrs }">
        <button
          v-if="account || printerUser"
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
        <button
          v-else
          type="button"
          class="muon-account__more"
          :class="{ 'muon-account__more--open': menu }"
          aria-label="More"
          data-tid="account-more"
          v-bind="attrs"
          v-on="on"
        >
          <frame-icon name="more" />
        </button>
      </template>

      <div
        class="acct-menu"
        role="menu"
        aria-label="Account"
      >
        <!-- A printer's own page (KAN-532 §2.1): the account's settings open on the console/accounts host. -->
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
              />You're on {{ printerName }}'s own page. Your account settings, passkeys and Library open on {{ consoleHost }}.
            </p>
            <a
              :href="printerManageUrl"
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
              />Manage your MUON3D account<frame-icon
                name="external"
                small
                class="acct-menu__out"
              />
            </a>
            <a
              :href="consoleUrl('/library')"
              target="_blank"
              rel="noopener"
              class="acct-menu__item"
              role="menuitem"
              @click="menu = false"
            >
              <frame-icon
                name="library"
                small
              />Your Library<frame-icon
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
            v-else-if="cloudReachable"
            type="button"
            class="acct-menu__item"
            role="menuitem"
            data-tid="account-sign-in"
            @click="openSignIn('sign-in')"
          >
            <frame-icon
              name="signIn"
              small
            />Sign in to Muon3D
          </button>
          <div class="acct-menu__rule" />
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

        <!-- Control's top-right menu (V3-SPEC §1.5, frames 2.8 & 2.9). -->
        <template v-else>
          <!-- Header card -->
          <div
            v-if="account"
            class="acct-menu__header"
            data-tid="account-menu-header"
          >
            <div class="acct-menu__who">
              <span class="acct-menu__avatar"><photo-face
                :photo="photo"
                :letter="initials"
              /></span>
              <span class="acct-menu__names">
                <b data-tid="account-menu-name">{{ account.name }}</b>
                <span
                  class="acct-menu__email"
                  data-tid="account-menu-email"
                >{{ account.email }}</span>
              </span>
            </div>
            <a
              v-if="externalAccount"
              :href="accountHref('')"
              class="acct-menu__manage"
              role="menuitem"
              data-tid="account-open"
              @click="menu = false"
            >
              Manage your MUON3D account<span
                class="acct-menu__ext"
                aria-hidden="true"
              >↗</span>
            </a>
            <router-link
              v-else
              :to="accountTo('')"
              class="acct-menu__manage"
              role="menuitem"
              data-tid="account-open"
              @click.native="menu = false"
            >
              Manage your MUON3D account<span
                class="acct-menu__ext"
                aria-hidden="true"
              >↗</span>
            </router-link>
          </div>
          <div
            v-else
            class="acct-menu__header acct-menu__header--signed-out"
            data-tid="account-menu-signed-out"
          >
            <p class="acct-menu__pitch">
              Sign in to reach your printers from anywhere and share them
            </p>
            <div
              v-if="cloudReachable"
              class="acct-menu__cta"
            >
              <button
                type="button"
                role="menuitem"
                class="acct-menu__btn acct-menu__btn--primary"
                data-tid="account-sign-in"
                @click="openSignIn('sign-in')"
              >
                Sign in
              </button>
              <button
                type="button"
                role="menuitem"
                class="acct-menu__btn"
                data-tid="account-create"
                @click="openSignIn('sign-up')"
              >
                Create account
              </button>
            </div>
          </div>

          <org-switcher v-if="account" />

          <div class="acct-menu__rule" />

          <!-- 1 & 2. Theme, Units, Language -->
          <div
            class="acct-menu__theme-row"
            role="group"
            aria-label="Theme"
            @click.stop
          >
            <span class="acct-menu__theme-label">
              <frame-icon
                name="sun"
                small
              />Theme
            </span>
            <div
              class="acct-theme"
              :class="`acct-theme--${themeMode}`"
              data-tid="menu-theme"
            >
              <button
                type="button"
                role="menuitemradio"
                class="acct-theme__seg"
                :class="{ 'acct-theme__seg--on': themeMode === 'light' }"
                :aria-checked="themeMode === 'light' ? 'true' : 'false'"
                aria-label="Light theme"
                data-tid="menu-theme-light"
                @click="setThemeMode('light')"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  aria-hidden="true"
                >
                  <circle
                    cx="12"
                    cy="12"
                    r="4"
                  />
                  <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                </svg>
              </button>
              <button
                type="button"
                role="menuitemradio"
                class="acct-theme__seg"
                :class="{ 'acct-theme__seg--on': themeMode === 'dark' }"
                :aria-checked="themeMode === 'dark' ? 'true' : 'false'"
                aria-label="Dark theme"
                data-tid="menu-theme-dark"
                @click="setThemeMode('dark')"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
                </svg>
              </button>
              <button
                type="button"
                role="menuitemradio"
                class="acct-theme__seg"
                :class="{ 'acct-theme__seg--on': themeMode === 'auto' }"
                :aria-checked="themeMode === 'auto' ? 'true' : 'false'"
                aria-label="Auto theme"
                data-tid="menu-theme-auto"
                @click="setThemeMode('auto')"
              >
                <span
                  class="acct-theme__auto"
                  aria-hidden="true"
                >A</span>
              </button>
              <span
                class="acct-theme__dot"
                aria-hidden="true"
              />
            </div>
          </div>

          <button
            type="button"
            class="acct-menu__item acct-menu__item--disabled"
            role="menuitem"
            aria-disabled="true"
            title="Unit switching is coming soon"
            data-tid="menu-units"
            @click.stop
          >
            <frame-icon
              name="thermometer"
              small
            />Units<span class="acct-menu__val">°C · mm</span>
          </button>

          <button
            type="button"
            class="acct-menu__item"
            role="menuitem"
            :aria-expanded="languageOpen ? 'true' : 'false'"
            data-tid="menu-language"
            @click.stop="languageOpen = !languageOpen"
          >
            <frame-icon
              name="addr"
              small
            />Language<span class="acct-menu__val">{{ currentLanguageName }}</span>
          </button>

          <div
            v-if="languageOpen"
            class="acct-menu__langs"
            role="group"
            aria-label="Choose language"
            data-tid="menu-language-list"
            @click.stop
          >
            <button
              v-for="loc in locales"
              :key="loc.code"
              type="button"
              class="acct-menu__lang"
              :class="{ 'acct-menu__lang--on': loc.code === currentLocale }"
              @click="selectLocale(loc.code)"
            >
              <span>{{ loc.name }}</span>
              <frame-icon
                v-if="loc.code === currentLocale"
                name="check"
                small
              />
            </button>
          </div>

          <!-- 3. Printers -->
          <div class="acct-menu__rule" />
          <span class="acct-menu__caps">Printers</span>
          <button
            type="button"
            class="acct-menu__item"
            role="menuitem"
            data-tid="menu-add-printer"
            @click="onAddPrinter"
          >
            <frame-icon
              name="plus"
              small
            />Add a printer
          </button>
          <a
            v-if="account && externalAccount"
            :href="accountHref('printers')"
            class="acct-menu__item"
            role="menuitem"
            data-tid="menu-share-printers"
            @click="menu = false"
          >
            <frame-icon
              name="shared"
              small
            />Share printers<span
              v-if="waiting"
              class="acct-menu__badge"
              :aria-label="`${waiting} waiting`"
            >{{ waiting }}</span>
          </a>
          <router-link
            v-else-if="account && built('printers')"
            :to="accountTo('printers')"
            class="acct-menu__item"
            role="menuitem"
            data-tid="menu-share-printers"
            @click.native="menu = false"
          >
            <frame-icon
              name="shared"
              small
            />Share printers<span
              v-if="waiting"
              class="acct-menu__badge"
              :aria-label="`${waiting} waiting`"
            >{{ waiting }}</span>
          </router-link>
          <button
            v-else
            type="button"
            class="acct-menu__item acct-menu__item--locked"
            role="menuitem"
            data-tid="menu-share-printers"
            @click="openSignIn('sign-in')"
          >
            <frame-icon
              name="shared"
              small
            />Share printers<frame-icon
              name="lock"
              small
              class="acct-menu__lock"
              data-tid="menu-share-lock"
            />
          </button>

          <a
            v-if="account && externalAccount"
            :href="accountHref('printers')"
            class="acct-menu__item"
            role="menuitem"
            data-tid="menu-remote-access"
            @click="menu = false"
          >
            <frame-icon
              name="cloud"
              small
            />Remote access
          </a>
          <router-link
            v-else-if="account && built('printers')"
            :to="accountTo('printers')"
            class="acct-menu__item"
            role="menuitem"
            data-tid="menu-remote-access"
            @click.native="menu = false"
          >
            <frame-icon
              name="cloud"
              small
            />Remote access
          </router-link>
          <button
            v-else
            type="button"
            class="acct-menu__item acct-menu__item--locked"
            role="menuitem"
            data-tid="menu-remote-access"
            @click="openSignIn('sign-in')"
          >
            <frame-icon
              name="cloud"
              small
            />Remote access<frame-icon
              name="lock"
              small
              class="acct-menu__lock"
              data-tid="menu-remote-lock"
            />
          </button>

          <!-- 4. Apps -->
          <div class="acct-menu__rule" />
          <span class="acct-menu__caps">Apps</span>
          <router-link
            :to="libraryTo"
            class="acct-menu__item"
            role="menuitem"
            data-tid="account-library"
            @click.native="menu = false"
          >
            <frame-icon
              name="library"
              small
            />Library<span
              class="acct-menu__ext"
              aria-hidden="true"
            >↗</span>
          </router-link>
          <router-link
            to="/slice"
            class="acct-menu__item"
            role="menuitem"
            data-tid="menu-slicer"
            @click.native="menu = false"
          >
            <frame-icon
              name="slice"
              small
            />Slicer<span
              class="acct-menu__ext"
              aria-hidden="true"
            >↗</span>
          </router-link>
          <div
            class="acct-menu__app-wrap"
            @mouseenter="qrOpen = true"
            @mouseleave="qrOpen = false"
          >
            <button
              type="button"
              class="acct-menu__item"
              role="menuitem"
              :aria-expanded="qrOpen ? 'true' : 'false'"
              data-tid="menu-muon-app"
              @click.stop="qrOpen = !qrOpen"
              @focus="qrOpen = true"
            >
              <frame-icon
                name="phone"
                small
              />Muon app<span class="acct-menu__val">QR</span>
            </button>
            <div
              v-if="qrOpen"
              class="acct-menu__qr"
              data-tid="menu-muon-app-qr"
              @click.stop
            >
              <app-qr-code
                :value="muonAppUrl"
                :size="112"
              />
              <span>Scan to get the Muon app</span>
            </div>
          </div>

          <!-- 5. Help -->
          <div class="acct-menu__rule" />
          <span class="acct-menu__caps">Help</span>
          <a
            :href="helpUrl"
            target="_blank"
            rel="noopener"
            class="acct-menu__item"
            role="menuitem"
            data-tid="menu-help"
            @click="menu = false"
          >
            <frame-icon
              name="help"
              small
            />Help centre<span
              class="acct-menu__ext"
              aria-hidden="true"
            >↗</span>
          </a>
          <button
            type="button"
            class="acct-menu__item acct-menu__item--disabled"
            role="menuitem"
            aria-disabled="true"
            title="Coming soon"
            data-tid="menu-send-report"
            @click.stop
          >
            <frame-icon
              name="alert"
              small
            />Send a report<span class="acct-menu__val">Soon</span>
          </button>
          <button
            type="button"
            class="acct-menu__item acct-menu__item--disabled"
            role="menuitem"
            aria-disabled="true"
            title="Coming soon"
            data-tid="menu-whats-new"
            @click.stop
          >
            <frame-icon
              name="bolt"
              small
            />What's new<span class="acct-menu__val">Soon</span>
          </button>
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

          <!-- 6. Muon3D staff (staff only, ADR D7, KAN-5207) -->
          <template v-if="account && staffItems.length">
            <div class="acct-menu__rule" />
            <span
              class="acct-menu__caps"
              data-tid="account-staff-group"
            >Muon3D staff</span>
            <router-link
              v-if="staffItems.includes('admin')"
              to="/admin"
              class="acct-menu__item"
              role="menuitem"
              data-tid="account-admin"
              @click.native="menu = false"
            >
              <frame-icon
                name="shield"
                small
              />Admin<span
                class="acct-menu__ext"
                aria-hidden="true"
              >↗</span>
            </router-link>
            <a
              v-if="staffItems.includes('fleet')"
              :href="fleetUrl"
              class="acct-menu__item"
              role="menuitem"
              data-tid="account-fleet"
            >
              <frame-icon
                name="printers"
                small
              />Fleet<span
                class="acct-menu__ext"
                aria-hidden="true"
              >↗</span>
            </a>
            <button
              v-if="staffItems.includes('fleet')"
              type="button"
              class="acct-menu__item acct-menu__item--disabled"
              role="menuitem"
              aria-disabled="true"
              title="Coming soon"
              data-tid="account-observability"
              @click.stop
            >
              <frame-icon
                name="pulse"
                small
              />Observability<span class="acct-menu__val">Soon</span>
            </button>
          </template>

          <!-- 7. Sign out (signed in only) -->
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
              class="acct-menu__item acct-menu__item--danger acct-menu__item--disabled"
              role="menuitem"
              aria-disabled="true"
              title="Coming soon"
              data-tid="account-sign-out-forget"
              @click.stop
            >
              <frame-icon
                name="logout"
                small
              />Sign out and forget this device<span class="acct-menu__val">Soon</span>
            </button>
          </template>

          <app-user-menu @click="menu = false" />
        </template>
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
    <link-printer-dialog
      v-if="linkDialog"
      v-model="linkDialog"
    />
  </div>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import { cloudState } from '@/services/muon-cloud/state'
import { cloudBaseUrl } from '@/services/muon-cloud/api'
import { FLEET_URL, staffMenuItems, staffRole } from '@/services/admin/membership'
import { reachState, watchCloudReachable } from '@/services/muon-cloud/reachable'
import { deletionState } from '@/services/muon-cloud/deletion'
import type { InstanceConfig, ThemeMode } from '@/store/config/types'
import { consoleServesPage } from '@/services/muon-cloud/centralLogin'
import { beginSignOut } from '@/services/account/sign-out'
import { accountLinksExternal, accountPageUrl } from '@/services/account/links'
import { themeModeOf } from '@/services/settings/general'
import { printerNameParts } from '@/util/printer-name'
import { activeSlug } from '@/services/printer-pages'
import { scopedPath } from '@/router/printerPagePaths'
import { ACCOUNT_SECTIONS, initialsOf, type AccountSectionId } from '@/services/account/model'
import { accountState, loadApprovals } from '@/services/account/state'
import { EventBus } from '@/eventBus'
import { Globals, SupportedLocales } from '@/globals'
import CloudAccountDialog from './CloudAccountDialog.vue'
import OrgSwitcher from './OrgSwitcher.vue'
import LinkPrinterDialog from './LinkPrinterDialog.vue'
import PhotoFace from '@/components/account/profile/PhotoFace.vue'
import AppQrCode from '@/components/ui/AppQrCode.vue'
import { forgetOwnAvatar, loadOwnAvatar, ownAvatar } from '@/services/account/avatar'
import AppUserMenu from '@/components/layout/AppUserMenu.vue'
import UserPasswordDialog from '@/components/settings/auth/UserPasswordDialog.vue'

/** A trusted client or an API key has no name to show, password or log out. */
const NAMELESS_USERS = ['_TRUSTED_USER_', '_API__API_KEY_USER_USER_']

/**
 * Control's top-right menu (V3-SPEC §1.5, frames 2.8 & 2.9).
 *
 * Signed out: filled accent Sign in button + ⋯ menu with header card, Theme,
 * Units & Language, Printers (Share & Remote access locked), Apps, and Help.
 * Signed in: avatar trigger with header card (name, full email, Manage your
 * MUON3D account ↗), Preferences, Printers, Apps, Help, Muon3D staff (staff
 * only), and Sign out.
 *
 * On a printer's own page (KAN-532 §2.1) the account's settings open on the
 * console/accounts host and the printer's own login sits under "This printer".
 */
@Component({ components: { OrgSwitcher, CloudAccountDialog, LinkPrinterDialog, AppUserMenu, UserPasswordDialog, PhotoFace, AppQrCode } })
export default class CloudAccountMenu extends Vue {
  dialog = false
  dialogMode: 'sign-in' | 'sign-up' = 'sign-in'
  linkDialog = false
  menu = false
  passwordDialog = false
  languageOpen = false
  qrOpen = false
  helpUrl = Globals.DOCS_ROOT
  readonly muonAppUrl = 'https://muon3d.com/app'
  readonly locales = SupportedLocales
  readonly fleetUrl = FLEET_URL

  /** Not the console's page: passkeys, its cookie and the Library's CORS don't reach here. */
  get printerPage (): boolean {
    return !consoleServesPage()
  }

  get externalAccount (): boolean {
    return accountLinksExternal()
  }

  get printerManageUrl (): string {
    return this.externalAccount ? accountPageUrl('') : this.consoleUrl('/account')
  }

  get consoleHost (): string {
    try {
      return new URL(cloudBaseUrl()).host
    } catch {
      return 'control.muon3d.com'
    }
  }

  consoleUrl (path: string): string {
    return `${cloudBaseUrl()}${path}`
  }

  get printerName (): string {
    return printerNameParts(this.$store?.getters?.['config/getDisplayName'] as string).name || 'this printer'
  }

  /** A printer is open on this page: its own section has something to offer. */
  get printerConnected (): boolean {
    return !!this.$store?.state?.socket?.open
  }

  get ownsPrinter (): boolean {
    if (!this.account) return false
    const instances = (this.$store?.getters?.['config/getInstances'] ?? []) as InstanceConfig[]
    const id = instances.find(i => i.apiUrl === this.$store?.state?.config?.apiUrl)?.endpointId
    return !!id && cloudState.printers.some(p => p.id === id && p.shared === false)
  }

  /** The printer keeps this login's password itself (not a system login). */
  get printerPasswordHere (): boolean {
    const user = this.$store?.getters?.['auth/getCurrentUser'] as { source?: string } | null
    return user?.source === 'moonraker'
  }

  get accessTo () {
    return { path: scopedPath('/settings', activeSlug()), hash: '#access' }
  }

  /** Logs this browser out of the printer's own login, as AppUserMenu does. */
  async lockPrinter () {
    this.menu = false
    await this.$store?.dispatch('auth/checkTrust')
  }

  /** Signed in to this printer by name (Moonraker's own login). */
  get printerUser (): string | null {
    const user = this.$store?.getters?.['auth/getCurrentUser'] as { username: string } | null
    if (!user || NAMELESS_USERS.includes(user.username)) return null
    return user.username
  }

  get account () {
    return cloudState.account
  }

  get initials () {
    return initialsOf(cloudState.account?.name || this.printerUser, cloudState.account?.email)
  }

  /** Your photo (one fetch, shared with Account · Profile), or null: the initials stand in. */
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

  get themeMode (): ThemeMode {
    const theme = this.$store?.state?.config?.uiSettings?.theme
    return theme ? themeModeOf(theme) : 'dark'
  }

  get currentLocale (): string {
    return (this.$store?.state?.config?.uiSettings?.general?.locale as string | undefined) || 'en'
  }

  get currentLanguageName (): string {
    const code = this.currentLocale
    return SupportedLocales.find(l => l.code === code)?.name ?? 'English'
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
    if (!open) {
      this.languageOpen = false
      this.qrOpen = false
    } else if (this.account && this.built('printers')) {
      loadApprovals().catch(() => {})
    }
  }

  get staffItems () {
    return staffMenuItems(staffRole(this.account))
  }

  built (id: AccountSectionId): boolean {
    if (deletionState.deleteAfter !== null && !['privacy', 'delete'].includes(id)) return false
    return ACCOUNT_SECTIONS.some(s => s.id === id && s.built)
  }

  accountHref (section: string): string {
    return accountPageUrl(section)
  }

  /** Account is its own top-level page, never under the printer that is open (Jack, 6 Nov). */
  accountTo (section: string): string {
    return section ? `/account/${section}` : '/account'
  }

  get libraryTo (): string {
    // Shown with no printer open (Printers, the account): the Library there has none either (KAN-3599).
    return '/library'
  }

  openSignIn (mode: 'sign-in' | 'sign-up') {
    this.menu = false
    this.dialogMode = mode
    this.dialog = true
  }

  setThemeMode (mode: ThemeMode) {
    const apply = () => this.$store?.dispatch('config/setAppearance', { mode })
    const doc = document as Document & { startViewTransition?: (cb: () => unknown) => void }
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (!reduced && typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(() => apply())
    } else {
      apply()
    }
  }

  selectLocale (code: string) {
    this.languageOpen = false
    this.$store?.dispatch('config/onLocaleChange', code)
  }

  onAddPrinter () {
    this.menu = false
    if (this.account) {
      this.linkDialog = true
    } else if (this.$route?.path !== '/') {
      this.$router?.push('/').catch(() => {})
    }
  }

  openKeys () {
    this.menu = false
    EventBus.bus.$emit('keyboard-shortcuts')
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
    gap: 6px;
  }

  .muon-account__more {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--m3d-text-muted);
    cursor: pointer;

    &:hover {
      background: var(--m3d-hover);
      color: var(--m3d-text);
    }
  }

  .muon-account__more--open {
    background: var(--m3d-hover);
    color: var(--m3d-text);
    box-shadow: 0 0 0 2px var(--m3d-accent);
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

  .muon-account__avatar--open {
    box-shadow: 0 0 0 2px var(--m3d-accent);
  }

  // White on the light accent is 4.29:1 (13px needs 4.5:1): darken the fill
  // only here, where the white text sits, in the light theme.
  // The accent link is 4.14:1 on the light menu (13px needs 4.5:1).
  .theme--light .acct-menu__manage {
    color: color-mix(in srgb, var(--m3d-accent) 80%, #000) !important;
  }

  .theme--light .muon-account__sign-in {
    background-color: color-mix(in srgb, var(--m3d-accent) 80%, #000) !important;
  }

  .muon-account__initials {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    overflow: hidden;
    background: color-mix(in srgb, var(--m3d-accent) 32%, var(--m3d-surface-2));
    color: var(--m3d-text);
    font-size: 13px;
    font-weight: 600;
    line-height: 1;
  }
</style>

<style lang="scss">
  // Global: the menu mounts outside the header.
  .muon-account__menu {
    border-radius: var(--m3d-radius-float, 14px) !important;
    background: var(--m3d-surface) !important;
    box-shadow: var(--m3d-shadow-float, 0 8px 24px rgb(0 0 0 / 45%)), 0 0 0 1px var(--m3d-border-strong) !important;
  }

  .acct-menu {
    display: flex;
    flex-direction: column;
    width: 320px;
    max-height: calc(100vh - 80px);
    overflow-y: auto;
    padding: 6px;
    color: var(--m3d-text);
    font-size: 14px;
  }

  .acct-menu__header {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px 10px 10px;
  }

  .acct-menu__header--signed-out {
    gap: 10px;
  }

  .acct-menu__pitch {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 13px;
    line-height: 1.4;
  }

  .acct-menu__cta {
    display: flex;
    gap: 8px;
  }

  .acct-menu__btn {
    display: inline-flex;
    flex: 1 1 0;
    align-items: center;
    justify-content: center;
    height: 34px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--m3d-radius-pill, 999px);
    background: var(--m3d-fill, var(--m3d-surface-2));
    color: var(--m3d-text) !important;
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;

    &:hover {
      background: var(--m3d-fill-strong, var(--m3d-hover));
    }
  }

  .acct-menu__btn--primary {
    background: var(--m3d-accent);
    color: var(--m3d-on-accent, #000) !important;

    &:hover {
      filter: brightness(0.95);
    }
  }

  // In the light theme --m3d-on-accent is white on this fill: 4.29:1 at 13px
  // needs 4.5:1, so the fill darkens here where the white text sits (as the
  // topbar Sign in pill above).
  .theme--light .acct-menu__btn--primary {
    background: color-mix(in srgb, var(--m3d-accent) 80%, #000);
  }

  .acct-menu__who {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .acct-menu__avatar {
    display: grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    overflow: hidden;
    background: color-mix(in srgb, var(--m3d-accent) 32%, var(--m3d-surface-2));
    font-size: 18px;
    font-weight: 600;
    line-height: 1;
  }

  .acct-menu__names {
    display: flex;
    flex-direction: column;
    min-width: 0;

    b {
      overflow: hidden;
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .acct-menu__email {
    color: var(--m3d-text-muted);
    font-size: 13px;
    overflow-wrap: anywhere;
  }

  .acct-menu__manage {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    align-self: flex-start;
    padding: 4px 2px;
    border-radius: 6px;
    color: var(--m3d-accent) !important;
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;

    &:hover,
    &:focus-visible {
      text-decoration: underline;
      outline: none;
    }
  }

  .acct-menu__theme-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 40px;
    padding: 0 12px;
  }

  .acct-menu__theme-label {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    font-size: 14px;
    font-weight: 500;

    .frame-icon {
      color: var(--m3d-text-muted);
    }
  }

  .acct-theme {
    position: relative;
    display: grid;
    grid-template-columns: repeat(3, 34px);
    align-items: center;
    height: 30px;
    padding: 2px;
    border-radius: var(--m3d-radius-pill, 999px);
    background: var(--m3d-fill, var(--m3d-surface-2));
  }

  .acct-theme__seg {
    position: relative;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 34px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: var(--m3d-radius-pill, 999px);
    background: transparent;
    color: var(--m3d-text-muted);
    cursor: pointer;

    &:hover {
      color: var(--m3d-text);
    }
  }

  .acct-theme__seg--on {
    background: var(--m3d-segment, var(--m3d-surface));
    color: var(--m3d-text);
    box-shadow: 0 2px 6px rgb(0 0 0 / 24%);
  }

  .acct-theme__auto {
    font-size: 12px;
    font-weight: 700;
    line-height: 1;
  }

  .acct-theme__dot {
    position: absolute;
    bottom: 2px;
    left: 17px;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--m3d-accent);
    pointer-events: none;
    transition: transform 200ms var(--m3d-ease-standard, ease);
  }

  .acct-theme--light .acct-theme__dot {
    transform: translateX(0);
  }

  .acct-theme--dark .acct-theme__dot {
    transform: translateX(34px);
  }

  .acct-theme--auto .acct-theme__dot {
    transform: translateX(68px);
  }

  .acct-menu__item {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 36px;
    padding: 0 12px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--m3d-text) !important;
    font: inherit;
    font-size: 14px;
    font-weight: 500;
    text-align: left;
    text-decoration: none;
    cursor: pointer;

    .frame-icon {
      color: var(--m3d-text-muted);
    }

    &:hover,
    &:focus-visible {
      background: var(--m3d-hover, var(--m3d-surface-2));
      outline: none;
    }
  }

  .acct-menu__item--locked {
    color: var(--m3d-text-muted) !important;
  }

  .acct-menu__item--disabled {
    opacity: 0.56;
    cursor: default;

    &:hover {
      background: transparent;
    }
  }

  .acct-menu__item--danger {
    color: var(--m3d-danger) !important;

    .frame-icon {
      color: var(--m3d-danger);
    }
  }

  .acct-menu__val {
    margin-left: auto;
    color: var(--m3d-text-muted);
    font-size: 12px;
    font-weight: 400;
  }

  .acct-menu__ext {
    margin-left: auto;
    color: var(--m3d-text-subtle);
    font-size: 13px;
  }

  .acct-menu__lock {
    margin-left: auto;
    color: var(--m3d-text-subtle) !important;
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

  .acct-menu__langs {
    display: flex;
    flex-direction: column;
    max-height: 168px;
    overflow-y: auto;
    margin: 4px 8px;
    padding: 4px;
    border-radius: 10px;
    background: var(--m3d-surface-2);
  }

  .acct-menu__lang {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--m3d-text);
    font-size: 13px;
    text-align: left;
    cursor: pointer;

    &:hover {
      background: var(--m3d-hover);
    }
  }

  .acct-menu__lang--on {
    color: var(--m3d-accent);
    font-weight: 600;
  }

  .acct-menu__app-wrap {
    display: flex;
    flex-direction: column;
  }

  .acct-menu__qr {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    margin: 4px 12px 6px;
    padding: 12px;
    border-radius: 12px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);
    font-size: 12px;
    text-align: center;
  }

  .acct-menu__rule {
    height: 1px;
    margin: 6px 4px;
    background: var(--m3d-border);
  }

  .acct-menu__caps {
    padding: 6px 12px 2px;
    color: var(--m3d-text-muted);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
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

  @media (prefers-reduced-motion: reduce) {
    .acct-theme__dot {
      transition: none;
    }
  }
</style>
