import { shallowMount } from '@vue/test-utils'
import HeaderStop from '../HeaderStop.vue'
import AppBar from '../AppBar.vue'

/** The top bar of one printer's page, as AppBarTopBar.spec.ts draws it: for whether its stop is there (KAN-15084). */
export function bar (route = { name: 'Overview', path: '/hazel-1234', params: { printer: 'hazel-1234' } }) {
  return shallowMount(AppBar, {
    computed: {
      phone: () => false,
      printerFrame: () => true,
      sectionContext: () => ({ foreign: false }),
      authenticated: () => true,
      socketConnected: () => true,
      klippyReady: () => true,
      showUploadAndPrint: () => true,
      enableKeyboardShortcuts: () => true,
      topNavPowerToggle: () => null,
      inLayout: () => false,
      printerPrinting: () => false,
      printerPaused: () => false,
      uploadTooltip: () => '',
      gcodeAccept: () => '',
      places: () => [],
      placeName: () => 'Printers',
      onLibrary: () => false,
      onHome: () => false
    },
    mocks: {
      $store: { state: { config: { uiSettings: { general: {} } } }, getters: { 'config/getHostConfig': { hosted: false } } },
      $route: route,
      $globals: { HEADER_HEIGHT: 64, HEADER_HEIGHT_PHONE: 56 },
      $tc: (key: string) => key,
      $t: (key: string) => key,
      $vuetify: { breakpoint: { mdAndUp: true } }
    },
    stubs: {
      HeaderStop,
      CloudSuiteSelector: { template: '<button data-tid="suite-selector" />' },
      'v-app-bar': { template: '<header><slot /></header>' },
      'v-tooltip': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /></div>' }
    }
  })
}

export const hasStop = (w: ReturnType<typeof bar>): boolean => w.find('[data-tid="header-stop"]').exists()
