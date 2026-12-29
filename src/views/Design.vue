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
import { Component, Inject, Mixins, Watch } from 'vue-property-decorator'
import FrameMixin from '@/mixins/frame'
import { DESIGN_URL } from '@/services/suite/design-link'
import { designFrame, probeDesign } from '@/services/suite/design-frame'
import { designWork, readDesignMessage, toDesign } from '@/services/suite/design-bridge'
import { designPartOf, holdModels } from '@/services/slicer-bridge/handover'
import { EventBus } from '@/eventBus'

// A cross-origin frame fires load even on refusal. Only Design itself can
// confirm it has rendered. Keep a usable link until then, including on timeout.
@Component
export default class Design extends Mixins(FrameMixin) {
  ready = false
  readonly work = designWork
  @Inject({ default: undefined }) readonly pageKey?: PageKey
  releaseKey?: () => void
  src = ''
  timer?: number
  closed = false

  async mounted () {
    await probeDesign()
    if (this.closed || !designFrame.allowed || !this.designTo) return
    window.addEventListener('message', this.onReady)
    window.addEventListener('message', this.onDesign)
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
    this.sendTheme()
    this.sendPrinter()
    // The design that was on screen before the page was left, or the one asked for from Slice.
    designWork.open ??= designWork.part
    this.sendOpen()
  }

  // A method, not a getter: a getter here is cached, and a frame's window is not something Vue can watch.
  frameWindow () {
    return (this.$refs.frame as HTMLIFrameElement | undefined)?.contentWindow
  }

  onDesign (event: MessageEvent) {
    const message = readDesignMessage(event, this.frameWindow())
    if (!message || !this.ready) return
    if (message.type === 'state') {
      designWork.part = message.part
      designWork.unsaved = message.unsaved
      return
    }
    // Only from the page the person is looking at: a hidden frame takes them nowhere.
    if (this.$route.name !== 'Design') return
    let problem: string | null
    if (message.type === 'refused') {
      problem = message.message
    } else {
      const file = new File([message.bytes], message.name)
      designPartOf.set(file, message.part)
      problem = holdModels([file])
    }
    toDesign(this.frameWindow()!, 'taken', problem ? { ok: false, message: problem } : { ok: true })
    if (problem || message.type !== 'part') return
    designWork.sliced = { part: message.part, name: message.name }
    this.$router.push(`/${this.$route.params.printer}/slice`)
      .then(() => this.$nextTick(() => EventBus.bus.$emit('models-held')))
      .catch(() => {})
  }

  @Watch('$vuetify.theme.dark')
  sendTheme () {
    if (this.ready && this.frameWindow()) toDesign(this.frameWindow()!, 'theme', { theme: this.$vuetify?.theme?.dark ? 'dark' : 'light' })
  }

  /** The same words as after the '#' of the link: the name, the bed and the nozzle, never an address. */
  @Watch('designTo')
  sendPrinter () {
    const facts = this.designTo?.split('#')[1]
    if (this.ready && this.frameWindow()) toDesign(this.frameWindow()!, 'printer', { facts: facts ? `#${facts}` : '#' })
  }

  @Watch('work.open')
  sendOpen () {
    if (!this.ready || !this.frameWindow() || !designWork.open) return
    toDesign(this.frameWindow()!, 'open', { part: designWork.open })
    designWork.open = null
  }

  finish () {
    window.clearTimeout(this.timer)
    window.removeEventListener('message', this.onReady)
  }

  beforeDestroy () {
    this.releaseKey?.()
    this.closed = true
    this.finish()
    window.removeEventListener('message', this.onDesign)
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
