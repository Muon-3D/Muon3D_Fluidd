declare module 'vue-virtual-scroller' {
  import Vue, { type PluginObject, type VueConstructor } from 'vue'

  declare const VueVirtualScroller: PluginObject<any>

  export interface DinamicScroller extends Vue {
    scrollToItem: (index: number) => void,
    scrollToBottom: () => void
  }

  export const DynamicScroller: VueConstructor
  export const DynamicScrollerItem: VueConstructor

  export default VueVirtualScroller
}
