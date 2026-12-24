import { Component, Mixins } from 'vue-property-decorator'
import StateMixin from '@/mixins/state'
import { isActiveSlug, isForeignSlug } from '@/services/printer-pages'

/** What the route line says when nothing is carrying the page. */
export const NOT_CONNECTED = 'Not connected'

/**
 * The route line (the rail, the page header, Wi-Fi, System, People) follows the
 * connection as it is now: the word "Connected" is only for a page that has a
 * live socket to the printer it shows. A saved choice or the last printer's
 * answer never says it for a printer that is down or is not the one open.
 */
@Component
export default class RouteLiveMixin extends Mixins(StateMixin) {
  /** The address in the page names a printer this page is not on (unknown, or opening). */
  get onOtherPrinter (): boolean {
    const slug = this.$route?.params?.printer
    return !!slug && !isForeignSlug(slug) && !isActiveSlug(slug)
  }

  /** `label` while the connection is up; "Not connected" when it is down or is another printer's. A route through Muon3D keeps its own, more exact words while this printer is open. */
  shownRoute (label: string, remote: boolean): string {
    if (this.onOtherPrinter) return NOT_CONNECTED
    return remote || this.socketConnected ? label : NOT_CONNECTED
  }
}
