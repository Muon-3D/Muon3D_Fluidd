<template>
  <div
    :key="characters"
    class="characters"
    :class="{ lcd }"
    role="group"
    :aria-label="$t(prefix + 'compare.characters', { spelled }).toString()"
  >
    <div
      v-for="(group, row) in groups"
      :key="row"
      aria-hidden="true"
    >
      <span
        v-for="(letter, index) in group"
        :key="index"
        :class="{ broad: letter === 'W' || letter === 'M' }"
        :style="{ animationDelay: (450 + row * 220 + index * 45) + 'ms' }"
      >{{ letter }}</span>
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'

@Component
export default class SetupCharacters extends Vue {
  @Prop({ type: String, required: true }) readonly characters!: string
  @Prop(Boolean) readonly lcd!: boolean

  readonly prefix = 'app.muon.stage.'

  get groups () {
    const half = this.characters.length / 2
    return [this.characters.slice(0, half), this.characters.slice(half)]
  }

  get spelled () {
    return Array.from(this.characters, c => c === '0' ? this.$t(this.prefix + 'zero') : c).join(' ')
  }
}
</script>

<style>
:root { --setup-characters: 1; }
</style>

<style scoped>
.characters {
  --cell: 70px;
  --type: 76px;
  --row: 80px;
  margin: 14px auto 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
  font-weight: 600;
  font-feature-settings: "zero" 1, "tnum" 1;
  font-variant-numeric: slashed-zero tabular-nums;
}
.characters > div { display: flex; align-items: center; justify-content: center; height: min(var(--row), var(--available-row, 200px)); }
span {
  width: min(var(--cell), var(--available-row, 200px));
  display: grid;
  justify-content: center;
  white-space: nowrap;
  text-align: center;
  font-size: min(var(--type), calc(var(--available-row, 200px) * .92));
  letter-spacing: 0;
  line-height: 1;
  animation: settle 1.1s cubic-bezier(.16,1,.3,1) both;
}
@media (max-height: 699px) {
  .characters { --cell: 54px; --type: 56px; --row: 58px; margin-top: 8px; }
}
@media (max-width: 340px) {
  .characters { --cell: 58px; --type: 62px; --row: 64px; }
}
@media (min-width: 900px) and (min-height: 461px) and (orientation: landscape) {
  .characters {
    --cell: min(146px, 22.22%);
    --type: min(170px, 25.778cqw);
    --row: min(184px, 28cqw);
    margin: 30px 0 4px;
    container-type: inline-size;
  }
  .characters > div { justify-content: flex-start; }
}
@media (min-width: 1440px) and (min-height: 461px) and (orientation: landscape) {
  .characters { --type: 170px; }
}
.characters.lcd { --cell: 96px; --type: 112px; --row: 132px; margin: 8px 0 0; container-type: normal; }
/* Keep even consecutive wide letters inside their cells. */
.broad { scale: .82 1; }
@keyframes settle {
  from { opacity: 0; transform: translateY(-.22em); filter: blur(12px); }
}
@media (prefers-reduced-motion: reduce) { span { animation: none; } }
</style>
