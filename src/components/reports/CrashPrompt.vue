<template>
  <div
    v-if="event"
    class="crash-prompt"
    role="dialog"
    aria-modal="false"
    aria-labelledby="crash-prompt-title"
    aria-describedby="crash-prompt-body"
    data-tid="crash-prompt"
  >
    <h2
      id="crash-prompt-title"
      class="crash-prompt__title"
    >
      Send this report?
    </h2>
    <p
      id="crash-prompt-body"
      class="crash-prompt__body"
    >
      Control hit an error. Send the error, Control version, browser, operating system and channel to Muon3D?
    </p>
    <div class="crash-prompt__actions">
      <button
        type="button"
        class="cbtn cbtn--sm"
        data-tid="crash-prompt-dismiss"
        @click="answer(false)"
      >
        Not now
      </button>
      <button
        type="button"
        class="cbtn cbtn--primary cbtn--sm"
        data-tid="crash-prompt-send"
        @click="answer(true)"
      >
        Send
      </button>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import { answerCrashPrompt, crashPrompt, type CrashEvent } from '@/services/reports/auto'

/**
 * A small prompt, per crash, when automatic crash reports are off: not modal and it never takes focus. "Send" posts that
 * one minimal crash event; "Not now" sends nothing.
 */
@Component({})
export default class CrashPrompt extends Vue {
  get event (): CrashEvent | undefined {
    return crashPrompt.queue[0]
  }

  answer (send: boolean) {
    answerCrashPrompt(send)
  }
}
</script>

<style lang="scss" scoped>
.crash-prompt {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 100;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(340px, calc(100vw - 32px));
  padding: 16px 18px;
  border-radius: 22px;
  background: var(--m3d-surface);
  box-shadow: var(--m3d-shadow-float);
  color: var(--m3d-text);

  &__title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }

  &__body {
    margin: 0;
    color: var(--m3d-text-muted);
    font-size: 13.5px;
    line-height: 1.45;
  }

  &__actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 4px;
  }
}
</style>
