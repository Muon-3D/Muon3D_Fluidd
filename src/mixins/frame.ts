import { Component, Mixins, Watch } from 'vue-property-decorator'
import StateMixin from './state'
import type { WebcamConfig } from '@/store/webcams/types'
import { keepCamera, lastCamera } from '@/services/camera/tab'
import { slicerPresence } from '@/services/slicer-bridge/slicerUrl'
import { activeSlug, isForeignSlug } from '@/services/printer-pages'
import { pageOfRoute, scopedPath } from '@/router/printerPagePaths'
import { designFrame } from '@/services/suite/design-frame'
import { pageWaitsFor } from '@/router/printerSlugSource'
import { designLink, designTabEnabled } from '@/services/suite/design-link'
import { shownPrinterName } from '@/util/printer-name'
import {
  sectionOf,
  sectionPath,
  visiblePages,
  visibleSections,
  type Section,
  type SectionContext,
  type SectionPage
} from '@/router/printerSections'

/** What the rail, the header and the phone's tabs share: where you are and where you can go. */
@Component
export default class FrameMixin extends Mixins(StateMixin) {
  /** The camera the tab leads to: the one last looked at, else the first that is on. Null for none; undefined while the printer has not said. */
  get listedCamera (): string | null | undefined {
    if (isForeignSlug(this.$route?.params?.printer) || !this.$store.state.webcams?.listed) return undefined
    const [shown] = this.$store.getters['webcams/getVisibleWebcams'] as WebcamConfig[]
    const [first] = this.$store.getters['webcams/getEnabledWebcams'] as WebcamConfig[]
    const camera = shown ?? first
    return camera ? encodeURI(camera.uid) : null
  }

  @Watch('listedCamera', { immediate: true })
  onListedCamera (camera: string | null | undefined) {
    if (camera !== undefined) keepCamera(activeSlug(), camera)
  }

  get sectionContext (): SectionContext {
    if (isForeignSlug(this.$route.params.printer)) {
      return { slicer: false, camera: null, history: false, timelapse: false, diagnostics: false, foreign: true }
    }
    return {
      slicer: slicerPresence.state === 'present',
      design: designTabEnabled() && (this.printerFrame || slicerPresence.state === 'present'),
      camera: this.listedCamera === undefined ? lastCamera(activeSlug()) : this.listedCamera,
      history: this.$store.getters['server/componentSupport']('history') as boolean,
      timelapse: this.$store.getters['server/componentSupport']('timelapse') as boolean,
      diagnostics: this.$store.state.config.uiSettings.general.enableDiagnostics as boolean,
      bedMesh: !!this.$store.getters['mesh/getSupportsBedMesh'],
      foreign: isForeignSlug(this.$route.params.printer)
    }
  }

  /**
   * A page of one printer, which the rail and the E-STOP belong to. A page
   * that needs no printer to work (Slice) can still be drawn as the
   * printer's, with meta.frame 'printer'.
   */
  get printerFrame (): boolean {
    if (!this.$route.params.printer) return false
    return this.$route.meta?.frame === 'printer' || this.$route.meta?.printerIndependent !== true
  }

  /** Muon3D Design for this printer (KAN-13416), or null: switched off, or a printer of another make. */
  get designTo (): string | null {
    if (!designTabEnabled() || isForeignSlug(this.$route.params.printer)) return null
    if (pageWaitsFor(this.$route)) return designLink({ name: '' })
    const getters = this.$store.getters
    return designLink({
      name: shownPrinterName(getters['config/getDisplayName'] ?? ''),
      bed: getters['printer/getBedSize'],
      nozzle: getters['printer/getActiveExtruder']?.config?.nozzle_diameter
    })
  }

  get designExternal (): string | undefined {
    return designFrame.allowed ? undefined : this.designTo ?? undefined
  }

  /** The page without its printer: /boxwood-367a/history is /history. */
  get currentPage (): string {
    return pageOfRoute(this.$route)
  }

  get currentSection (): Section | undefined {
    return this.printerFrame ? sectionOf(this.currentPage) : undefined
  }

  get sections (): Section[] {
    return visibleSections(this.sectionContext)
  }

  sectionTo (section: Section): string {
    return scopedPath(sectionPath(section, this.sectionContext), this.sectionContext.foreign ? this.$route.params.printer : activeSlug())
  }

  pageTo (page: SectionPage): string {
    return scopedPath(page.path, this.sectionContext.foreign ? this.$route.params.printer : activeSlug())
  }

  pagesOf (section: Section): SectionPage[] {
    return visiblePages(section, this.sectionContext)
  }
}
