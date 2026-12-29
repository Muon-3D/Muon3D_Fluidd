<template>
  <div class="design-page">
    <a
      v-if="!ready && designTo"
      :href="designTo"
      target="_blank"
      rel="noopener noreferrer"
      data-tid="open-design"
    >Open Design in a new tab</a>
    <iframe
      v-if="src"
      v-show="ready"
      ref="frame"
      :src="src"
      title="Design"
      sandbox="allow-scripts allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox"
      allow="fullscreen 'none'"
      referrerpolicy="no-referrer"
    />
  </div>
</template>

<script lang="ts">
import { listenForFrameKey, type PageKey } from '@/services/suite/frame-key'
import { Component, Inject, Mixins } from 'vue-property-decorator'
import FrameMixin from '@/mixins/frame'
import { DESIGN_URL } from '@/services/suite/design-link'
import { designFrame, probeDesign } from '@/services/suite/design-frame'

// A cross-origin frame fires load even on refusal. Only Design itself can
// confirm it has rendered. Keep a usable link until then, including on timeout.
@Component
export default class Design extends Mixins(FrameMixin) {
  ready = false
  @Inject({ default: undefined }) readonly pageKey?: PageKey
  releaseKey?: () => void
  src = ''
  timer?: number
  closed = false

  async mounted () {
    await probeDesign()
    if (this.closed || !designFrame.allowed || !this.designTo) return
    window.addEventListener('message', this.onReady)
    // Keep the document alive when the printer changes or its settings arrive.
    this.src = this.designTo
    this.timer = window.setTimeout(() => {
      this.finish()
      this.src = ''
      designFrame.allowed = false
    }, 8000)
  }

  onReady (event: MessageEvent) {
    const frame = this.$refs.frame as HTMLIFrameElement | undefined
    if (event.origin !== new URL(DESIGN_URL).origin || !frame?.contentWindow ||
        event.source !== frame.contentWindow || event.data !== 'muon3d-design-ready') return
    this.ready = true
    window.clearTimeout(this.timer)
    this.releaseKey?.()
    this.releaseKey = listenForFrameKey(this.pageKey, frame, event.origin)
  }

  finish () {
    window.clearTimeout(this.timer)
    window.removeEventListener('message', this.onReady)
  }

  beforeDestroy () {
    this.releaseKey?.()
    this.closed = true
    this.finish()
  }
}
</script>

<style scoped>
.design-page {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr);
}
.design-page a { place-self: center; }
.design-page iframe { width: 100%; height: 100%; border: 0; }
</style>
