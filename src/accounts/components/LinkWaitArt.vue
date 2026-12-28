<template>
  <div
    class="auth-art link-wait-art"
    aria-hidden="true"
  >
    <svg
      viewBox="0 0 540 800"
      preserveAspectRatio="xMidYMid slice"
      class="wait-lattice"
    >
      <defs>
        <pattern
          id="wait-lines"
          width="80"
          height="138.56"
          patternUnits="userSpaceOnUse"
        >
          <path d="M0 0 40 23.09V69.28L0 92.37V138.56M80 0 40 23.09M40 69.28 80 92.37V138.56M0 46.19 40 69.28 80 46.19M0 92.37 40 115.47 80 92.37" />
        </pattern>
        <radialGradient id="wait-fade">
          <stop
            offset="0.58"
            stop-color="black"
          />
          <stop
            offset="1"
            stop-color="white"
          />
        </radialGradient>
        <mask id="wait-centre">
          <rect
            width="540"
            height="800"
            fill="white"
          />
          <circle
            cx="270"
            cy="400"
            r="300"
            fill="url(#wait-fade)"
          />
        </mask>
      </defs>
      <rect
        width="540"
        height="800"
        fill="url(#wait-lines)"
        mask="url(#wait-centre)"
      />
    </svg>
    <svg
      class="wait-clock"
      viewBox="-108 -108 216 216"
    >
      <g
        fill="none"
        stroke="currentColor"
        transform="rotate(-90)"
      >
        <circle
          r="102"
          opacity="0.45"
          stroke-dasharray="1 4.34"
        />
        <circle
          r="95"
          opacity="0.45"
        />
        <circle
          r="86"
          opacity="0.45"
        />
        <circle
          class="wait-progress"
          r="90.5"
          pathLength="100"
          stroke-width="6"
          stroke-dasharray="100"
          :stroke-dashoffset="wait.total ? 100 * (1 - wait.remaining / wait.total) : 100"
        />
      </g>
      <text
        text-anchor="middle"
        dominant-baseline="central"
        fill="currentColor"
      >{{ wait.text }}</text>
    </svg>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from 'vue'
import type { LinkWait } from './screens/link-wait'

export default defineComponent({
  name: 'LinkWaitArt',
  props: { wait: { type: Object as PropType<LinkWait>, required: true } }
})
</script>

<style scoped>
.link-wait-art {
  position: relative;
  display: grid;
  place-items: center;
  overflow: hidden;
  color: var(--m3d-accent-text);
  background: var(--m3d-bg);
}

.wait-lattice {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0.3;
}

.wait-lattice path {
  stroke: currentColor;
  fill: none;
}

.wait-clock {
  position: relative;
  width: min(54%, 268px);
  font: 500 36px / 1 var(--m3d-font-mono);
}

@media (width < 768px) {
  .wait-clock { width: 130px; }
}
</style>
