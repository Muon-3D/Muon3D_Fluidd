<template>
  <div
    class="acct-card acct-signin"
    data-tid="signin-card"
  >
    <div class="acct-signin__banner">
      <account-banner />
    </div>
    <p class="acct-signin__text">
      Sign in to reach your printers from anywhere and share them
    </p>
    <div class="acct-signin__actions">
      <app-btn
        small
        color="primary"
        data-tid="menu-sign-in"
        @click="$emit('sign-in')"
      >
        Sign in
      </app-btn>
      <app-btn
        small
        outlined
        data-tid="menu-create-account"
        @click="$emit('sign-up')"
      >
        Create account
      </app-btn>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import AccountBanner from './AccountBanner.vue'

/** The signed-out menu's header card (frame 2.8): the hanging-contours banner, why to sign in, and the two ways in. */
@Component({ components: { AccountBanner } })
export default class SignInCard extends Vue {}
</script>

<style lang="scss">
  // (Under .acct-menu so Vuetify's `.v-application p` bottom margin does not win.)
  .acct-menu .acct-signin__text {
    max-width: 178px;
    margin: 8px 12px;
    color: var(--m3d-text);
    font-size: 13px;
    font-weight: 500;
    line-height: 18px;
  }

  .acct-signin__actions {
    display: flex;
    gap: 12px;
    padding: 0 12px 12px;

    > * {
      flex: 1;
      height: 32px !important;
    }
  }
</style>
