import Vue from 'vue'
import { canStop, confirmViewerStop, stopAccess, stopGeneration } from '@/services/recovery/viewer-stop'
import { SocketActions } from '@/api/socketActions'
import { Component } from 'vue-property-decorator'

@Component
export default class StateMixin extends Vue {
  get authenticated (): boolean {
    return this.$store.getters['auth/getAuthenticated'] as boolean
  }

  get socketConnected (): boolean {
    return this.$store.getters['socket/getConnectionState'] as boolean
  }

  get apiConnected (): boolean {
    return this.$store.getters['socket/getApiConnected'] as boolean
  }

  get socketConnecting (): boolean {
    return this.$store.getters['socket/getConnectingState'] as boolean
  }

  get klippyReady (): boolean {
    return this.$store.getters['printer/getKlippyReady'] as boolean
  }

  get klippyConnected (): boolean {
    return this.$store.getters['printer/getKlippyConnected'] as boolean
  }

  get hasWarnings (): boolean {
    return this.$store.getters['printer/getHasWarnings'] as boolean
  }

  get klippyState (): string {
    return this.$store.getters['printer/getKlippyState'] as string
  }

  get klippyStateMessage (): string {
    return this.$store.getters['printer/getKlippyStateMessage'] as string
  }

  // Return the printer state
  get printerState (): string {
    return this.$store.getters['printer/getPrinterState'] as string
  }

  // Returns a boolean indicating if the printer is busy.
  get printerBusy () {
    const printerState = this.printerState.toLowerCase()

    return (
      printerState === 'printing' ||
      printerState === 'paused' ||
      printerState === 'busy'
    )
  }

  /**
   * The printer is busy with something that is not a print (homing, a macro,
   * a move): idle_timeout says Printing but print_stats does not (KAN-9227).
   * Busy is its own state: it is never "printing", and print-only controls
   * stay hidden for it.
   */
  get printerBusyOnly (): boolean {
    return this.printerState.toLowerCase() === 'busy'
  }

  /** A real print is running or paused (not just busy). */
  get printerJobRunning (): boolean {
    return this.printerPrinting || this.printerPaused
  }

  // Returns a boolean indicating if the printer is paused.
  get printerPaused (): boolean {
    return this.printerState.toLowerCase() === 'paused'
  }

  /**
   * Returns a boolean indicating of the printer is printing.
   * (versus busy in some other way...)
   */
  get printerPrinting (): boolean {
    return this.printerState.toLowerCase() === 'printing'
  }

  /**
   * Indicates if we have a valid wait(s).
   * Supports a single string or a list of.
   */
  hasWait (wait: string | string[]): boolean {
    return this.$store.getters['wait/hasWait'](wait) as boolean
  }

  /**
   * Indicates if we have any waits.
   */
  get hasWaits (): boolean {
    return this.$store.getters['wait/hasWaits'] as boolean
  }

  /**
   * Indicates if we have any waits prefixed by.
   */
  hasWaitsBy (prefix: string): boolean {
    return this.$store.getters['wait/hasWaitsBy'](prefix) as boolean
  }

  /**
   * Send a gcode script.
   */
  sendGcode (gcode: string, wait?: string, handMove = false) {
    if (handMove) SocketActions.printerGcodeScript(gcode, wait, true)
    else SocketActions.printerGcodeScript(gcode, wait)
    this.addConsoleEntry(gcode)
  }

  moveScript (movementGcode: string, rate: number, absolute = false): string {
    return `SAVE_GCODE_STATE NAME=_ui_movement
G9${absolute ? 0 : 1}
G1 ${movementGcode} F${rate * 60}
RESTORE_GCODE_STATE NAME=_ui_movement`
  }

  sendMoveGcode (movementGcode: string, rate: number, absolute = false, wait?: string) {
    this.sendGcode(this.moveScript(movementGcode, rate, absolute), wait)
  }

  sendExtrudeGcode (amount: number, rate: number, wait?: string) {
    const gcode = `SAVE_GCODE_STATE NAME=_ui_retract
M83
G1 E${amount} F${rate * 60}
RESTORE_GCODE_STATE NAME=_ui_retract`

    this.sendGcode(gcode, wait)
  }

  addConsoleEntry (message: string) {
    this.$store.dispatch('console/onAddConsoleEntry', { message, type: 'command' })
  }

  get mayStop (): boolean {
    return canStop(stopAccess.viewer, stopAccess.allowed)
  }

  async emergencyStop () {
    if (!this.mayStop) return
    const generation = stopGeneration()
    const confirmOnEstop = this.$store.state.config.uiSettings.general.confirmOnEstop

    const result = (
      !confirmOnEstop ||
      await this.$confirm(
        'Everything stops at once: the print, the heaters and the motors. The printer then has to restart before it can do anything else.',
        { title: 'Stop the printer now?', buttonTrueText: 'Stop now', buttonFalseText: 'Keep going', danger: true }
      )
    )

    if (result && this.mayStop && generation === stopGeneration()) {
      if (stopAccess.viewer && (!(await confirmViewerStop()) || !stopAccess.allowed)) return
      SocketActions.printerEmergencyStop()
    }
  }

  async cancelPrint () {
    const result = await this.$confirm(
      "The print stops and can't be picked up again. What has printed stays on the plate: take it off before the next print.",
      { title: 'Cancel this print?', buttonTrueText: 'Cancel the print', buttonFalseText: 'Keep printing', danger: true }
    )

    if (result) {
      SocketActions.printerPrintCancel()
      this.addConsoleEntry('CANCEL_PRINT')
    }
  }

  pausePrint () {
    SocketActions.printerPrintPause()
    this.addConsoleEntry('PAUSE')
  }

  resumePrint () {
    SocketActions.printerPrintResume()
    this.addConsoleEntry('RESUME')
  }

  homeAll () {
    this.sendGcode('G28', this.$waits.onHomeAll)
  }
}
