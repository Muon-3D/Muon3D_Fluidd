<template>
  <!-- A printer's page stays where it is. Where the printer said just now that it is not set up, one line says so. -->
  <div
    v-if="shows"
    class="setup-line"
    role="status"
    data-tid="setup-line"
  >
    <span>{{ words }}</span>
    <router-link
      v-if="page"
      class="setup-line__go"
      :to="page"
      data-tid="setup-line-finish"
    >
      {{ $t('app.muon.setup.not_set_up.finish') }}
    </router-link>
  </div>
</template>

<script lang="ts">
import { Component, Vue } from 'vue-property-decorator'
import { isActiveSlug } from '@/services/printer-pages'
import { notYet, setupPage, waitsForSetup } from '@/services/muon-setup/waiting'
import { notYetMessage } from '@/services/muon-setup/refused'

@Component({})
export default class SetupLine extends Vue {
  get shows (): boolean {
    const slug = this.$route.params.printer
    return !!slug && isActiveSlug(slug) && waitsForSetup(this.$store.state.config.apiUrl)
  }

  get words (): string {
    return notYetMessage(notYet.reason ?? 'setup_not_finished', this.$store.getters['config/getDisplayName'] || 'The printer')
  }

  get page () {
    return setupPage()
  }
}
</script>

<style lang="scss" scoped>
.setup-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  padding: 8px 16px;
  color: var(--m3d-text);
  font-size: var(--m3d-text-sm);

  &__go {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }
}
</style>
