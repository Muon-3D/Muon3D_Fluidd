<template>
  <div class="message-stack">
    <div class="message-stack__items">
      <slot name="first" />
      <div class="message-stack__more">
        <slot />
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import Vue from 'vue'
import { fitMessages } from './message-space'

export default Vue.extend({
  mounted () {
    this.$once('hook:beforeDestroy', fitMessages(this.$el as HTMLElement))
  }
})
</script>

<style lang="scss">
  .message-stack {
    position: fixed;
    z-index: 10000; // The open menus with a stop stand at 10001.
    bottom: calc(8px + max(var(--covered, 0px), env(safe-area-inset-bottom, 0px)));
    pointer-events: none;
    --room: calc(100dvh - var(--muon-bar-height));
    --lift: min(var(--reload-lift, 0px), max(0px, calc(var(--room) - 200px)));
    padding-bottom: var(--lift);
    // Allow the last card to fit between the bar and the messages where possible.
    --above-card: max(160px, calc(var(--room) - var(--card-height, 0px) - 24px));
    --limit: min(var(--dialog-limit, var(--room)), var(--above-card), calc(var(--room) * 0.6), calc(var(--room) - var(--lift) - 40px));
    --notice-limit: var(--limit);
  }

  .message-stack__items,
  .message-stack__more {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    max-height: var(--limit);
  }

  .message-stack__more {
    width: fit-content;
    max-width: 100%;
    min-height: 0;
    overflow-y: auto;
    overflow-anchor: none;
    // Leave the edge of each message inside the scroll area.
    padding: 2px;
    pointer-events: auto;

    > * { flex: none; }
    [data-tid="needs-refresh"] { order: 1; }

    &:not(:has(.m3-toast, .upload-progress, .v-snack--active, .late-opening)) {
      display: none;
    }

    .v-snack:not(.v-snack--absolute) {
      position: static;
      height: auto;
      min-width: 0;

      &:not(.v-snack--active) { display: none; }
    }

    .v-snack__wrapper {
      margin: 0;
      min-width: 0;
      max-width: 100%;
      overflow-wrap: anywhere;
      flex-wrap: wrap;
    }
  }

  .message-stack .stop-notice {
    pointer-events: auto;
  }

  .message-stack:has(.m3-toast, .upload-progress, .v-snack--active, .late-opening) {
    --notice-limit: max(min(100px, var(--limit)), calc(var(--limit) - 68px));
  }

  // Leave room for an input and its actions when the keyboard is open.
  body:has(.v-dialog--active, .sshare, .sacct, .lpp, .overview__sheet) .message-stack {
    --dialog-limit: max(128px, calc(var(--room) - 200px));
  }

  html.has-control-messages {
    scroll-padding-bottom: var(--message-space);

    .muon-shell > .v-application--wrap {
      margin-bottom: var(--message-space);
    }

    // Leave space for the stack even for dialogs attached to the app root.
    .v-dialog__content,
    body .v-dialog__content .v-dialog--fullscreen,
    :is(.sshare, .sacct, .lpp, .overview__sheet, .mlook, .dialog-backdrop, .admin-dialog-backdrop) {
      top: var(--message-top) !important;
      bottom: var(--message-space) !important;
      height: auto !important;
      overflow-y: auto;
    }

    .v-dialog__content { transition-property: z-index; }
    .v-dialog--fullscreen { transition-property: opacity, transform; }
    .v-dialog__content .v-dialog.command-bar__dialog:not(.v-dialog--fullscreen) {
      margin-top: 0;
      max-height: 100%;
      overflow-y: auto;
    }

    .v-bottom-sheet {
      max-height: 100% !important;
      overflow-y: auto;
    }

    @media (max-width: 599px) {
      .ot__pop {
        bottom: var(--message-space);
        max-height: calc(100% - var(--message-space) - var(--message-top));
      }
    }
  }
</style>
