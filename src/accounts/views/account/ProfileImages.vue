<template>
  <ACard
    title="Profile images"
    class="prof-span"
  >
    <ARow
      v-for="kind in kinds"
      :key="kind"
      :title="labels[kind]"
      help="JPEG, PNG or WebP up to 8 MB. Only visible in your account."
    >
      <div class="image-actions">
        <input
          :aria-label="'Choose ' + labels[kind]"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          :disabled="blocked"
          @change="select(kind, $event)"
        >
        <AButton
          v-if="images[kind]"
          size="sm"
          write
          :disabled="blocked"
          @click="edit(kind, null)"
        >
          Remove
        </AButton>
      </div>
    </ARow>
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
    </p>
    <ADialog
      :open="!!draft"
      :title="draft ? labels[draft.kind] : ''"
      @close="cancel"
    >
      <img
        v-if="draft && draft.url"
        class="preview"
        :class="draft.kind"
        :src="draft.url"
        alt="Cropped preview"
      >
      <p v-else>
        Remove this image?
      </p>
      <template #actions>
        <AButton
          data-dialog-cancel
          :disabled="busy"
          @click="cancel"
        >
          Cancel
        </AButton>
        <AButton
          variant="primary"
          write
          :loading="busy"
          @click="save"
        >
          Save
        </AButton>
      </template>
    </ADialog>
  </ACard>
</template>
<script lang="ts">
import { computed, defineComponent, ref } from 'vue'
import { accountsApi } from '../../services/account-api'
import AButton from '../../ui/AButton.vue'
import ACard from '../../ui/ACard.vue'
import ADialog from '../../ui/ADialog.vue'
import ARow from '../../ui/ARow.vue'
import { showToast } from '../../ui/toast'
import { useAccountPage } from './page-state'

const kinds = ['picture', 'banner'] as const
type Kind = typeof kinds[number]

async function crop (kind: Kind, file: File) {
  if (file.size > 8 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error()
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const w = canvas.width = kind === 'banner' ? 1200 : 256
    const h = canvas.height = kind === 'banner' ? 300 : 256
    const scale = Math.max(w / bitmap.width, h / bitmap.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error()
    ctx.drawImage(bitmap, (w - bitmap.width * scale) / 2, (h - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale)
    for (const quality of [0.88, 0.7, 0.5, 0.3]) {
      const url = canvas.toDataURL('image/jpeg', quality)
      if (url.length <= 96000) return url
    }
    throw new Error()
  } finally {
    bitmap.close()
  }
}

export default defineComponent({
  components: { AButton, ACard, ADialog, ARow },
  setup () {
    const page = useAccountPage()
    const images = computed(() => page.me.value?.account.images ?? {})
    const draft = ref<{ kind: Kind, url: string | null } | null>(null)
    const error = ref('')
    const busy = ref(false)
    const blocked = computed(() => busy.value || page.writesDisabled.value || !page.me.value)
    function cancel () { if (!busy.value) draft.value = null }
    function edit (kind: Kind, url: string | null) {
      error.value = ''
      draft.value = { kind, url }
    }
    async function select (kind: Kind, event: Event) {
      const input = event.target as HTMLInputElement
      const file = input.files?.[0]
      input.value = ''
      if (!file) return
      busy.value = true
      try {
        edit(kind, await crop(kind, file))
      } catch {
        error.value = 'Choose a smaller JPEG, PNG or WebP image that can be opened.'
      } finally {
        busy.value = false
      }
    }
    async function save () {
      const account = page.me.value?.account
      if (!account || !draft.value || blocked.value) return
      busy.value = true
      try {
        const { kind, url } = draft.value
        account.images = await accountsApi.updateImage(kind, url)
        draft.value = null
        showToast({ kind: 'success', text: 'Profile updated.' })
      } catch {
        showToast({ kind: 'error', text: 'Could not save the image. Try again.' })
      } finally {
        busy.value = false
      }
    }
    return { kinds, labels: { banner: 'Profile banner', picture: 'Profile picture' }, images, draft, blocked, busy, error, select, edit, cancel, save }
  }
})
</script>
<style scoped>
.image-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; max-width: 100%; }
input { width: 100%; max-width: 220px; color: inherit; }
.preview { display: block; max-width: 100%; margin: auto; }
.picture { border-radius: 50%; }
</style>
