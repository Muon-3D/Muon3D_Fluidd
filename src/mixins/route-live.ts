import { Component, Mixins } from 'vue-property-decorator'
import StateMixin from '@/mixins/state'

/** What the route line says when nothing is carrying the page. */
export const NOT_CONNECTED = 'Not connected'

/**
 * The route line (the rail, the page header, Wi-Fi, System, People) follows the
 * connection as it is now: "Connected locally" is only said while the socket to
 * the printer is up.
 */
@Component
export default class RouteLiveMixin extends Mixins(StateMixin) {
  /** `label` while the connection is up; "Not connected" when a direct route has no socket. A route through Muon3D keeps its own, more exact words. */
  shownRoute (label: string, remote: boolean): string {
    return remote || this.socketConnected ? label : NOT_CONNECTED
  }
}
