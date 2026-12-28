<template>
  <svg
    class="a-icon"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <template v-for="(shape, index) in shapes">
      <circle
        v-if="shape.c"
        :key="index"
        :cx="shape.c[0]"
        :cy="shape.c[1]"
        :r="shape.c[2]"
      />
      <rect
        v-else-if="shape.r"
        :key="index"
        :x="shape.r[0]"
        :y="shape.r[1]"
        :width="shape.r[2]"
        :height="shape.r[3]"
        :rx="shape.r[4]"
      />
      <path
        v-else
        :key="index"
        :d="shape.d"
      />
    </template>
  </svg>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue'

type Shape = { d?: string, c?: number[], r?: number[] }

const ICONS: Record<string, Shape[]> = {
  'layout-dashboard': [{ r: [3, 3, 7, 9, 1.5] }, { r: [14, 3, 7, 5, 1.5] }, { r: [14, 12, 7, 9, 1.5] }, { r: [3, 16, 7, 5, 1.5] }],
  'id-card': [{ r: [3, 4, 18, 16, 2.5] }, { c: [9, 11, 2.5] }, { d: 'M5.5 17a3.5 3.5 0 0 1 7 0M15 10h3M15 14h3' }],
  shield: [{ d: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z' }, { d: 'm9 12 2 2 4-4' }],
  laptop: [{ r: [3, 4, 18, 12, 2] }, { d: 'M2 20h20' }],
  blocks: [{ r: [3, 3, 7, 7, 1.5] }, { r: [14, 3, 7, 7, 1.5] }, { r: [3, 14, 7, 7, 1.5] }, { r: [14, 14, 7, 7, 1.5] }],
  'code-xml': [{ d: 'm18 16 4-4-4-4M6 8l-4 4 4 4M14.5 4l-5 16' }],
  printer: [{ d: 'M6 3v13M6 3h12M18 3v6' }, { d: 'M3 21h18l-2-5H5z' }, { d: 'M10 9h6v4h-6z' }],
  lock: [{ r: [4, 11, 16, 10, 2] }, { d: 'M8 11V7a4 4 0 0 1 8 0v4' }],
  bell: [{ d: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9' }, { d: 'M10.3 21a1.94 1.94 0 0 0 3.4 0' }],
  'life-buoy': [{ c: [12, 12, 9] }, { c: [12, 12, 4] }, { d: 'm4.9 4.9 4.2 4.2M14.9 14.9l4.2 4.2M19.1 4.9l-4.2 4.2M9.1 14.9l-4.2 4.2' }],
  'key-round': [{ c: [8, 15, 4] }, { d: 'm10.8 12.2 9.2-9.2M17 6l3 3M14 9l2 2' }],
  pencil: [{ d: 'm15 5 4 4M4 20l4.5-1L21 6.5 17.5 3 5 15.5z' }],
  plus: [{ d: 'M12 5v14M5 12h14' }],
  'more-horizontal': [{ c: [6, 12, 1.2] }, { c: [12, 12, 1.2] }, { c: [18, 12, 1.2] }],
  'external-link': [{ d: 'M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }],
  wifi: [{ d: 'M5 12.6a11 11 0 0 1 14 0M1.4 9a16 16 0 0 1 21.2 0M8.5 16.1a6 6 0 0 1 7 0M12 20h.01' }],
  cloud: [{ d: 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z' }],
  'cloud-off': [{ d: 'M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z' }, { d: 'M3 3l18 18' }],
  bluetooth: [{ d: 'm7 7 10 10-5 5V2l5 5L7 17' }],
  users: [{ c: [9, 8.5, 3.2] }, { d: 'M3 19.5c.8-3 3.2-4.6 6-4.6s5.2 1.6 6 4.6' }, { c: [16.8, 7.6, 2.5] }, { d: 'M17.2 12.7c2.1.2 3.6 1.6 4.2 3.8' }],
  monitor: [{ r: [2, 4, 20, 13, 1.5] }, { d: 'M8 21h8M12 17v4' }],
  smartphone: [{ r: [6, 2, 12, 20, 2.5] }, { d: 'M11 18h2' }],
  usb: [{ d: 'M10 7v4a2 2 0 0 0 4 0V7M7 3h10v4H7zM12 13v8M9 18l3 3 3-3' }],
  mail: [{ r: [3, 5, 18, 14, 2] }, { d: 'm3 7 9 6 9-6' }],
  link: [{ d: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7' }, { d: 'M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7' }],
  'share-2': [{ c: [18, 5, 3] }, { c: [6, 12, 3] }, { c: [18, 19, 3] }, { d: 'm8.6 13.5 6.8 4M15.4 6.5l-6.8 4' }],
  'rotate-cw': [{ d: 'M21 12a9 9 0 1 1-2.6-6.4L21 8' }, { d: 'M21 3v5h-5' }],
  'log-out': [{ d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }, { d: 'm16 17 5-5-5-5M21 12H9' }],
  download: [{ d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }, { d: 'm7 10 5 5 5-5M12 15V3' }],
  'trash-2': [{ d: 'M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }],
  'triangle-alert': [{ d: 'm21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3' }, { d: 'M12 9v4M12 17h.01' }],
  info: [{ c: [12, 12, 9] }, { d: 'M12 11v6M12 7.5h.01' }],
  check: [{ d: 'M20 6 9 17l-5-5' }],
  copy: [{ r: [8, 8, 13, 13, 2] }, { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' }],
  search: [{ c: [11, 11, 7] }, { d: 'm20 20-3.5-3.5' }],
  list: [{ d: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01' }],
  'layout-grid': [{ r: [3, 3, 7, 7, 1.5] }, { r: [14, 3, 7, 7, 1.5] }, { r: [3, 14, 7, 7, 1.5] }, { r: [14, 14, 7, 7, 1.5] }],
  x: [{ d: 'M18 6 6 18M6 6l12 12' }],
  'chevron-down': [{ d: 'm6 9 6 6 6-6' }],
  'arrow-right': [{ d: 'M5 12h14M13 6l6 6-6 6' }],
  table: [{ r: [3, 4, 18, 16, 2] }, { d: 'M3 10h18M9 10v10' }],
  scissors: [{ c: [6, 6, 3] }, { c: [6, 18, 3] }, { d: 'M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12' }],
  library: [{ d: 'm16 6 4 14M12 6v14M8 8v12M4 4v16' }],
  layers: [{ d: 'M12 2 2 7l10 5 10-5-10-5z' }, { d: 'm2 17 10 5 10-5' }, { d: 'm2 12 10 5 10-5' }],
  gauge: [{ d: 'M12 14l4-4' }, { d: 'M3.3 19a10 10 0 1 1 17.4 0' }],
  terminal: [{ d: 'm4 17 6-6-6-6M12 19h8' }]
}

export default defineComponent({
  name: 'AIcon',
  props: {
    name: { type: String, required: true },
    size: { type: [Number, String], default: 18 }
  },
  setup (props) {
    const shapes = computed(() => ICONS[props.name] ?? [])
    return { shapes }
  }
})
</script>

<style scoped>
.a-icon {
  flex: none;
  display: inline-block;
  vertical-align: middle;
}
</style>
