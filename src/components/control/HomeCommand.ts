import { Component, Mixins, Watch } from 'vue-property-decorator'
import type { CreateElement, VNode } from 'vue'
import ControlMixin from '@/mixins/control'
import { EventBus } from '@/eventBus'
import { isHeld } from '@/services/control/hand-queue'
import { pressExpired } from '@/services/setup-anim/readiness'

/**
 * Home all asked for away from the controls: Shift+H and the command bar (KAN-13113). It draws nothing. It presses
 * Control's own home(), so one set of checks holds everywhere, and says in the page's message why a press did not go.
 */
@Component
export default class HomeCommand extends Mixins(ControlMixin) {
  /** The press waits for the last move to land (holdMove). */
  waiting = false

  created () {
    EventBus.bus.$on('home-all', this.press)
  }

  beforeDestroy () {
    EventBus.bus.$off('home-all', this.press)
  }

  press (expired = pressExpired()) {
    const why = this.controlLock ||
      (this.printerState === 'loading' ? 'Wait for the printer status.' : '') ||
      (this.printerPaused ? 'Not while a print is paused.' : this.moveLockReason)
    if (why) {
      this.refuseMove(why)
      return
    }
    this.home('', expired)
    this.waiting = isHeld()
  }

  /** Klipper's own refusal is a message here too: there may be no controls on this page to show it beside. */
  sendHandGcode (gcode: string, wait?: string) {
    this.waiting = false
    this.sendGcode(gcode, wait)
  }

  /** A press that waited and was then dropped. */
  @Watch('moveNotice')
  onMoveNotice (notice: string) {
    if (!notice || !this.waiting) return
    this.waiting = false
    this.refuseMove(notice)
  }

  render (h: CreateElement): VNode {
    return h()
  }
}
