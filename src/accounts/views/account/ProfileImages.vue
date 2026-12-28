<template>
  <ADialog
    :open="!!kind"
    eyebrow="Profile"
    :title="kind === 'picture' ? 'Change profile picture' : 'Change profile banner'"
    :persistent="saving"
    @close="cancel"
  >
    <template v-if="removing">
      <p>Remove your custom {{ kind }} and use the default again?</p>
    </template>
    <template v-else-if="editing">
      <canvas
        ref="canvas"
        class="preview"
        :class="{ 'preview--round': kind === 'picture' }"
        role="img"
        aria-label="Cropped preview"
        :width="width"
        :height="height"
      />
      <label
        v-for="control in controls"
        :key="control.key"
        class="adjust"
      >
        {{ control.label }}
        <input
          v-model.number="crop[control.key]"
          :aria-label="control.label"
          type="range"
          :min="control.key === 'zoom' ? 1 : 0"
          :max="control.key === 'zoom' ? 3 : 100"
          :step="control.key === 'zoom' ? 0.01 : 1"
          :disabled="saving || !control.enabled"
        >
      </label>
      <AButton
        variant="text"
        :disabled="saving"
        @click="another"
      >
        Choose another image
      </AButton>
    </template>
    <template v-else>
      <div
        ref="choices"
        class="presets"
      >
        <button
          v-for="preset in presets"
          :key="preset.name"
          type="button"
          data-tid="image-preset"
          data-dialog-initial
          :disabled="loading"
          @click="choose(preset.url)"
        >
          <img
            :src="preset.url"
            :class="{ round: kind === 'picture' }"
            alt=""
          >
          {{ preset.name }}
        </button>
      </div>
      <p id="image-limits">
        JPEG, PNG or WebP up to 8 MB. We’ll crop it here and save a private
        {{ width }} × {{ height }} JPEG up to 72 KB. Presets are saved as stills.
      </p>
      <input
        ref="fileInput"
        type="file"
        hidden
        :aria-label="'Choose Profile ' + kind"
        accept="image/png,image/jpeg,image/webp"
        @change="select"
      >
      <AButton
        icon="plus"
        aria-describedby="image-limits"
        :disabled="loading"
        @click="fileInput?.click()"
      >
        Choose your own
      </AButton>
    </template>
    <span
      v-if="loading"
      role="status"
    >Opening image…</span>
    <span
      v-if="error"
      class="image-error"
      role="alert"
    >{{ error }}</span>
    <template #actions>
      <AButton
        v-if="canRemove && !editing && !removing"
        variant="text"
        class="remove"
        :disabled="loading"
        @click="removing = true"
      >
        Remove
      </AButton>
      <AButton
        data-dialog-cancel
        :disabled="saving"
        @click="cancel"
      >
        Cancel
      </AButton>
      <AButton
        v-if="editing || removing"
        variant="primary"
        write
        :loading="saving"
        :disabled="saving || loading"
        @click="save"
      >
        Save
      </AButton>
    </template>
  </ADialog>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onBeforeUnmount, ref, watch, type PropType } from 'vue'
import { accountsApi } from '../../services/account-api'
import AButton from '../../ui/AButton.vue'
import ADialog from '../../ui/ADialog.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from './page-state'

type Kind = 'picture' | 'banner'
const scenes = ['Contours', 'Life', 'Overgrowth', 'Swarm', 'Tesseract', 'Art']
const prefix = 'data:image/jpeg;base64,'
const initial = () => ({ x: 50, y: 50, zoom: 1 })

function jpeg (canvas: HTMLCanvasElement) {
  for (const quality of [0.9, 0.8, 0.65, 0.5, 0.35, 0.2]) {
    const url = canvas.toDataURL('image/jpeg', quality)
    if (url.startsWith(prefix) && url.length - prefix.length <= 96000) return url
  }
  throw new Error('Image too large')
}

export default defineComponent({
  name: 'ProfileImages',
  components: { AButton, ADialog },
  props: { kind: { type: String as PropType<Kind | null>, default: null } },
  emits: ['close'],
  setup (props, { emit }) {
    const page = useAccountPage()
    const account = computed(() => page.me.value?.account)
    const canRemove = computed(() => props.kind && account.value?.images?.[props.kind])
    const choices = ref<HTMLElement>()
    const fileInput = ref<HTMLInputElement>()
    const canvas = ref<HTMLCanvasElement>()
    const width = computed(() => props.kind === 'banner' ? 1200 : 256)
    const height = computed(() => props.kind === 'banner' ? 400 : 256)
    const crop = ref(initial())
    const loading = ref(false)
    const saving = ref(false)
    const removing = ref(false)
    const error = ref('')
    const theme = ref('dark')
    const presets = computed(() => scenes.map(name => ({
      name,
      url: `/vendor/muon3d-scenes/stills/${name.toLowerCase()}/banner-show-${theme.value}.webp`
    })))
    const source = ref<{ width: number, height: number } | null>(null)
    const editing = computed(() => Boolean(source.value))
    let bitmap: ImageBitmap | undefined
    let revision = 0

    const region = computed(() => {
      if (!source.value) return null
      const { width: w, height: h } = source.value
      const scale = Math.max(width.value / w, height.value / h) * crop.value.zoom
      const sw = width.value / scale
      const sh = height.value / scale
      return { sw, sh, dx: w - sw, dy: h - sh }
    })
    const controls = computed(() => [
      { key: 'zoom', label: 'Zoom', enabled: true },
      { key: 'x', label: 'Horizontal position', enabled: (region.value?.dx ?? 0) > 0.01 },
      { key: 'y', label: 'Vertical position', enabled: (region.value?.dy ?? 0) > 0.01 }
    ] as const)

    function draw () {
      if (!region.value || !bitmap || !canvas.value) return
      const context = canvas.value.getContext('2d', { alpha: false })
      if (!context) throw new Error('No preview')
      const { sw, sh, dx, dy } = region.value
      context.clearRect(0, 0, width.value, height.value)
      context.drawImage(bitmap, dx * crop.value.x / 100, dy * crop.value.y / 100, sw, sh, 0, 0, width.value, height.value)
    }
    watch(crop, draw, { deep: true })

    function reset () {
      revision++
      bitmap?.close()
      bitmap = undefined
      source.value = null
      crop.value = initial()
      loading.value = removing.value = false
      error.value = ''
      theme.value = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
    }
    watch(() => props.kind, reset)
    onBeforeUnmount(reset)

    function another () {
      reset()
      nextTick(() => choices.value?.querySelector('button')?.focus())
    }

    function cancel () {
      if (saving.value) return
      reset()
      emit('close')
    }

    async function choose (input: File | string) {
      if (loading.value || saving.value) return
      const request = ++revision
      loading.value = true
      error.value = ''
      try {
        let file: Blob
        if (typeof input === 'string') {
          const response = await fetch(input)
          if (!response.ok) throw new Error()
          file = await response.blob()
        } else file = input
        if (revision !== request) return
        if (file.size > 8 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error()
        const decoded = await createImageBitmap(file)
        if (revision !== request) {
          decoded.close()
          return
        }
        bitmap = decoded
        source.value = { width: decoded.width, height: decoded.height }
        await nextTick()
        draw()
        canvas.value?.parentElement?.querySelector('input')?.focus()
      } catch {
        if (request !== revision) return
        reset()
        error.value = 'Choose a JPEG, PNG or WebP image up to 8 MB that can be opened.'
      } finally {
        if (request === revision) loading.value = false
      }
    }

    function select (event: Event) {
      const input = event.target as HTMLInputElement
      const file = input.files?.[0]
      input.value = ''
      if (file) choose(file)
    }

    async function save () {
      const target = account.value
      const kind = props.kind
      if (!target || !kind || saving.value || loading.value || page.writesDisabled.value) return
      let url: string | null = null
      if (!removing.value) {
        if (!canvas.value || !bitmap) return
        try {
          url = jpeg(canvas.value)
        } catch {
          error.value = 'This crop is too large to save. Try a different crop or image.'
          return
        }
      }
      saving.value = true
      error.value = ''
      try {
        const images = await accountsApi.updateImage(kind, url)
        if (target.id !== account.value?.id) return
        account.value.images = images
        reset()
        emit('close')
        showToast({ kind: 'success', text: 'Profile updated.' })
      } catch {
        error.value = 'Could not save the image. Try again.'
      } finally {
        saving.value = false
      }
    }
    return { choices, fileInput, canvas, presets, crop, width, height, controls, loading, saving, removing, editing, error, canRemove, choose, select, cancel, another, save }
  }
})
</script>

<style scoped>
.presets { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.presets button {
  display: grid;
  justify-items: center;
  gap: 6px;
  min-width: 0;
  padding: 6px 2px;
  border: 1px solid transparent;
  background: none;
  border-radius: var(--m3d-radius-md);
  cursor: pointer;
  color: var(--m3d-text);
  font: 500 12px / 1.4 var(--m3d-font-sans);
}
.presets button:hover, .presets button:focus-visible { background: var(--m3d-fill); border-color: var(--m3d-accent-text); }
.presets img { width: 100%; height: 66px; object-fit: cover; border-radius: 8px; }
.presets .round { width: min(66px, 100%); aspect-ratio: 1; height: auto; border-radius: 50%; }
.preview { display: block; width: 100%; height: auto; margin: auto; border-radius: var(--m3d-radius-md); }
.preview--round { width: min(200px, 100%); border-radius: 50%; }
.adjust { display: grid; align-items: center; grid-template-columns: 42% 1fr; gap: 10px; }
.adjust input { width: 100%; min-width: 0; margin: 0; accent-color: var(--m3d-accent-text); }
.remove { margin-right: auto; }
.image-error { color: var(--m3d-danger); }
p { margin: 0; }
</style>
