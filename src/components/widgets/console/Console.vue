<template>
  <div class="console">
    <console-command
      v-if="!readonly && flipLayout"
      v-model="currentCommand"
      :disabled="!klippyConnected"
      :autofocus="fullscreen"
      @send="sendCommand"
    />
    <p
      v-if="!readonly && flipLayout && commandRefusal"
      role="alert"
      class="console-refusal"
      data-tid="console-widget-refusal"
    >
      {{ commandRefusal }}
    </p>
    <v-card
      ref="console-wrapper"
      flat
      class="console-wrapper"
      :class="`console-wrapper--${textSize}`"
    >
      <DynamicScroller
        ref="scroller"
        :items="flipLayout ? [...shown].reverse() : shown"
        :min-item-size="24"
        class="console-scroller"
        :class="{
          'console-scroller-fullscreen': fullscreen
        }"
        key-field="id"
        :buffer="600"
        @resize="scrollToLatest()"
      >
        <template #default="{ item, index, active }">
          <DynamicScrollerItem
            :item="item"
            :active="active"
            :size-dependencies="[
              item.message,
            ]"
            :data-index="index"
          >
            <console-item
              :key="item.id"
              :value="item"
              class="console-item"
              @click="handleEntryClick"
            />
          </DynamicScrollerItem>
        </template>
      </DynamicScroller>
    </v-card>
    <console-command
      v-if="!readonly && !flipLayout"
      v-model="currentCommand"
      :disabled="!klippyConnected"
      :autofocus="fullscreen"
      @send="sendCommand"
    />
    <p
      v-if="!readonly && !flipLayout && commandRefusal"
      role="alert"
      class="console-refusal"
      data-tid="console-widget-refusal"
    >
      {{ commandRefusal }}
    </p>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Mixins, Watch, Ref, PropSync } from 'vue-property-decorator'
import TypedCommandsMixin from '@/mixins/typed-commands'
import ConsoleCommand from './ConsoleCommand.vue'
import ConsoleItem from './ConsoleItem.vue'
import { sendScript } from '@/services/print-start/send-script'
import { typedIsStop, typedStartsPrint } from '@/services/print-start/typed'
import { Globals } from '@/globals'
import type { DinamicScroller } from 'vue-virtual-scroller'
import { DynamicScroller, DynamicScrollerItem } from '@/util/list-scroller'
import type { ConsoleEntry } from '@/store/console/types'
import type { UpdateResponse } from '@/store/version/types'

@Component({
  components: {
    ConsoleCommand,
    ConsoleItem,
    DynamicScroller,
    DynamicScrollerItem
  }
})
export default class Console extends Mixins(TypedCommandsMixin) {
  @Prop({ type: [Array<ConsoleEntry>, Array<UpdateResponse>], default: () => [] })
  readonly items!: ConsoleEntry[] | UpdateResponse[]

  @Prop({ type: Boolean })
  readonly fullscreen?: boolean

  @Prop({ type: Boolean })
  readonly readonly?: boolean

  @PropSync('scrollingPaused', { type: Boolean })
    scrollingPausedModel?: boolean

  @Ref('scroller')
  readonly dynamicScroller!: DinamicScroller

  _pauseScroll = false

  get currentCommand () {
    return this.$store.state.console.consoleCommand
  }

  set currentCommand (val: string) {
    this.$store.commit('console/setConsoleCommand', val)
  }

  /** Settings › Console: the text size, and how many lines to keep. The update dialog's output keeps its own. */
  get textSize (): string {
    return this.readonly ? 'md' : this.$store.state.config.uiSettings.console?.textSize ?? 'md'
  }

  get shown (): ConsoleEntry[] | UpdateResponse[] {
    if (this.readonly) return this.items
    const kept = this.$store.state.config.uiSettings.console?.linesKept ?? Globals.CONSOLE_HISTORY_RETENTION
    return this.items.slice(-kept) as ConsoleEntry[] | UpdateResponse[]
  }

  get flipLayout (): boolean {
    return this.$store.state.config.uiSettings.general.flipConsoleLayout
  }

  set flipLayout (_) {
    this.scrollToLatest(true)
  }

  mounted () {
    this.dynamicScroller.$el.addEventListener('scroll', this.onScroll)
  }

  beforeDestroy () {
    this.dynamicScroller.$el.removeEventListener('scroll', this.onScroll)
  }

  @Watch('items', { immediate: true })
  onItemsChange (_: unknown, oldItems: unknown[]) {
    if (this.dynamicScroller) {
      const el = this.dynamicScroller.$el

      if (this.flipLayout && (this._pauseScroll || !this.$store.state.console.autoScroll)) {
        const { scrollHeight, clientHeight } = el

        if (scrollHeight > clientHeight) {
          this.$nextTick(() => {
            el.scrollTop += el.scrollHeight - scrollHeight
          })
        }
      } else {
        this.scrollToLatest(oldItems?.length === 0)
      }
    }
  }

  updateScrollingPaused () {
    this.$nextTick(() => {
      const { scrollTop, scrollHeight, clientHeight } = this.dynamicScroller.$el

      const pauseScroll = this.flipLayout ? scrollTop > 1 : scrollHeight - scrollTop - clientHeight > 1

      if (this._pauseScroll !== pauseScroll) {
        this._pauseScroll = pauseScroll
        this.scrollingPausedModel = pauseScroll
      }
    })
  }

  onScroll () {
    this.updateScrollingPaused()
  }

  scrollToLatest (force?: boolean) {
    if (this._pauseScroll && !force) return

    if (this.dynamicScroller) {
      if (
        this.$store.state.console.autoScroll ||
        this.readonly ||
        force
      ) {
        if (this.flipLayout) {
          this.dynamicScroller.scrollToItem(0)
        } else {
          this.dynamicScroller.scrollToBottom()
        }
      }

      if (force) {
        // The fixed/floating nature of the console may only change if the scroll is forced.
        this.updateScrollingPaused()
      }
    }
  }

  async sendCommand (command?: string) {
    if (command && command.length) {
      this.commandRefusal = ''
      // M112 is an emergency stop, not a line of G-code to queue.
      const how = { store: this.$store, echo: (line: string) => this.addConsoleEntry(line) }
      if (typedIsStop(command)) {
        sendScript(how, command, undefined)
      } else if (typedStartsPrint(command)) {
        // A typed start is checked against the printer first; the line stays in the box if it is not sent.
        if (!await sendScript(how, command).sent) return
      } else if (!await this.sendTypedGcode(command)) {
        // The same way as the Console page's line (KAN-15328): a restart leads to the System page's question, SAVE_CONFIG
        // asks, and a refusal is said under the box. The line stays.
        return
      }
      this.currentCommand = ''
    }
  }

  handleEntryClick (command: string) {
    this.currentCommand = command
  }
}
</script>

<style lang="scss" scoped>
  .console {
    position: relative;
    display: block;
  }

  .console-item {
    white-space: pre-wrap;
  }

  .console-refusal {
    margin: 6px 0 0;
    color: var(--m3d-text-muted);
    font-size: 13px;
  }

  .console-wrapper {
    font-family: var(--m3d-font-mono);
    font-size: 0.8125rem;
    line-height: 1.6;
    padding: 8px 16px;
  }

  .console-wrapper--sm { font-size: 11px; }
  .console-wrapper--lg { font-size: 14.5px; }

  .console-scroller {
    height: 300px;
  }
  .console-scroller-fullscreen {
    height: calc(100vh - 240px);
    height: calc(100svh - 240px);
  }

  .v-input {
    flex: 0 0 auto;
  }

  :deep(.vue-recycle-scroller__item-wrapper) {
    overflow: revert;
  }

</style>
