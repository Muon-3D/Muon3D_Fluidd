<template>
  <div
    v-if="shown.length"
    class="upload-progress"
    data-tid="upload-progress"
  >
    <div
      v-for="file in shown"
      :key="file.filepath"
      class="upload-progress__row"
      data-tid="upload-progress-row"
    >
      <div class="upload-progress__text">
        <span class="upload-progress__name">{{ file.filepath }}</span>
        <span
          class="upload-progress__state"
          data-tid="upload-progress-state"
        >{{ stateOf(file) }}</span>
      </div>
      <v-progress-linear
        v-if="file.percent === 100 && !file.complete"
        indeterminate
        color="primary"
        aria-label="Upload progress"
      />
      <v-progress-linear
        v-else
        :value="file.percent"
        color="primary"
        aria-label="Upload progress"
        :aria-valuenow="file.percent"
        data-tid="upload-progress-bar"
      />
      <button
        type="button"
        class="upload-progress__cancel"
        :aria-label="`Cancel upload of ${file.filepath}`"
        data-tid="upload-progress-cancel"
        @click="cancel(file)"
      >
        Cancel
      </button>
    </div>
  </div>
</template>

<script lang="ts">
import Vue from 'vue'
import { Component } from 'vue-property-decorator'
import type { FilesUpload } from '@/store/files/types'
import { uploadDialogs } from './uploadProgressState'

/**
 * The files being uploaded, on whatever page the person is on: the Upload
 * button on Jobs and a file dropped anywhere both end up here. Over Muon3D the
 * body goes in one piece, so the bar sits at 0% and then fills as the printer
 * takes the file; the printer's answer is the success or failure toast.
 */
@Component({})
export default class UploadProgress extends Vue {
  get shown (): FilesUpload[] {
    if (uploadDialogs.open > 0) return []
    return (this.$store.state.files.uploads as FilesUpload[]).filter(f => !f.cancelled)
  }

  stateOf (file: FilesUpload): string {
    if (file.percent === 100 && !file.complete) return 'Sent, waiting for the printer'
    const size = this.$filters.getReadableFileSizeString(file.size)
    return file.loaded > 0
      ? `${file.percent}% of ${size}`
      : `Sending ${size}`
  }

  cancel (file: FilesUpload) {
    this.$store.dispatch('files/updateFileUpload', { filepath: file.filepath, cancelled: true })
    file.abortController?.abort()
  }
}
</script>

<style lang="scss" scoped>
  .upload-progress {
    position: fixed;
    left: 50%;
    bottom: calc(env(safe-area-inset-bottom, 0px) + 84px);
    transform: translateX(-50%);
    z-index: 30;
    width: min(420px, calc(100vw - 32px));
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .upload-progress__row {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
    column-gap: 12px;
    row-gap: 6px;
    padding: 10px 14px;
    border-radius: 14px;
    background: var(--v-surface-base, #1f1f23);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
    font-size: 14px;
  }

  .upload-progress__text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .upload-progress__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }

  .upload-progress__state {
    opacity: 0.75;
    font-size: 12px;
  }

  .upload-progress__row > .v-progress-linear {
    grid-column: 1 / -1;
    grid-row: 2;
  }

  .upload-progress__cancel {
    grid-column: 2;
    grid-row: 1;
    min-height: 44px;
    min-width: 44px;
    padding: 0 8px;
    font-weight: 600;
    color: inherit;
  }
</style>
