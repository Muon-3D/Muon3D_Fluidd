<template>
  <section
    class="library-tools"
    aria-label="Manage your Library"
  >
    <div class="library-tools__actions">
      <label class="lib-field">
        <input
          v-model.trim="query"
          type="search"
          placeholder="Search your Library"
          aria-label="Search your Library"
        >
      </label>
      <button
        class="lib-btn"
        :disabled="busy"
        type="button"
        @click="chooseFile"
      >
        Upload
      </button>
      <input
        ref="upload"
        hidden
        type="file"
        accept=".stl,.obj,.3mf,.glb,.step,.stp,.m3dd,.gcode"
        @change="upload"
      >
    </div>
    <p
      v-if="message"
      role="status"
    >
      {{ message }}
    </p>
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
    </p>
    <ul
      v-if="query"
      class="library-tools__results"
      aria-label="Library search results"
    >
      <li
        v-for="item in found"
        :key="item.id"
      >
        <router-link :to="itemPath(item.id)">
          {{ item.name }}
        </router-link>
      </li>
      <li v-if="!found.length">
        No matches
      </li>
    </ul>
    <section
      v-if="queue.rows.length"
      aria-label="Library print queue"
    >
      <h2>Queued for checks</h2>
      <ul class="library-tools__results">
        <li
          v-for="row in queue.rows"
          :key="row.key"
        >
          <router-link :to="row.route">
            {{ row.title }} · {{ row.printer }}
          </router-link>
          <button
            type="button"
            class="lib-btn lib-btn--sm"
            :aria-label="`Remove ${row.title} from queue`"
            @click="remove(row.key)"
          >
            Remove
          </button>
        </li>
      </ul>
    </section>
  </section>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import { describeLibraryError, type LibraryItem } from '@/services/library/api'
import { libraryClient, syncLibrary } from '@/services/library/store'
import { libraryPrintQueue, removeLibraryPrint } from '@/services/library/print-queue'
import type { LibraryUpload } from '@/services/slicer-bridge/vendor/printer-client/library'

@Component
export default class LibraryOwnerTools extends Vue {
  @Prop({ type: Array, required: true }) readonly items!: LibraryItem[]
  query = ''
  busy = false
  message = ''
  error = ''
  queue = libraryPrintQueue

  get found () {
    const query = this.query.toLocaleLowerCase()
    return this.items.filter(item => item.name.toLocaleLowerCase().includes(query))
  }

  itemPath (id: string) {
    const printer = this.$route.params.printer
    return `${printer ? '/' + printer : ''}/library/${encodeURIComponent(id)}`
  }

  chooseFile () { (this.$refs.upload as HTMLInputElement | undefined)?.click() }

  remove (id: string) { removeLibraryPrint(id) }

  async upload (event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    const owner = libraryClient().owner
    if (!file || !owner || this.busy) return
    this.error = ''
    this.busy = true
    this.message = 'Uploading to your Library…'
    try {
      await owner.run(async () => {
        const scope = owner.scope()
        const extension = file.name.split('.').pop()?.toLowerCase()
        const format = extension === 'stp' ? 'step' : extension
        const bytes = new Uint8Array(await file.arrayBuffer())
        scope?.check()
        const name = file.name
        let model: LibraryUpload
        if (format === 'gcode') model = { kind: 'plate', format, name, bytes }
        else if (format === 'stl' || format === 'obj' || format === '3mf' || format === 'glb' || format === 'step' || format === 'm3dd') {
          model = { kind: 'model', format, name, bytes }
        } else throw new Error('Choose an STL, OBJ, 3MF, GLB, STEP, M3DD or G-code file.')
        await owner.client.upload(model, {
          onProgress: (sent, total) => {
            this.message = `Uploading to your Library… ${total ? Math.round(sent / total * 100) : 0}%`
          }
        })
        scope?.check()
        await syncLibrary()
        this.message = 'Uploaded to your Library.'
      })
    } catch (error) {
      this.message = ''
      this.error = describeLibraryError(error)
    } finally {
      this.busy = false
    }
  }
}
</script>

<style scoped>
.library-tools {
  display: grid;
  gap: var(--m3d-space-3);
  padding: var(--m3d-space-3);
}
.library-tools__actions,
.library-tools__results li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--m3d-space-2);
}
</style>
