// vitest.config.ts
import path from "path";
import vue from "file:///C:/Users/jack/muonos-fluidd-overhaul/node_modules/@vitejs/plugin-vue2/dist/index.mjs";
import content from "file:///C:/Users/jack/muonos-fluidd-overhaul/node_modules/@originjs/vite-plugin-content/dist/mjs/index.js";
import Components from "file:///C:/Users/jack/muonos-fluidd-overhaul/node_modules/unplugin-vue-components/dist/vite.js";
import { VuetifyResolver } from "file:///C:/Users/jack/muonos-fluidd-overhaul/node_modules/unplugin-vue-components/dist/resolvers.js";
import { defineConfig } from "file:///C:/Users/jack/muonos-fluidd-overhaul/node_modules/vitest/dist/config.js";
var __vite_injected_original_dirname = "C:\\Users\\jack\\fluidd-ble-seg";
var pwaRegisterStub = {
  name: "pwa-register-stub",
  resolveId: (id) => id === "virtual:pwa-register" ? "\0virtual:pwa-register" : void 0,
  load: (id) => id === "\0virtual:pwa-register" ? "export function registerSW () { return () => Promise.resolve() }" : void 0
};
var vitest_config_default = defineConfig({
  plugins: [pwaRegisterStub, vue(), content(), Components({
    dts: false,
    dirs: ["src/components/common", "src/components/layout", "src/components/ui"],
    resolvers: [VuetifyResolver()]
  })],
  css: {
    preprocessorOptions: {
      scss: { additionalData: '@import "@/scss/variables";\n' },
      sass: { additionalData: '@import "@/scss/variables.scss"\n' }
    }
  },
  envPrefix: ["VUE_", "VITE_"],
  resolve: { alias: { "@": path.resolve(__vite_injected_original_dirname, "./src") } },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./tests/unit/setup.ts"],
    alias: [{ find: /^vue$/, replacement: "vue/dist/vue.runtime.common.js" }],
    pool: "forks",
    maxWorkers: 1,
    minWorkers: 1,
    testTimeout: 6e4
  }
});
export {
  vitest_config_default as default
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsidml0ZXN0LmNvbmZpZy50cyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsiY29uc3QgX192aXRlX2luamVjdGVkX29yaWdpbmFsX2Rpcm5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXGphY2tcXFxcZmx1aWRkLWJsZS1zZWdcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZmlsZW5hbWUgPSBcIkM6XFxcXFVzZXJzXFxcXGphY2tcXFxcZmx1aWRkLWJsZS1zZWdcXFxcdml0ZXN0LmNvbmZpZy50c1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9pbXBvcnRfbWV0YV91cmwgPSBcImZpbGU6Ly8vQzovVXNlcnMvamFjay9mbHVpZGQtYmxlLXNlZy92aXRlc3QuY29uZmlnLnRzXCI7aW1wb3J0IHBhdGggZnJvbSAncGF0aCdcclxuaW1wb3J0IHZ1ZSBmcm9tICdAdml0ZWpzL3BsdWdpbi12dWUyJ1xyXG5pbXBvcnQgY29udGVudCBmcm9tICdAb3JpZ2luanMvdml0ZS1wbHVnaW4tY29udGVudCdcclxuaW1wb3J0IENvbXBvbmVudHMgZnJvbSAndW5wbHVnaW4tdnVlLWNvbXBvbmVudHMvdml0ZSdcclxuaW1wb3J0IHsgVnVldGlmeVJlc29sdmVyIH0gZnJvbSAndW5wbHVnaW4tdnVlLWNvbXBvbmVudHMvcmVzb2x2ZXJzJ1xyXG5pbXBvcnQgeyBkZWZpbmVDb25maWcgfSBmcm9tICd2aXRlc3QvY29uZmlnJ1xyXG5cclxuLy8gdml0ZS1wbHVnaW4tcHdhIHN1cHBsaWVzIHZpcnR1YWw6cHdhLXJlZ2lzdGVyLCBhbmQgdW5pdCB0ZXN0cyBkb24ndCBsb2FkIGl0LlxyXG4vLyBSZWdpc3RlclNlcnZpY2VXb3JrZXIudnVlIGltcG9ydHMgaXQsIHNvIGEgc3BlYyB0aGF0IGltcG9ydHMgQXBwLnZ1ZSBuZWVkcyBhIHN0YW5kLWluLlxyXG5jb25zdCBwd2FSZWdpc3RlclN0dWIgPSB7XHJcbiAgbmFtZTogJ3B3YS1yZWdpc3Rlci1zdHViJyxcclxuICByZXNvbHZlSWQ6IChpZDogc3RyaW5nKSA9PiBpZCA9PT0gJ3ZpcnR1YWw6cHdhLXJlZ2lzdGVyJyA/ICdcXDB2aXJ0dWFsOnB3YS1yZWdpc3RlcicgOiB1bmRlZmluZWQsXHJcbiAgbG9hZDogKGlkOiBzdHJpbmcpID0+IGlkID09PSAnXFwwdmlydHVhbDpwd2EtcmVnaXN0ZXInID8gJ2V4cG9ydCBmdW5jdGlvbiByZWdpc3RlclNXICgpIHsgcmV0dXJuICgpID0+IFByb21pc2UucmVzb2x2ZSgpIH0nIDogdW5kZWZpbmVkXHJcbn1cclxuXHJcbi8vIEtlZXAgdW5pdCB0ZXN0cyBpbmRlcGVuZGVudCBvZiBWaXRlJ3MgZGV2ZWxvcG1lbnQgc2VydmVyIGFuZCBwcm9kdWN0aW9uIGJ1aWxkIHBsdWdpbnMuXHJcbmV4cG9ydCBkZWZhdWx0IGRlZmluZUNvbmZpZyh7XHJcbiAgcGx1Z2luczogW3B3YVJlZ2lzdGVyU3R1YiwgdnVlKCksIGNvbnRlbnQoKSwgQ29tcG9uZW50cyh7XHJcbiAgICBkdHM6IGZhbHNlLFxyXG4gICAgZGlyczogWydzcmMvY29tcG9uZW50cy9jb21tb24nLCAnc3JjL2NvbXBvbmVudHMvbGF5b3V0JywgJ3NyYy9jb21wb25lbnRzL3VpJ10sXHJcbiAgICByZXNvbHZlcnM6IFtWdWV0aWZ5UmVzb2x2ZXIoKV1cclxuICB9KV0sXHJcbiAgY3NzOiB7XHJcbiAgICBwcmVwcm9jZXNzb3JPcHRpb25zOiB7XHJcbiAgICAgIHNjc3M6IHsgYWRkaXRpb25hbERhdGE6ICdAaW1wb3J0IFwiQC9zY3NzL3ZhcmlhYmxlc1wiO1xcbicgfSxcclxuICAgICAgc2FzczogeyBhZGRpdGlvbmFsRGF0YTogJ0BpbXBvcnQgXCJAL3Njc3MvdmFyaWFibGVzLnNjc3NcIlxcbicgfVxyXG4gICAgfVxyXG4gIH0sXHJcbiAgZW52UHJlZml4OiBbJ1ZVRV8nLCAnVklURV8nXSxcclxuICByZXNvbHZlOiB7IGFsaWFzOiB7ICdAJzogcGF0aC5yZXNvbHZlKF9fZGlybmFtZSwgJy4vc3JjJykgfSB9LFxyXG4gIHRlc3Q6IHtcclxuICAgIGdsb2JhbHM6IHRydWUsXHJcbiAgICBlbnZpcm9ubWVudDogJ2pzZG9tJyxcclxuICAgIHNldHVwRmlsZXM6IFsnLi90ZXN0cy91bml0L3NldHVwLnRzJ10sXHJcbiAgICBhbGlhczogW3sgZmluZDogL152dWUkLywgcmVwbGFjZW1lbnQ6ICd2dWUvZGlzdC92dWUucnVudGltZS5jb21tb24uanMnIH1dLFxyXG4gICAgcG9vbDogJ2ZvcmtzJyxcclxuICAgIG1heFdvcmtlcnM6IDEsXHJcbiAgICBtaW5Xb3JrZXJzOiAxLFxyXG4gICAgdGVzdFRpbWVvdXQ6IDYwMDAwXHJcbiAgfVxyXG59KVxyXG4iXSwKICAibWFwcGluZ3MiOiAiO0FBQWtSLE9BQU8sVUFBVTtBQUNuUyxPQUFPLFNBQVM7QUFDaEIsT0FBTyxhQUFhO0FBQ3BCLE9BQU8sZ0JBQWdCO0FBQ3ZCLFNBQVMsdUJBQXVCO0FBQ2hDLFNBQVMsb0JBQW9CO0FBTDdCLElBQU0sbUNBQW1DO0FBU3pDLElBQU0sa0JBQWtCO0FBQUEsRUFDdEIsTUFBTTtBQUFBLEVBQ04sV0FBVyxDQUFDLE9BQWUsT0FBTyx5QkFBeUIsMkJBQTJCO0FBQUEsRUFDdEYsTUFBTSxDQUFDLE9BQWUsT0FBTywyQkFBMkIscUVBQXFFO0FBQy9IO0FBR0EsSUFBTyx3QkFBUSxhQUFhO0FBQUEsRUFDMUIsU0FBUyxDQUFDLGlCQUFpQixJQUFJLEdBQUcsUUFBUSxHQUFHLFdBQVc7QUFBQSxJQUN0RCxLQUFLO0FBQUEsSUFDTCxNQUFNLENBQUMseUJBQXlCLHlCQUF5QixtQkFBbUI7QUFBQSxJQUM1RSxXQUFXLENBQUMsZ0JBQWdCLENBQUM7QUFBQSxFQUMvQixDQUFDLENBQUM7QUFBQSxFQUNGLEtBQUs7QUFBQSxJQUNILHFCQUFxQjtBQUFBLE1BQ25CLE1BQU0sRUFBRSxnQkFBZ0IsZ0NBQWdDO0FBQUEsTUFDeEQsTUFBTSxFQUFFLGdCQUFnQixvQ0FBb0M7QUFBQSxJQUM5RDtBQUFBLEVBQ0Y7QUFBQSxFQUNBLFdBQVcsQ0FBQyxRQUFRLE9BQU87QUFBQSxFQUMzQixTQUFTLEVBQUUsT0FBTyxFQUFFLEtBQUssS0FBSyxRQUFRLGtDQUFXLE9BQU8sRUFBRSxFQUFFO0FBQUEsRUFDNUQsTUFBTTtBQUFBLElBQ0osU0FBUztBQUFBLElBQ1QsYUFBYTtBQUFBLElBQ2IsWUFBWSxDQUFDLHVCQUF1QjtBQUFBLElBQ3BDLE9BQU8sQ0FBQyxFQUFFLE1BQU0sU0FBUyxhQUFhLGlDQUFpQyxDQUFDO0FBQUEsSUFDeEUsTUFBTTtBQUFBLElBQ04sWUFBWTtBQUFBLElBQ1osWUFBWTtBQUFBLElBQ1osYUFBYTtBQUFBLEVBQ2Y7QUFDRixDQUFDOyIsCiAgIm5hbWVzIjogW10KfQo=
