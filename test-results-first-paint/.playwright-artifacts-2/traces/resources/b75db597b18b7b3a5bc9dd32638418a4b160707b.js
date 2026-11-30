import { defaultState } from "/src/store/gcodePreview/state.ts";
import Vue from "/.vite-e2e/4291/deps/vue.js?v=9b9fafc7";
import IsKeyOf from "/src/util/is-key-of.ts";
export const mutations = {
  /**
   * Reset state
   */
  setReset(state) {
    Object.assign(state, defaultState());
  },
  setMoves(state, payload) {
    Vue.set(state, "moves", Object.freeze(payload.map(Object.freeze)));
  },
  setLayers(state, payload) {
    Vue.set(state, "layers", Object.freeze(payload.map(Object.freeze)));
  },
  setMaxFlow(state, payload) {
    state.maxFlow = payload;
  },
  setParts(state, payload) {
    Vue.set(state, "parts", Object.freeze(payload.map(Object.freeze)));
  },
  setFile(state, file) {
    state.file = file;
  },
  clearFile(state) {
    state.file = void 0;
  },
  setViewerState(state, payload) {
    for (const key of Object.keys(state.viewer)) {
      if (IsKeyOf(key, payload) && payload[key] !== void 0) {
        Vue.set(state.viewer, key, payload[key]);
      }
    }
  },
  setParserProgress(state, payload) {
    state.parserProgress = payload;
  },
  setParserWorker(state, payload) {
    state.parserWorker = payload;
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbIm11dGF0aW9ucy50cyJdLCJzb3VyY2VzQ29udGVudCI6WyJpbXBvcnQgdHlwZSB7IE11dGF0aW9uVHJlZSB9IGZyb20gJ3Z1ZXgnXG5pbXBvcnQgeyBkZWZhdWx0U3RhdGUgfSBmcm9tICcuL3N0YXRlJ1xuaW1wb3J0IHR5cGUgeyBHY29kZVByZXZpZXdTdGF0ZSwgVmlld2VyT3B0aW9ucyB9IGZyb20gJy4vdHlwZXMnXG5pbXBvcnQgVnVlIGZyb20gJ3Z1ZSdcbmltcG9ydCB0eXBlIHsgQXBwRmlsZSB9IGZyb20gJ0Avc3RvcmUvZmlsZXMvdHlwZXMnXG5pbXBvcnQgSXNLZXlPZiBmcm9tICdAL3V0aWwvaXMta2V5LW9mJ1xuXG5leHBvcnQgY29uc3QgbXV0YXRpb25zOiBNdXRhdGlvblRyZWU8R2NvZGVQcmV2aWV3U3RhdGU+ID0ge1xuICAvKipcbiAgICogUmVzZXQgc3RhdGVcbiAgICovXG4gIHNldFJlc2V0IChzdGF0ZSkge1xuICAgIE9iamVjdC5hc3NpZ24oc3RhdGUsIGRlZmF1bHRTdGF0ZSgpKVxuICB9LFxuXG4gIHNldE1vdmVzIChzdGF0ZSwgcGF5bG9hZCkge1xuICAgIFZ1ZS5zZXQoc3RhdGUsICdtb3ZlcycsIE9iamVjdC5mcmVlemUocGF5bG9hZC5tYXAoT2JqZWN0LmZyZWV6ZSkpKVxuICB9LFxuXG4gIHNldExheWVycyAoc3RhdGUsIHBheWxvYWQpIHtcbiAgICBWdWUuc2V0KHN0YXRlLCAnbGF5ZXJzJywgT2JqZWN0LmZyZWV6ZShwYXlsb2FkLm1hcChPYmplY3QuZnJlZXplKSkpXG4gIH0sXG5cbiAgc2V0TWF4RmxvdyAoc3RhdGUsIHBheWxvYWQ6IG51bWJlciB8IG51bGwpIHtcbiAgICBzdGF0ZS5tYXhGbG93ID0gcGF5bG9hZFxuICB9LFxuXG4gIHNldFBhcnRzIChzdGF0ZSwgcGF5bG9hZCkge1xuICAgIFZ1ZS5zZXQoc3RhdGUsICdwYXJ0cycsIE9iamVjdC5mcmVlemUocGF5bG9hZC5tYXAoT2JqZWN0LmZyZWV6ZSkpKVxuICB9LFxuXG4gIHNldEZpbGUgKHN0YXRlLCBmaWxlOiBBcHBGaWxlKSB7XG4gICAgc3RhdGUuZmlsZSA9IGZpbGVcbiAgfSxcblxuICBjbGVhckZpbGUgKHN0YXRlKSB7XG4gICAgc3RhdGUuZmlsZSA9IHVuZGVmaW5lZFxuICB9LFxuXG4gIHNldFZpZXdlclN0YXRlIChzdGF0ZSwgcGF5bG9hZDogUGFydGlhbDxWaWV3ZXJPcHRpb25zPikge1xuICAgIGZvciAoY29uc3Qga2V5IG9mIE9iamVjdC5rZXlzKHN0YXRlLnZpZXdlcikpIHtcbiAgICAgIGlmIChJc0tleU9mKGtleSwgcGF5bG9hZCkgJiYgcGF5bG9hZFtrZXldICE9PSB1bmRlZmluZWQpIHtcbiAgICAgICAgVnVlLnNldChzdGF0ZS52aWV3ZXIsIGtleSwgcGF5bG9hZFtrZXldKVxuICAgICAgfVxuICAgIH1cbiAgfSxcblxuICBzZXRQYXJzZXJQcm9ncmVzcyAoc3RhdGUsIHBheWxvYWQ6IG51bWJlcikge1xuICAgIHN0YXRlLnBhcnNlclByb2dyZXNzID0gcGF5bG9hZFxuICB9LFxuXG4gIHNldFBhcnNlcldvcmtlciAoc3RhdGUsIHBheWxvYWQ6IFdvcmtlcikge1xuICAgIHN0YXRlLnBhcnNlcldvcmtlciA9IHBheWxvYWRcbiAgfVxufVxuIl0sIm1hcHBpbmdzIjoiQUFDQSxTQUFTLG9CQUFvQjtBQUU3QixPQUFPLFNBQVM7QUFFaEIsT0FBTyxhQUFhO0FBRWIsYUFBTSxZQUE2QztBQUFBO0FBQUE7QUFBQTtBQUFBLEVBSXhELFNBQVUsT0FBTztBQUNmLFdBQU8sT0FBTyxPQUFPLGFBQWEsQ0FBQztBQUFBLEVBQ3JDO0FBQUEsRUFFQSxTQUFVLE9BQU8sU0FBUztBQUN4QixRQUFJLElBQUksT0FBTyxTQUFTLE9BQU8sT0FBTyxRQUFRLElBQUksT0FBTyxNQUFNLENBQUMsQ0FBQztBQUFBLEVBQ25FO0FBQUEsRUFFQSxVQUFXLE9BQU8sU0FBUztBQUN6QixRQUFJLElBQUksT0FBTyxVQUFVLE9BQU8sT0FBTyxRQUFRLElBQUksT0FBTyxNQUFNLENBQUMsQ0FBQztBQUFBLEVBQ3BFO0FBQUEsRUFFQSxXQUFZLE9BQU8sU0FBd0I7QUFDekMsVUFBTSxVQUFVO0FBQUEsRUFDbEI7QUFBQSxFQUVBLFNBQVUsT0FBTyxTQUFTO0FBQ3hCLFFBQUksSUFBSSxPQUFPLFNBQVMsT0FBTyxPQUFPLFFBQVEsSUFBSSxPQUFPLE1BQU0sQ0FBQyxDQUFDO0FBQUEsRUFDbkU7QUFBQSxFQUVBLFFBQVMsT0FBTyxNQUFlO0FBQzdCLFVBQU0sT0FBTztBQUFBLEVBQ2Y7QUFBQSxFQUVBLFVBQVcsT0FBTztBQUNoQixVQUFNLE9BQU87QUFBQSxFQUNmO0FBQUEsRUFFQSxlQUFnQixPQUFPLFNBQWlDO0FBQ3RELGVBQVcsT0FBTyxPQUFPLEtBQUssTUFBTSxNQUFNLEdBQUc7QUFDM0MsVUFBSSxRQUFRLEtBQUssT0FBTyxLQUFLLFFBQVEsR0FBRyxNQUFNLFFBQVc7QUFDdkQsWUFBSSxJQUFJLE1BQU0sUUFBUSxLQUFLLFFBQVEsR0FBRyxDQUFDO0FBQUEsTUFDekM7QUFBQSxJQUNGO0FBQUEsRUFDRjtBQUFBLEVBRUEsa0JBQW1CLE9BQU8sU0FBaUI7QUFDekMsVUFBTSxpQkFBaUI7QUFBQSxFQUN6QjtBQUFBLEVBRUEsZ0JBQWlCLE9BQU8sU0FBaUI7QUFDdkMsVUFBTSxlQUFlO0FBQUEsRUFDdkI7QUFDRjsiLCJuYW1lcyI6W119