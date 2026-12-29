// A separate module lets Rollup keep the paths in icons/more.ts on their own pages.
import {
  mdiCheck,
  mdiWindowClose,
  mdiLock,
  mdiThermometerAlert,
  mdiInformationOutline,
  mdiBluetooth,
  mdiTrashCanOutline,
  mdiShieldAccountOutline,
  mdiHandBackRightOutline
} from '@mdi/js/mdi.js?frame'

/**
 * Global, static constants.
 */
export const Globals = Object.freeze({
  // APP_NAME is the client_name sent to Moonraker; do not change it for
  // branding. PRODUCT_NAME is what people see.
  APP_NAME: 'fluidd',
  PRODUCT_NAME: 'Muon3D',
  HEADER_HEIGHT: 64,
  HEADER_HEIGHT_PHONE: 56,
  RAIL_WIDTH: 232,
  RAIL_WIDTH_COMPACT: 76,
  CHART_FONT_FAMILY: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter Variable', 'Helvetica Neue', Arial, sans-serif",
  // Keep in step with --m3d-font-sans in src/scss/muon3d-glass.scss.
  CHART_FONT_FAMILY_GLASS: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter Variable', 'Helvetica Neue', Arial, sans-serif",
  DEFAULTS: {
    CAMERA_URL_STREAM: '/webcam/?action=stream',
    CAMERA_URL_SNAPSHOT: '/webcam/?action=snapshot'
  },
  NETWORK_REQUEST_TIMEOUT: 0,
  KLIPPY_RETRY_DELAY: 1500,
  SOCKET_RETRY_DELAY: 2000,
  SOCKET_PING_INTERVAL: 10000,
  /** No message for this long and the socket is replaced: Moonraker sends one every second. */
  SOCKET_DEAD_AFTER: 30000,
  /**
   * The same two clocks over Bluetooth (KAN-7616). The radio carries about 5 KiB/s, and the first load (file lists,
   * thumbnails, history) queues ahead of the socket's own messages for longer than a LAN stall ever lasts. Replacing
   * the socket at 30 s only asked for the whole load again, on the same busy radio.
   */
  SOCKET_PING_INTERVAL_BLUETOOTH: 20000,
  SOCKET_DEAD_AFTER_BLUETOOTH: 90000,
  CONSOLE_HISTORY_RETENTION: 1000, // total count
  CONSOLE_RECEIVE_PREFIX: '',
  CONSOLE_SEND_PREFIX: '$ ',
  CONSOLE_COMMAND_HISTORY: 20,
  CHART_HISTORY_RETENTION: 1200,
  JOB_HISTORY_LOAD: 50,
  KLIPPY_DISCONNECTED_REDIRECT: '/configuration',
  LOCAL_CARDSTATE_STORAGE_KEY: 'cardState', // collapsed or not
  LOCAL_CARDLAYOUT_STORAGE_KEY: 'cardLayout2', // Specific layout / enabled / disabled
  LOCAL_INSTANCES_STORAGE_KEY: 'appInstances',
  KLIPPER_MIN_VERSION: 'v0.11.0-257',
  MOONRAKER_MIN_VERSION: 'v0.8.0-309',
  MOONRAKER_DB: {
    fluidd: {
      NAMESPACE: 'fluidd',
      ROOTS: {
        uiSettings: { name: 'uiSettings', dispatch: 'config/initUiSettings' },
        macros: { name: 'macros', dispatch: 'macros/initMacros' },
        console: { name: 'console', dispatch: 'console/initConsole' },
        charts: { name: 'charts', dispatch: 'charts/initCharts' },
        cameras: { name: 'cameras', dispatch: 'webcams/initLegacyCameras', migrate_only: true },
        webcams: { name: 'webcams', dispatch: 'webcams/initWebcams' },
        layout: { name: 'layout', dispatch: 'layout/initLayout' }
      }
    },
    webcams: {
      NAMESPACE: 'webcams',
      ROOTS: []
    }
  },
  MOONRAKER_COMPONENTS: {
    auth: { name: 'authorization', dispatch: 'auth/init' },
    power: { name: 'power', dispatch: 'power/init' },
    // Before update_manager, so the level is asked for first. The answers can
    // still arrive in either order, which is why socket/onSocketError does not
    // toast a background update-status refusal.
    protection: { name: 'muon_protection', dispatch: 'protection/init' },
    updateManager: { name: 'update_manager', dispatch: 'version/init' },
    history: { name: 'history', dispatch: 'history/init' },
    timelapse: { name: 'timelapse', dispatch: 'timelapse/init' },
    announcements: { name: 'announcements', dispatch: 'announcements/init' },
    webcams: { name: 'webcam', dispatch: 'webcams/init' },
    jobQueue: { name: 'job_queue', dispatch: 'jobQueue/init' },
    spoolman: { name: 'spoolman', dispatch: 'spoolman/init' },
    sensors: { name: 'sensor', dispatch: 'sensors/init' }
  },
  // Ordered by weight.
  CONFIG_SERVICE_MAP: [
    { filename: 'moonraker.conf', service: 'moonraker', link: 'https://moonraker.readthedocs.io/en/latest/configuration/' },
    { filename: 'webcam.txt', service: 'webcamd' },
    { filename: 'crowsnest.conf', service: 'crowsnest', link: 'https://crowsnest.mainsail.xyz/configuration/sample-config' },
    { filename: 'klipperscreen.conf', service: 'KlipperScreen', link: 'https://klipperscreen.readthedocs.io/en/latest/' },
    { filename: 'sonar.conf', service: 'sonar', link: 'https://github.com/mainsail-crew/sonar' },
    { filename: 'mooncord-webcam.json', service: 'webcamd', link: 'https://github.com/eliteSchwein/mooncord' },
    { prefix: 'mooncord', service: 'MoonCord', link: 'https://github.com/eliteSchwein/mooncord' },
    { filename: 'telegram.conf', service: 'moonraker-telegram-bot', link: 'https://github.com/nlef/moonraker-telegram-bot/wiki/Sample-config' },
    { suffix: '.cfg', service: 'klipper', link: '{klipperDomain}/Config_Reference.html' }
  ],
  SUPPORTED_SERVICES: {
    klipper: {
      klipper: {
        domain: 'https://www.klipper3d.org'
      },
      'danger-klipper': {
        domain: 'https://dangerklipper.io'
      }
    }
  },
  FILE_DATA_TRANSFER_TYPES: {
    files: 'x-fluidd-files',
    jobs: 'x-fluidd-jobs'
  },
  FILTERED_FOLDER_NAMES: ['.git'],
  FILTERED_FILES_PREFIX: ['.thumbs', 'thumbs'],
  FILTERED_FILES_EXTENSION: ['.ignoreme'],
  // Muon3D's own documentation. It has no pages yet, so every link goes to
  // its root until the pages exist.
  DOCS_ROOT: 'https://muon3d.com/docs',
  DOCS_REQUIRED_CONFIGURATION: 'https://muon3d.com/docs',
  DOCS_MULTIPLE_INSTANCES: 'https://muon3d.com/docs',
  DOCS_MOONRAKER_COMPONENTS: 'https://muon3d.com/docs',
  DOCS_AUTH_LOST_PASSWORD: 'https://muon3d.com/docs',
  DOCS_AUTH: 'https://muon3d.com/docs',
  GITHUB_REPO: 'https://github.com/fluidd-core/fluidd'
})

/**
 * The Material icons of the frame and the list of printers. Most icons are line icons (util/glass-icons.ts), and the rest
 * of the Material ones come with the pages that use them: icons/more.ts.
 */
export const Icons = Object.freeze({
  check: mdiCheck,
  cancel: mdiWindowClose,
  lock: mdiLock,
  tempError: mdiThermometerAlert,
  infoOutline: mdiInformationOutline,
  bluetooth: mdiBluetooth,
  printerRemove: mdiTrashCanOutline,
  printerAccess: mdiShieldAccountOutline,
  printerAsk: mdiHandBackRightOutline
})

export const Waits = Object.freeze({
  onServiceRestart: 'onServiceRestart',
  onServiceStop: 'onServiceStop',
  onServiceStart: 'onServiceStart',
  onDevicePowerToggle: 'onDevicePowerToggle',
  onHomeAll: 'onHomeAll',
  onHomeXY: 'onHomeXY',
  onHomeX: 'onHomeX',
  onHomeY: 'onHomeY',
  onHomeZ: 'onHomeZ',
  onQGL: 'onQGL',
  onZTilt: 'onZTilt',
  onBedTiltCalibrate: 'onBedTiltCalibrate',
  onDeltaCalibrate: 'onDeltaCalibrate',
  onPrintPause: 'onPrintPause',
  onPrintCancel: 'onPrintCancel',
  onPrintResume: 'onPrintResume',
  onMacro: 'onMacro',
  onSetSpeed: 'onSetSpeed',
  onSetFlow: 'onSetFlow',
  onSetPressureAdvance: 'onSetPressureAdvance',
  onSetFanSpeed: 'onSetFanSpeed',
  onSetOutputPin: 'onSetOutputPin',
  onZAdjust: 'onZAdjust',
  onZApply: 'onZApply',
  onSaveConfig: 'onSaveConfig',
  onRetract: 'onRetract',
  onExtrude: 'onExtrude',
  onMeshCalibrate: 'onMeshCalibrate',
  onShaperCalibrate: 'onShaperCalibrate',
  onPidCalibrate: 'onPidCalibrate',
  onKlipperRestart: 'klipperRestart',
  onKlipperFirmwareRestart: 'klipperFirmwareRestart',
  onSetVelocity: 'onSetVelocity',
  onSetAcceleration: 'onSetAcceleration',
  onSetAccelToDecel: 'onSetAccelToDecel',
  onSetMinimumCruiseRatio: 'onSetMinimumCruiseRatio',
  onSetSquareCornerVelocity: 'onSetSquareCornerVelocity',
  onSetRetractLength: 'onSetRetractLength',
  onSetRetractSpeed: 'onSetRetractSpeed',
  onSetUnretractSpeed: 'onSetUnretractSpeed',
  onSetUnretractExtraLength: 'onSetUnretractExtraLength',
  onExtruderChange: 'onExtruderChange',
  onLoadLanguage: 'onLoadLanguage',
  onFileSystem: 'onFileSystem',
  onJobQueue: 'onJobQueue',
  onTimelapseSaveFrame: 'onTimelapseSaveFrame',
  onManualProbe: 'onManualProbe',
  onProbeCalibrate: 'onProbeCalibrate',
  onProbeAccuracy: 'onProbeAccuracy',
  onZEndstopCalibrate: 'onZEndstopCalibrate',
  onQueryEndstops: 'onQueryEndstops',
  onQueryProbe: 'onQueryProbe',
  onVersionRefresh: 'onVersionRefresh',
  onSyncExtruder: 'onSyncExtruder',
  onStepperEnable: 'onStepperEnable',
  onMachinePeripheralsUsb: 'onMachinePeripheralsUsb',
  onMachinePeripheralsSerial: 'onMachinePeripheralsSerial',
  onMachinePeripheralsVideo: 'onMachinePeripheralsVideo',
  onMachinePeripheralsCanbus: 'onMachinePeripheralsCanbus'
})

export const SupportedLocales = Object.freeze([
  { name: 'English', code: 'en' },
  { name: 'Afrikaans', code: 'af' },
  { name: 'Čeština', code: 'cs' },
  { name: '简体中文', code: 'zh-CN' },
  { name: '繁體中文', code: 'zh-HK' },
  { name: 'Deutsch', code: 'de' },
  { name: 'Español', code: 'es' },
  { name: 'Français', code: 'fr' },
  { name: 'Italiano', code: 'it' },
  { name: 'Magyar', code: 'hu' },
  { name: 'Nederlands', code: 'nl' },
  { name: 'Polski', code: 'pl' },
  { name: 'Português', code: 'pt' },
  { name: 'Русский', code: 'ru' },
  { name: 'Slovenščina', code: 'sl' },
  { name: 'Türkçe', code: 'tr' },
  { name: 'Українська', code: 'uk' },
  { name: '한국어', code: 'ko' },
  { name: 'العربية', code: 'ar' },
  { name: '日本語', code: 'ja' }
])

export const SupportedImageFormats = Object.freeze([
  '.bmp',
  '.gif',
  '.jfif',
  '.jpeg',
  '.jpg',
  '.png',
  '.svg',
  '.tif',
  '.tiff',
  '.webp'
])

export const SupportedMarkdownFormats = Object.freeze([
  '.markdown',
  '.md',
  '.mdown'
])

export const SupportedVideoFormats = Object.freeze([
  '.mp4',
  '.mpeg',
  '.mpg'
])

export type DateTimeFormat = {
  locales?: Intl.LocalesArgument,
  options: Intl.DateTimeFormatOptions,
  suffix?: string
}

export const DateFormats = Object.freeze<Record<string, DateTimeFormat>>({
  iso: {
    locales: 'lt',
    options: { day: '2-digit', month: '2-digit', year: 'numeric' },
    suffix: ' (ISO 8601)'
  },
  digits2: {
    options: { day: '2-digit', month: '2-digit', year: 'numeric' }
  },
  short: {
    options: { day: '2-digit', month: 'short', year: 'numeric' }
  }
})

export const TimeFormats = Object.freeze<Record<string, DateTimeFormat>>({
  iso: {
    locales: 'lt',
    options: { hour: '2-digit', minute: '2-digit', hour12: false },
    suffix: ' (ISO 8601)'
  },
  hours12: {
    options: { hour: '2-digit', minute: '2-digit', hour12: true }
  },
  hours24: {
    options: { hour: '2-digit', minute: '2-digit', hour12: false }
  }
})
