<template>
  <svg
    class="link-lights"
    viewBox="0 0 810 1200"
    preserveAspectRatio="xMidYMid slice"
    aria-hidden="true"
  >
    <path
      v-for="[x, y, facing, lit, delay, count] in panes"
      :key="'window' + x + '-' + y"
      d="M0 16Q0 7 7 2Q14 -2 14 8V35L0 45Z"
      :transform="`translate(${x} ${y}) scale(${facing} 1)`"
      :class="{ dim: lit }"
      :style="{ animationDelay: delay + 's', animationIterationCount: String(count) }"
    />
    <rect
      v-for="[x, y, size, dx, dy, duration, offset] in pixels"
      :key="'pixel' + x"
      :x="x"
      :y="y"
      :width="size"
      :height="size"
      :style="{
        '--dx': dx + 'px', '--dy': dy + 'px',
        animationDuration: duration + 's', animationDelay: -offset + 's'
      }"
    />
  </svg>
</template>

<script lang="ts">
import { defineComponent } from 'vue'

// Positions in the 810 × 1200 error still, shared by both themes. Leave the other windows alone.
const panes = [
  [67, 204, 1, false, 4.8, 2],
  [150, 163, 1, true, 6.2, 1],
  [122, 298, -1, true, 3.3, 1],
  [646, 85, 1, false, 5.2, 3],
  [743, 50, -1, false, 3.8, 1],
  [646, 321, 1, true, 6.7, 2],
  [150, 839, 1, true, 4.5, 2],
  [40, 1075, -1, false, 5.9, 1],
  [729, 862, 1, false, 3.2, 3],
  [646, 996, 1, false, 5.5, 1]
] as const

// Each square approaches the wordmark, fading before it reaches the lettering.
const pixels = [
  [42, 414, 8, 220, 138, 12, 3],
  [772, 466, 6, -260, 85, 13, 8],
  [17, 628, 6, 154, -46, 14, 11],
  [730, 678, 10, -244, -34, 16, 7],
  [77, 733, 10, 240, -86, 15, 1],
  [788, 747, 6, -374, -89, 17, 13]
] as const

export default defineComponent({
  name: 'LinkErrorLights',
  setup: () => ({ panes, pixels })
})
</script>

<style scoped>
.link-lights {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

path {
  opacity: 0;
  fill: var(--m3d-accent);
  animation: blink 900ms ease-in-out;
}

path.dim {
  fill: var(--m3d-bg);
}

rect {
  opacity: 0;
  fill: var(--m3d-text);
  animation: approach linear infinite;
  shape-rendering: crispEdges;
}

@keyframes blink {
  0%, 100% { opacity: 0; }
  45%, 55% { opacity: 0.78; }
}

@keyframes approach {
  0% { opacity: 0; }
  12% { opacity: 0.1; }
  80% { opacity: 0.65; }
  100% { opacity: 0; transform: translate(var(--dx), var(--dy)); }
}

@media (prefers-reduced-motion: reduce), (forced-colors: active) {
  .link-lights { display: none; }
  path, rect { animation: none; }
}
</style>
