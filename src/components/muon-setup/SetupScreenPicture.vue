<template>
  <!-- The printer's round screen, which is also its knob: what stands on it, or that it is to be pressed. -->
  <svg
    class="setup-picture"
    viewBox="0 0 200 200"
    role="img"
    :aria-label="label"
    data-tid="setup-picture"
  >
    <circle
      class="setup-picture__ring"
      cx="100"
      cy="100"
      r="94"
    />
    <circle
      class="setup-picture__screen"
      cx="100"
      cy="100"
      r="80"
    />
    <template v-if="press">
      <circle
        class="setup-picture__pulse"
        cx="100"
        cy="100"
        r="44"
      />
      <path
        class="setup-picture__arrow"
        d="M100 58v52M80 92l20 20 20-20M76 136h48"
      />
    </template>
    <text
      v-for="(line, i) in lines"
      :key="i"
      class="setup-picture__text"
      :class="{ 'is-code': code }"
      x="100"
      :y="100 + (i - (lines.length - 1) / 2) * 30"
      dominant-baseline="central"
      text-anchor="middle"
    >{{ line }}</text>
  </svg>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'

@Component({})
export default class SetupScreenPicture extends Vue {
  /** What the picture shows, for somebody who does not see it. */
  @Prop({ type: String, required: true })
  readonly label!: string

  @Prop({ type: Array, default: () => [] })
  readonly lines!: string[]

  @Prop({ type: Boolean })
  readonly code!: boolean

  @Prop({ type: Boolean })
  readonly press!: boolean
}
</script>

<style lang="scss" scoped>
.setup-picture {
  display: block;
  width: 168px;
  height: 168px;
  margin: 4px auto 16px;

  &__ring { fill: var(--m3d-surface-2); stroke: var(--m3d-border); stroke-width: 2; }
  &__screen { fill: #0b0d0e; }
  &__text { fill: #fff; font-size: 15px; font-family: inherit; }
  &__text.is-code { font-size: 26px; font-family: var(--m3d-font-mono); letter-spacing: 0.08em; }
  &__arrow { fill: none; stroke: var(--m3d-accent); stroke-width: 7; stroke-linecap: round; stroke-linejoin: round; }

  &__pulse {
    fill: none;
    stroke: var(--m3d-accent);
    stroke-width: 2;
    opacity: 0.5;
    transform-origin: 100px 100px;
    animation: setup-picture-pulse 1.8s ease-out infinite;
  }
}

@keyframes setup-picture-pulse {
  from { transform: scale(0.8); opacity: 0.6; }
  to { transform: scale(1.7); opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .setup-picture__pulse { animation: none; }
}

:root.m3d-reduced-motion .setup-picture__pulse { animation: none; }
</style>
