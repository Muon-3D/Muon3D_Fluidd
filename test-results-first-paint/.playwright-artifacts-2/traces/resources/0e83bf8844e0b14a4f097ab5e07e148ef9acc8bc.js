import { SocketActions } from "/src/api/socketActions.ts";
import { Globals } from "/src/globals.ts";
export const actions = {
  /**
   * Reset our store
   */
  async reset({ commit }) {
    commit("setReset");
  },
  async initLayout({ commit }, payload) {
    commit("setInitLayout", payload);
  },
  async onLayoutChange({ commit, state }, payload) {
    const layout = state.layouts[payload.name];
    if (layout || payload.name.startsWith("dashboard")) {
      commit("setLayoutChange", payload);
      await SocketActions.serverWrite(
        Globals.MOONRAKER_DB.fluidd.ROOTS.layout.name + ".layouts",
        state.layouts
      );
    }
  },
  async onUpdateConfig({ commit, state, dispatch }, payload) {
    let containers = state.layouts[payload.name];
    if (!containers) {
      dispatch("onLayoutChange", { name: payload.name, value: state.layouts.dashboard });
      containers = state.layouts[payload.name];
    }
    if (containers) {
      for (const container in containers) {
        const i = containers[container].findIndex((layout) => layout.id === payload.value.id);
        if (i >= 0) {
          commit("setUpdateConfig", { name: payload.name, container, i, value: payload.value });
          await SocketActions.serverWrite(
            Globals.MOONRAKER_DB.fluidd.ROOTS.layout.name + `.layouts.${payload.name}.${container}`,
            state.layouts[payload.name][container]
          );
        }
      }
    }
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImFjdGlvbnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHR5cGUgeyBBY3Rpb25UcmVlIH0gZnJvbSAndnVleCdcbmltcG9ydCB0eXBlIHsgTGF5b3V0Q29uZmlnLCBMYXlvdXRTdGF0ZSB9IGZyb20gJy4vdHlwZXMnXG5pbXBvcnQgdHlwZSB7IFJvb3RTdGF0ZSB9IGZyb20gJy4uL3R5cGVzJ1xuaW1wb3J0IHsgU29ja2V0QWN0aW9ucyB9IGZyb20gJ0AvYXBpL3NvY2tldEFjdGlvbnMnXG5pbXBvcnQgeyBHbG9iYWxzIH0gZnJvbSAnQC9nbG9iYWxzJ1xuXG5leHBvcnQgY29uc3QgYWN0aW9uczogQWN0aW9uVHJlZTxMYXlvdXRTdGF0ZSwgUm9vdFN0YXRlPiA9IHtcbiAgLyoqXG4gICAqIFJlc2V0IG91ciBzdG9yZVxuICAgKi9cbiAgYXN5bmMgcmVzZXQgKHsgY29tbWl0IH0pIHtcbiAgICBjb21taXQoJ3NldFJlc2V0JylcbiAgfSxcblxuICBhc3luYyBpbml0TGF5b3V0ICh7IGNvbW1pdCB9LCBwYXlsb2FkOiBMYXlvdXRTdGF0ZSkge1xuICAgIGNvbW1pdCgnc2V0SW5pdExheW91dCcsIHBheWxvYWQpXG4gIH0sXG5cbiAgYXN5bmMgb25MYXlvdXRDaGFuZ2UgKHsgY29tbWl0LCBzdGF0ZSB9LCBwYXlsb2FkOiB7IG5hbWU6IHN0cmluZzsgdmFsdWU6IExheW91dENvbmZpZyB9KSB7XG4gICAgY29uc3QgbGF5b3V0ID0gc3RhdGUubGF5b3V0c1twYXlsb2FkLm5hbWVdXG4gICAgaWYgKGxheW91dCB8fCBwYXlsb2FkLm5hbWUuc3RhcnRzV2l0aCgnZGFzaGJvYXJkJykpIHtcbiAgICAgIGNvbW1pdCgnc2V0TGF5b3V0Q2hhbmdlJywgcGF5bG9hZClcbiAgICAgIGF3YWl0IFNvY2tldEFjdGlvbnMuc2VydmVyV3JpdGUoXG4gICAgICAgIEdsb2JhbHMuTU9PTlJBS0VSX0RCLmZsdWlkZC5ST09UUy5sYXlvdXQubmFtZSArICcubGF5b3V0cycsXG4gICAgICAgIHN0YXRlLmxheW91dHNcbiAgICAgIClcbiAgICB9XG4gIH0sXG5cbiAgYXN5bmMgb25VcGRhdGVDb25maWcgKHsgY29tbWl0LCBzdGF0ZSwgZGlzcGF0Y2ggfSwgcGF5bG9hZDogeyBuYW1lOiBzdHJpbmc7IHZhbHVlOiBMYXlvdXRDb25maWcgfSkge1xuICAgIGxldCBjb250YWluZXJzID0gc3RhdGUubGF5b3V0c1twYXlsb2FkLm5hbWVdXG4gICAgaWYgKCFjb250YWluZXJzKSB7XG4gICAgICAvLyB1c2VyL2RldmljZSBzcGVjaWZpYyBsYXlvdXQgZG9lc24ndCBleGlzdCB5ZXQsIHNvIHdlIGNyZWF0ZSBpdFxuICAgICAgZGlzcGF0Y2goJ29uTGF5b3V0Q2hhbmdlJywgeyBuYW1lOiBwYXlsb2FkLm5hbWUsIHZhbHVlOiBzdGF0ZS5sYXlvdXRzLmRhc2hib2FyZCB9KVxuICAgICAgY29udGFpbmVycyA9IHN0YXRlLmxheW91dHNbcGF5bG9hZC5uYW1lXVxuICAgIH1cblxuICAgIGlmIChjb250YWluZXJzKSB7XG4gICAgICBmb3IgKGNvbnN0IGNvbnRhaW5lciBpbiBjb250YWluZXJzKSB7XG4gICAgICAgIGNvbnN0IGkgPSBjb250YWluZXJzW2NvbnRhaW5lcl0uZmluZEluZGV4KGxheW91dCA9PiBsYXlvdXQuaWQgPT09IHBheWxvYWQudmFsdWUuaWQpXG4gICAgICAgIGlmIChpID49IDApIHtcbiAgICAgICAgICBjb21taXQoJ3NldFVwZGF0ZUNvbmZpZycsIHsgbmFtZTogcGF5bG9hZC5uYW1lLCBjb250YWluZXIsIGksIHZhbHVlOiBwYXlsb2FkLnZhbHVlIH0pXG4gICAgICAgICAgYXdhaXQgU29ja2V0QWN0aW9ucy5zZXJ2ZXJXcml0ZShcbiAgICAgICAgICAgIEdsb2JhbHMuTU9PTlJBS0VSX0RCLmZsdWlkZC5ST09UUy5sYXlvdXQubmFtZSArIGAubGF5b3V0cy4ke3BheWxvYWQubmFtZX0uJHtjb250YWluZXJ9YCxcbiAgICAgICAgICAgIHN0YXRlLmxheW91dHNbcGF5bG9hZC5uYW1lXVtjb250YWluZXJdXG4gICAgICAgICAgKVxuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuICB9XG59XG4iXSwibWFwcGluZ3MiOiJBQUdBLFNBQVMscUJBQXFCO0FBQzlCLFNBQVMsZUFBZTtBQUVqQixhQUFNLFVBQThDO0FBQUE7QUFBQTtBQUFBO0FBQUEsRUFJekQsTUFBTSxNQUFPLEVBQUUsT0FBTyxHQUFHO0FBQ3ZCLFdBQU8sVUFBVTtBQUFBLEVBQ25CO0FBQUEsRUFFQSxNQUFNLFdBQVksRUFBRSxPQUFPLEdBQUcsU0FBc0I7QUFDbEQsV0FBTyxpQkFBaUIsT0FBTztBQUFBLEVBQ2pDO0FBQUEsRUFFQSxNQUFNLGVBQWdCLEVBQUUsUUFBUSxNQUFNLEdBQUcsU0FBZ0Q7QUFDdkYsVUFBTSxTQUFTLE1BQU0sUUFBUSxRQUFRLElBQUk7QUFDekMsUUFBSSxVQUFVLFFBQVEsS0FBSyxXQUFXLFdBQVcsR0FBRztBQUNsRCxhQUFPLG1CQUFtQixPQUFPO0FBQ2pDLFlBQU0sY0FBYztBQUFBLFFBQ2xCLFFBQVEsYUFBYSxPQUFPLE1BQU0sT0FBTyxPQUFPO0FBQUEsUUFDaEQsTUFBTTtBQUFBLE1BQ1I7QUFBQSxJQUNGO0FBQUEsRUFDRjtBQUFBLEVBRUEsTUFBTSxlQUFnQixFQUFFLFFBQVEsT0FBTyxTQUFTLEdBQUcsU0FBZ0Q7QUFDakcsUUFBSSxhQUFhLE1BQU0sUUFBUSxRQUFRLElBQUk7QUFDM0MsUUFBSSxDQUFDLFlBQVk7QUFFZixlQUFTLGtCQUFrQixFQUFFLE1BQU0sUUFBUSxNQUFNLE9BQU8sTUFBTSxRQUFRLFVBQVUsQ0FBQztBQUNqRixtQkFBYSxNQUFNLFFBQVEsUUFBUSxJQUFJO0FBQUEsSUFDekM7QUFFQSxRQUFJLFlBQVk7QUFDZCxpQkFBVyxhQUFhLFlBQVk7QUFDbEMsY0FBTSxJQUFJLFdBQVcsU0FBUyxFQUFFLFVBQVUsWUFBVSxPQUFPLE9BQU8sUUFBUSxNQUFNLEVBQUU7QUFDbEYsWUFBSSxLQUFLLEdBQUc7QUFDVixpQkFBTyxtQkFBbUIsRUFBRSxNQUFNLFFBQVEsTUFBTSxXQUFXLEdBQUcsT0FBTyxRQUFRLE1BQU0sQ0FBQztBQUNwRixnQkFBTSxjQUFjO0FBQUEsWUFDbEIsUUFBUSxhQUFhLE9BQU8sTUFBTSxPQUFPLE9BQU8sWUFBWSxRQUFRLElBQUksSUFBSSxTQUFTO0FBQUEsWUFDckYsTUFBTSxRQUFRLFFBQVEsSUFBSSxFQUFFLFNBQVM7QUFBQSxVQUN2QztBQUFBLFFBQ0Y7QUFBQSxNQUNGO0FBQUEsSUFDRjtBQUFBLEVBQ0Y7QUFDRjsiLCJuYW1lcyI6W119