<template>
  <v-menu
    left
    offset-y
  >
    <template #activator="{ on, attrs }">
      <button
        type="button"
        class="tile__menu"
        :aria-label="`Options for ${name}`"
        v-bind="attrs"
        @click.stop
        v-on="on"
      >
        <frame-icon name="more" />
      </button>
    </template>
    <v-list dense>
      <v-list-item
        v-for="a in actions"
        :key="a.id"
        :disabled="a.disabled"
        :data-action="a.id"
        @click="$emit('action', a.id)"
      >
        <v-list-item-icon class="mr-3">
          <v-icon
            small
            :color="a.danger ? 'error' : undefined"
          >
            {{ a.icon }}
          </v-icon>
        </v-list-item-icon>
        <v-list-item-content>
          <v-list-item-title :class="{ 'error--text': a.danger }">
            {{ a.label }}
          </v-list-item-title>
          <v-list-item-subtitle v-if="a.hint">
            {{ a.hint }}
          </v-list-item-subtitle>
        </v-list-item-content>
      </v-list-item>
    </v-list>
  </v-menu>
</template>

<script lang="ts">
import { Component, Prop, Vue } from 'vue-property-decorator'
import type { CardAction } from '@/services/muon-cloud/directory'

@Component
export default class TileActions extends Vue {
  @Prop({ type: String, required: true }) readonly name!: string
  @Prop({ type: Array, required: true }) readonly actions!: CardAction[]
}
</script>
