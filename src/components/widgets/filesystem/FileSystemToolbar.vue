<template>
  <div
    class="fs-tools"
    data-tid="files-tools"
  >
    <div class="fs-tools__row">
      <label class="fs-tools__find">
        <v-icon small>$magnify</v-icon>
        <input
          v-model="searchModel"
          type="search"
          :disabled="disabled"
          placeholder="Filter"
          aria-label="Filter files"
          data-tid="files-filter"
        >
      </label>
      <v-tooltip
        v-if="lowOnSpace && !loading"
        bottom
      >
        <template #activator="{ on, attrs }">
          <v-icon
            v-bind="attrs"
            color="warning"
            v-on="on"
          >
            $error
          </v-icon>
        </template>
        <span>{{ $t('app.file_system.tooltip.low_on_space') }}</span>
      </v-tooltip>
      <v-tooltip
        v-if="disabled && !loading"
        bottom
      >
        <template #activator="{ on, attrs }">
          <v-icon
            v-bind="attrs"
            color="error"
            v-on="on"
          >
            $warning
          </v-icon>
        </template>
        <span>{{ $t('app.file_system.tooltip.root_disabled', { root }) }}</span>
      </v-tooltip>
      <file-system-filter-menu
        v-if="hasFilterTypes"
        :root="root"
        :disabled="disabled"
        @change="$emit('filter', $event)"
      />
      <file-system-add-menu
        v-if="!readonly"
        :root="root"
        :disabled="disabled"
        @add-file="$emit('add-file')"
        @add-dir="$emit('add-dir')"
        @upload="handleUpload"
      />
      <v-btn
        :disabled="disabled"
        fab
        small
        text
        aria-label="Refresh"
        title="Refresh"
        data-tid="files-refresh"
        @click="$emit('refresh')"
      >
        <v-icon>$refresh</v-icon>
      </v-btn>
    </div>
    <nav
      class="file-path file-crumbs fs-tools__crumbs"
      aria-label="Folder"
      data-tid="files-crumbs"
    >
      <v-icon small>
        $folder
      </v-icon>
      <template v-for="(crumb, index) in crumbs || []">
        <span
          v-if="index > 0"
          :key="`${crumb.path}-sep`"
          class="file-crumbs__sep"
          aria-hidden="true"
        >/</span>
        <button
          :key="crumb.path"
          type="button"
          class="file-crumbs__crumb"
          :disabled="disabled || index === (crumbs || []).length - 1"
          @click="$emit('crumb', crumb)"
        >
          {{ crumb.label }}
        </button>
      </template>
    </nav>
  </div>
</template>

<script lang="ts">
import { Component, Prop, Mixins, PropSync } from 'vue-property-decorator'
import '@/icons/more'
import StatesMixin from '@/mixins/state'
import FileSystemAddMenu from './FileSystemAddMenu.vue'
import FileSystemFilterMenu from './FileSystemFilterMenu.vue'
import type { RootProperties } from '@/store/files/types'
import type { Crumb } from '@/services/files/manager'

@Component({
  components: {
    FileSystemAddMenu,
    FileSystemFilterMenu
  }
})
export default class FileSystemToolbar extends Mixins(StatesMixin) {
  // The currently active root.
  @Prop({ type: String, required: true })
  readonly root!: string

  // Not drawn here: the tile's header lists the roots. FileSystem asking for them picks its first one.
  @Prop({ type: Array<string> })
  readonly roots?: string[]

  // The folders from the root down to the current path.
  @Prop({ type: Array<Crumb> })
  readonly crumbs?: Crumb[]

  // If the controls are disabled or not.
  @Prop({ type: Boolean })
  readonly disabled?: boolean

  // If the fs is loading or not.
  @Prop({ type: Boolean })
  readonly loading?: boolean

  @PropSync('search', { type: String, default: '' })
    searchModel!: string

  get readonly () {
    return this.rootProperties.readonly
  }

  get hasFilterTypes () {
    return this.rootProperties.filterTypes.length > 0
  }

  get lowOnSpace () {
    if (!this.klippyReady) return false
    return this.$store.getters['files/getLowOnSpace']
  }

  // Properties of the current root.
  get rootProperties (): RootProperties {
    return this.$store.getters['files/getRootProperties'](this.root) as RootProperties
  }

  handleUpload (files: FileList | File[], print: boolean) {
    this.$emit('upload', files, print)
  }
}
</script>

<style lang="scss" scoped>
  .fs-tools {
    padding: 0 18px 4px;
  }

  .fs-tools__row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-bottom: 12px;
  }

  .fs-tools__find {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 8px;
    min-width: 0;
    height: 36px;
    padding: 0 12px;
    border-radius: 12px;
    background: var(--m3d-surface-2);
    color: var(--m3d-text-muted);

    input {
      flex: 1 1 auto;
      min-width: 0;
      color: var(--m3d-text);
      font-size: 14px;
      outline: none;
    }
  }

  .fs-tools__crumbs {
    flex-wrap: wrap;
    gap: 6px;
    padding-bottom: 10px;
  }
</style>
