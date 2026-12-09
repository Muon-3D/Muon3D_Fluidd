<template>
  <div class="strength">
    <div
      class="strength__bars"
      aria-hidden="true"
    >
      <span
        v-for="n in 4"
        :key="n"
        :class="{ 'strength__bar--on': n <= score }"
      />
    </div>
    <p
      :id="hintId"
      class="strength__hint"
      aria-live="polite"
    >
      {{ hint }}
    </p>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue'
import { strengthHints, strengthScore } from '../services/signup'

export default defineComponent({
  name: 'StrengthMeter',
  props: {
    password: { type: String, default: '' },
    hintId: { type: String, required: true }
  },
  setup (props) {
    const score = computed(() => strengthScore(props.password))
    return { score, hint: computed(() => strengthHints[score.value]) }
  }
})
</script>

<style scoped>
.strength {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: -4px;
}

.strength__bars {
  display: flex;
  gap: 6px;
}

.strength__bars span {
  flex: 1;
  height: 8px;
  border-radius: 3px;
  box-shadow: inset 0 0 0 1px var(--m3d-border-strong);
}

.strength__bars .strength__bar--on {
  background: repeating-linear-gradient(135deg, var(--m3d-accent) 0 1px, transparent 1px 4px);
  box-shadow: inset 0 0 0 1px var(--m3d-accent);
}

.strength__hint {
  margin: 0;
  color: var(--m3d-text-muted);
  font-size: 13px;
  line-height: 18px;
}
</style>
