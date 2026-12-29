<template>
  <div class="workshop">
    <!-- Three places that are always there: a frame that Vue moved in the page would load again. -->
    <div class="workshop__bar">
      <button
        v-if="$route.name === 'Slice' && work.sliced"
        type="button"
        class="cbtn workshop__edit"
        data-tid="edit-in-design"
        @click="editInDesign"
      >
        Edit {{ work.sliced.name.replace(/\.3mf$/i, '') }} in Design
      </button>
    </div>
    <div
      v-show="$route.name === 'Design'"
      class="workshop__pane"
    >
      <design-view
        v-if="seen.Design"
        ref="design"
      />
    </div>
    <div
      v-show="$route.name === 'Slice'"
      class="workshop__pane"
    >
      <slice-route
        v-if="seen.Slice"
        ref="slice"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { Component, Vue, Watch } from 'vue-property-decorator'
import type { Route, NavigationGuardNext } from 'vue-router'
import { designWork } from '@/services/suite/design-bridge'

/**
 * Design and Slice as one page (KAN-14840): each is drawn when first visited and then only hidden, so a part goes to the
 * plate and back without either losing its work. Used only where the Design tab is on; leaving for any other page closes
 * both, after asking about what would be lost.
 */
@Component({
  components: {
    DesignView: () => import('@/views/Design.vue'),
    SliceRoute: () => import('@/components/foreign/SliceRoute.vue')
  }
})
export default class Workshop extends Vue {
  seen = { Design: false, Slice: false }
  readonly work = designWork

  @Watch('$route.name', { immediate: true })
  onRoute (name: string) {
    if (name === 'Design' || name === 'Slice') this.seen[name] = true
  }

  editInDesign () {
    designWork.open = designWork.sliced!.part
    this.$router.push(`/${this.$route.params.printer}/design`).catch(() => {})
  }

  /** The Slice page inside, which asks about its own unsaved plates. */
  slicePage (from: any = this.$refs.slice): any {
    if (from?.mayLeave) return from
    for (const child of from?.$children ?? []) {
      const found = this.slicePage(child)
      if (found) return found
    }
  }

  async leave (to: Pick<Route, 'name'>, next: NavigationGuardNext) {
    if (to.name === 'Design' || to.name === 'Slice') return next()
    if (designWork.unsaved) {
      const leave = await this.$confirm("Design hasn't saved your latest change yet.", {
        title: 'Leave Design?', buttonTrueText: 'Leave', buttonFalseText: 'Stay', danger: true
      } as any)
      if (leave !== true) return next(false)
    }
    const slice = this.slicePage()
    if (slice && !await slice.mayLeave()) return next(false)
    next()
  }

  beforeRouteLeave (to: Route, from: Route, next: NavigationGuardNext) {
    return this.leave(to, next)
  }

  beforeDestroy () {
    designWork.sliced = null
    designWork.open = null
    designWork.unsaved = false
  }
}
</script>

<style scoped>
.workshop { flex: 1; min-height: 0; display: flex; flex-direction: column; align-self: stretch; width: 100%; }
.workshop__pane { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.workshop__pane > * { flex: 1; min-height: 0; }
.workshop__edit { align-self: flex-start; margin: 6px 12px; }
</style>
