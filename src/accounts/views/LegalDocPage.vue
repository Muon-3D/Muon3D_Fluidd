<template>
  <AuthLayout v-if="legalDocument">
    <h1
      class="auth-h1"
      tabindex="-1"
    >
      {{ legalDocument.title }}
    </h1>
    <p class="auth-text">
      {{ legalDocument.body }}
    </p>
  </AuthLayout>
  <NotFound v-else />
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import AuthLayout from '../components/AuthLayout.vue'
import { legalDocuments } from '../legal/content'
import NotFound from './NotFound.vue'

export default defineComponent({
  name: 'LegalDocPage',
  components: { AuthLayout, NotFound },
  props: {
    doc: {
      type: String,
      required: true
    }
  },
  computed: {
    legalDocument () {
      return this.doc === 'terms' || this.doc === 'privacy' ? legalDocuments[this.doc] : undefined
    }
  },
  watch: {
    legalDocument: {
      immediate: true,
      handler (value: typeof legalDocuments.terms | undefined) {
        if (value) document.title = `${value.title} · MUON3D`
      }
    }
  }
})
</script>
