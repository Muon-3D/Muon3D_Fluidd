<template>
  <div
    class="acct-card acct-signin"
    data-tid="signin-card"
  >
    <div
      class="acct-signin__banner"
      aria-hidden="true"
    />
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

/** The signed-out menu's header card (frame 2.8): the banner strip, why to sign in, and the two ways in. */
@Component
export default class SignInCard extends Vue {}
</script>

<style lang="scss">
  .acct-signin__text {
    margin: 10px 14px 8px;
    color: var(--m3d-text);
    font-size: 13.5px;
  }

  .acct-signin__actions {
    display: flex;
    gap: 8px;
    padding: 0 14px 14px;

    > * {
      flex: 1;
    }
  }
</style>
