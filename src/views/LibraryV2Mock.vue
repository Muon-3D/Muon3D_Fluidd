<template>
  <div class="lv2mock">
    <!-- Control's pinned job strip belongs to proj-control; drawn here only for context. -->
    <div
      v-if="ctx === 'control'"
      class="lv2mock__strip"
    >
      <img
        src="/library-mock/m4.svg"
        alt=""
      >
      <span><strong>Desk bracket, 25 mm clamp</strong> <span class="mlib-muted">· layer 118 / 280 · 1h 02m left</span></span>
      <span class="lv2mock__bar"><span style="width: 42%" /></span>
      <strong>42%</strong>
    </div>
    <muon-library
      :key="`${ctx}-${tab}-${look}`"
      :context="ctx"
      :printer-id="ctx === 'control' ? 'boxwood' : undefined"
      :printer-name="ctx === 'control' ? 'Boxwood' : undefined"
      printer-model="M1"
      :build-volume="{ x: 220, y: 220, z: 250 }"
      :default-tab="tab"
      :initial-look="look"
    />
  </div>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import MuonLibrary from '@/components/library/v2/MuonLibrary.vue'

/** Mockup host for Library v2: ?ctx=page|control&tab=discover|yours&look=<id>. */
@Component({ components: { MuonLibrary } })
export default class LibraryV2Mock extends Vue {
  get ctx () { return this.$route.query.ctx === 'control' ? 'control' : 'page' }
  get tab () { return this.$route.query.tab === 'yours' ? 'yours' : 'discover' }
  get look () { return (this.$route.query.look as string) || '' }
}
</script>

<style lang="scss">
.lv2mock {
  display: flex;
  flex-direction: column;
  gap: 22px;
  padding: 8px 0 0;

  &__strip {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 8px 18px 8px 8px;
    border-radius: 18px;
    background: var(--m3d-surface);
    font-size: var(--m3d-text-sm);

    img { width: 40px; height: 40px; border-radius: 12px; object-fit: cover; background: var(--m3d-stage-mid); }
    > span:nth-child(2) { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    @media (max-width: 600px) {
      .mlib-muted, .lv2mock__bar { display: none; }
    }
  }

  &__bar {
    width: 180px;
    height: 6px;
    border-radius: 3px;
    background: var(--m3d-fill, var(--m3d-surface-2));
    overflow: hidden;

    span { display: block; height: 100%; background: var(--m3d-accent); }
  }
}
</style>
