<template>
  <div class="mh-rows" />
</template>

<script lang="ts">
import { Component, Prop, Vue, Watch } from 'vue-property-decorator'
import { themeModeOf } from '@/services/settings/general'
import { themeRow } from '@/services/suite/header'
import type { Mode } from '@/services/suite/theme'

@Component
export default class AccountMenuTheme extends Vue {
  @Prop(Boolean) readonly standalone!: boolean
  private row?: ReturnType<typeof themeRow>

  get mode () {
    return themeModeOf(this.$store.state.config.uiSettings.theme)
  }

  mounted () {
    this.row = themeRow({
      theme: this.mode,
      choose: mode => this.$store.dispatch('config/setAppearance', { mode })
    }, !this.standalone)
    this.$el.append(this.row.line)
  }

  @Watch('mode')
  onMode (mode: Mode) {
    this.row?.set(mode)
  }
}
</script>
