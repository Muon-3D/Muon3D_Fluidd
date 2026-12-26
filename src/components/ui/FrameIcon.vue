<template>
  <!-- The emergency stop has one drawing everywhere (KAN-13215). -->
  <stop-octagon
    v-if="name === 'estop'"
    class="frame-icon"
    :class="{ 'frame-icon--small': small, 'frame-icon--large': large }"
  />
  <svg
    v-else
    class="frame-icon"
    :class="{ 'frame-icon--small': small, 'frame-icon--large': large }"
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
  >
    <template v-for="(shape, i) in shapes">
      <circle
        v-if="shape.c"
        :key="i"
        :cx="shape.c[0]"
        :cy="shape.c[1]"
        :r="shape.c[2]"
      />
      <rect
        v-else-if="shape.r"
        :key="i"
        :x="shape.r[0]"
        :y="shape.r[1]"
        :width="shape.r[2]"
        :height="shape.r[3]"
        :rx="shape.r[4]"
      />
      <path
        v-else
        :key="i"
        :d="shape.d"
      />
    </template>
  </svg>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import StopOctagon from '@/components/layout/StopOctagon.vue'

type Shape = { d?: string, c?: number[], r?: number[] }

// The frame's line icons: one stroke weight, drawn on a 24 px grid, so the
// rail, header and tabs never mix icon sets or squash one to fit.
const ICONS: Record<string, Shape[]> = {
  printers: [{ r: [3, 3, 7.5, 7.5, 2] }, { r: [13.5, 3, 7.5, 7.5, 2] }, { r: [3, 13.5, 7.5, 7.5, 2] }, { r: [13.5, 13.5, 7.5, 7.5, 2] }],
  overview: [{ d: 'M12 14l4-4' }, { d: 'M3.3 19a10 10 0 1 1 17.4 0' }],
  jobs: [{ d: 'M12 2 2 7l10 5 10-5-10-5z' }, { d: 'm2 17 10 5 10-5' }, { d: 'm2 12 10 5 10-5' }],
  control: [{ d: 'M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4' }],
  slice: [{ d: 'M21 8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4a2 2 0 0 0 1-1.7Z' }, { d: 'm3.3 7 8.7 5 8.7-5M12 22V12' }],
  design: [{ d: 'M4 20h4L19 9l-4-4L4 16z' }],
  camera: [{ d: 'm16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 11' }, { r: [2, 6, 14, 12, 2.5] }],
  maintenance: [{ d: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z' }],
  settings: [{ c: [12, 12, 3] }, { d: 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z' }],
  console: [{ d: 'm4 17 6-6-6-6M12 19h8' }],
  files: [{ d: 'M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z' }],
  bell: [{ d: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9' }, { d: 'M10.3 21a1.94 1.94 0 0 0 3.4 0' }],
  keyboard: [{ r: [2, 5, 20, 14, 2.5] }, { d: 'M6 9h.01M10 9h.01M14 9h.01M18 9h.01M7 13h.01M11 13h.01M15 13h.01M8 16h8' }],
  search: [{ c: [11, 11, 7] }, { d: 'm20 20-3.5-3.5' }],
  chevronDown: [{ d: 'm6 9 6 6 6-6' }],
  chevronRight: [{ d: 'm9 6 6 6-6 6' }],
  chevronLeft: [{ d: 'm15 18-6-6 6-6' }],
  list: [{ d: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01' }],
  // Quick actions: the lightning bolt, drawn at the frame's stroke weight like the rest.
  bolt: [{ d: 'M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z' }],
  wifi: [{ d: 'M5 12.6a11 11 0 0 1 14 0M1.4 9a16 16 0 0 1 21.2 0M8.5 16.1a6 6 0 0 1 7 0M12 20h.01' }],
  wifiOff: [{ d: 'M5 12.6a11 11 0 0 1 14 0M1.4 9a16 16 0 0 1 21.2 0M8.5 16.1a6 6 0 0 1 7 0M12 20h.01M3 3l18 18' }],
  // A wired local network: one box above, two below, joined by lines (KAN-9221).
  lan: [{ r: [9, 2, 6, 5, 1] }, { r: [2, 17, 6, 5, 1] }, { r: [16, 17, 6, 5, 1] }, { d: 'M12 7v3M5 17v-3h14v3M12 10v4' }],
  tethering: [{ c: [12, 12, 2] }, { d: 'M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19.1 4.9a10 10 0 0 1 0 14.2M4.9 19.1a10 10 0 0 1 0-14.2' }],
  cloud: [{ d: 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z' }],
  plus: [{ d: 'M5 12h14M12 5v14' }],
  sun: [{ c: [12, 12, 4] }, { d: 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4' }],
  bluetooth: [{ d: 'm7 7 10 10-5 5V2l5 5L7 17' }],
  more: [{ c: [5, 12, 1.2] }, { c: [12, 12, 1.2] }, { c: [19, 12, 1.2] }],
  user: [{ d: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2' }, { c: [12, 7, 4] }],
  layout: [{ r: [3, 3, 18, 18, 2] }, { d: 'M3 9h18M9 21V9' }],
  power: [{ d: 'M12 2v10' }, { d: 'M18.4 6.6a9 9 0 1 1-12.77.04' }],
  x: [{ d: 'M18 6 6 18M6 6l12 12' }],
  refresh: [{ d: 'M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8' }, { d: 'M21 3v5h-5' }],
  arrowUp: [{ d: 'M12 19V5M5 12l7-7 7 7' }],
  arrowDown: [{ d: 'M12 5v14M19 12l-7 7-7-7' }],
  chevronUp: [{ d: 'm18 15-6-6-6 6' }],
  minus: [{ d: 'M5 12h14' }],
  lock: [{ r: [4, 11, 16, 10, 2] }, { d: 'M8 11V7a4 4 0 0 1 8 0v4' }],
  home: [{ d: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z' }],
  snow: [{ d: 'M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7' }, { d: 'm9 4 3 2 3-2M9 20l3-2 3 2' }],
  flame: [{ d: 'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4.1 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z' }],
  bulb: [{ d: 'M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5' }, { d: 'M9 18h6M10 22h4' }],
  spool: [{ c: [12, 12, 9] }, { c: [12, 12, 3] }, { d: 'M12 3v6M12 15v6M3 12h6M15 12h6' }],
  motorsOff: [{ c: [12, 12, 9] }, { d: 'M5.6 5.6l12.8 12.8' }],
  upload: [{ d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }, { d: 'm17 8-5-5-5 5' }, { d: 'M12 3v12' }],
  download: [{ d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }, { d: 'm7 10 5 5 5-5' }, { d: 'M12 15V3' }],
  mesh: [{ r: [3, 3, 18, 18, 2] }, { d: 'M3 9h18M3 15h18M9 3v18M15 3v18' }],
  pulse: [{ d: 'M22 12h-4l-3 9L9 3l-3 9H2' }],
  thermometer: [{ d: 'M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z' }],
  nozzle: [{ d: 'M7 3h10v5l-3 4v4h-4v-4L7 8z' }, { d: 'M12 19v2' }],
  firstLayer: [{ d: 'M12 3v11' }, { d: 'm7 9 5 5 5-5' }, { d: 'M4 20h16' }],
  camera2: [{ d: 'M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z' }, { c: [12, 13, 3] }],
  expand: [{ d: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7' }],
  folderPlus: [{ d: 'M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z' }, { d: 'M12 10v6M9 13h6' }],
  folderUp: [{ d: 'M14 9 9 4 4 9' }, { d: 'M20 20h-7a4 4 0 0 1-4-4V4' }],
  pencil: [{ d: 'M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z' }, { d: 'm15 5 4 4' }],
  trash: [{ d: 'M3 6h18' }, { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6' }, { d: 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }],
  fan: [{ d: 'M10.8 16.4a6.1 6.1 0 0 1-8.6-7l5.4 1.45a6.1 6.1 0 0 1 7-8.62l-1.45 5.41a6.1 6.1 0 0 1 8.62 7l-5.41-1.45a6.1 6.1 0 0 1-7 8.62z' }, { d: 'M12 12v.01' }],
  check: [{ d: 'M20 6 9 17l-5-5' }],
  alert: [{ d: 'm21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3' }, { d: 'M12 9v4M12 17h.01' }],
  // The M1's plate, a part hanging from it, and the nozzle coming up beneath.
  plate: [{ r: [2.5, 3, 19, 3.5, 1.2] }, { r: [8.5, 6.5, 7, 5.5, 0.8] }, { d: 'M9.5 21h5l-1.6-4.2h-1.8z' }],
  // The Library: books on a shelf, one leaning.
  library: [{ d: 'm16 6 4 14M12 6v14M8 8v12M4 4v16' }],
  copy: [{ r: [8, 8, 14, 14, 2] }, { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' }],
  // Materials: pinned to the filament picker, and the handle to drag one into order.
  pin: [{ d: 'M12 17v5' }, { d: 'M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.8l-1.8-.9a2 2 0 0 1-1.1-1.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z' }],
  grip: [{ c: [9, 6, 1.2] }, { c: [9, 12, 1.2] }, { c: [9, 18, 1.2] }, { c: [15, 6, 1.2] }, { c: [15, 12, 1.2] }, { c: [15, 18, 1.2] }],
  // The account's (KAN-532).
  shield: [{ d: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z' }, { d: 'm9 12 2 2 4-4' }],
  idCard: [{ r: [3, 4, 18, 16, 2.5] }, { c: [9, 11, 2.5] }, { d: 'M5.5 17a3.5 3.5 0 0 1 7 0M15 10h3M15 14h3' }],
  devices: [{ r: [2, 4, 14, 10, 1.5] }, { d: 'M1 17h16' }, { r: [18, 8, 5, 11, 1.2] }],
  printer: [{ d: 'M6 3v13M6 3h12M18 3v6' }, { d: 'M3 21h18l-2-5H5z' }, { d: 'M10 9h6v4h-6z' }],
  card: [{ r: [2, 5, 20, 14, 2.5] }, { d: 'M2 10h20M6 15h4' }],
  eye: [{ d: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z' }, { c: [12, 12, 3] }],
  logout: [{ d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }, { d: 'm16 17 5-5-5-5M21 12H9' }],
  signIn: [{ d: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4' }, { d: 'm10 17 5-5-5-5M15 12H3' }],
  key: [{ c: [8, 15, 4] }, { d: 'm10.8 12.2 9.2-9.2M17 6l3 3M14 9l2 2' }],
  help: [{ c: [12, 12, 9] }, { d: 'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01' }],
  external: [{ d: 'M7 17 17 7M8 7h9v9' }],
  phone: [{ r: [6, 2, 12, 20, 2.5] }, { d: 'M11 18h2' }],
  laptop: [{ r: [2, 4, 20, 13, 1.5] }, { d: 'M1 20h22' }],
  monitor: [{ r: [2, 4, 20, 13, 1.5] }, { d: 'M8 21h8M12 17v4' }],
  mail: [{ r: [3, 5, 18, 14, 2] }, { d: 'm3 7 9 6 9-6' }],
  link: [{ d: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7' }, { d: 'M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7' }],
  userPlus: [{ c: [9, 8, 3.5] }, { d: 'M2.5 20a6.5 6.5 0 0 1 13 0' }, { d: 'M19 8v6M16 11h6' }],
  userMinus: [{ c: [9, 8, 3.5] }, { d: 'M2.5 20a6.5 6.5 0 0 1 13 0' }, { d: 'M16 11h6' }],
  clock: [{ c: [12, 12, 9] }, { d: 'M12 7v5l3 2' }],
  info: [{ c: [12, 12, 9] }, { d: 'M12 8h.01M11 12h1v4h1' }],
  // Settings' sections (v3): a macro, the system's chip, developer mode's code brackets.
  macro: [{ r: [3, 3, 18, 18, 3] }, { d: 'm10 9-3 3 3 3M14 9l3 3-3 3' }],
  chip: [{ r: [6, 6, 12, 12, 2] }, { r: [9.5, 9.5, 5, 5, 0.8] }, { d: 'M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4' }],
  code: [{ d: 'm16 18 6-6-6-6M8 6l-6 6 6 6' }],
  // E05 Control home v3 glyphs (storyboard V7IC, NS_IC, V7RAD on 24 grid).
  bt: [{ d: 'M7 7.5l10 9-5 4.5V3l5 4.5-10 9' }],
  shared: [{ c: [9, 8.5, 3.2] }, { d: 'M3 19.5c.8-3 3.2-4.6 6-4.6s5.2 1.6 6 4.6' }, { c: [16.8, 7.6, 2.5] }, { d: 'M17.2 12.7c2.1.2 3.6 1.6 4.2 3.8' }],
  pause: [{ d: 'M8 5v14M16 5v14' }],
  play: [{ d: 'M7 5l12 7-12 7z' }],
  open: [{ d: 'M5 12h13M13 6l6 6-6 6' }],
  edit: [{ d: 'M4 20h4L19 9l-4-4L4 16z' }],
  move: [{ d: 'M4 7h11M4 12h16M4 17h9' }, { d: 'M17 14l3 3-3 3' }],
  leave: [{ d: 'M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M9.5 8l-4 4 4 4M5.5 12H16' }],
  file: [{ d: 'M6 3h8l4 4v14H6z' }, { d: 'M14 3v4h4M9 13h6M9 17h4' }],
  addr: [{ d: 'M4 12h16M12 4c2.5 2.2 2.5 13.8 0 16M12 4c-2.5 2.2-2.5 13.8 0 16' }, { c: [12, 12, 8] }],
  newp: [{ d: 'M4 4h16M12 4v3' }, { d: 'M8 7h8l-1 6H9z' }, { d: 'M17 17h5M19.5 14.5v5' }],
  near: [{ c: [12, 12, 1.6] }, { d: 'M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8' }],
  radar: [{ c: [12, 12, 1.5] }, { c: [12, 12, 5.4] }, { c: [12, 12, 8.7] }, { c: [12, 12, 11] }, { d: 'M12 12l8.1-6.3' }]
}

@Component({ components: { StopOctagon } })
export default class FrameIcon extends Vue {
  @Prop({ type: String, required: true })
  readonly name!: string

  @Prop({ type: Boolean })
  readonly small?: boolean

  @Prop({ type: Boolean })
  readonly large?: boolean

  get shapes (): Shape[] {
    return ICONS[this.name] ?? []
  }
}
</script>

<style lang="scss" scoped>
  .frame-icon {
    width: 20px;
    height: 20px;
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .frame-icon--small {
    width: 16px;
    height: 16px;
  }

  .frame-icon--large {
    width: 24px;
    height: 24px;
  }
</style>
