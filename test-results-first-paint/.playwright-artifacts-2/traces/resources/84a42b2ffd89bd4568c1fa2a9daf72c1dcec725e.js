import { consola } from "/.vite-e2e/4291/deps/consola.js?v=9b9fafc7";
import { SocketActions } from "/src/api/socketActions.ts";
import i18n from "/src/plugins/i18n.ts";
export const actions = {
  /**
   * Reset our store
   */
  async reset({ commit }) {
    commit("setReset");
  },
  /**
   * Make a socket request to init the version component.
   */
  async init({ rootGetters }) {
    if (rootGetters["protection/isLocked"]) return;
    SocketActions.machineUpdateStatus();
  },
  /**
   * Inits any file config we may have.
   */
  async onUpdateStatus({ commit, dispatch, getters }, payload) {
    commit("setUpdateStatus", payload);
    if (getters.hasUpdates) {
      dispatch("notifications/pushNotification", {
        id: "updates-available",
        title: i18n.t("app.version.label.updates_available"),
        to: "/settings#versions",
        btnText: i18n.t("app.version.btn.view_versions"),
        type: "info",
        merge: true
      }, { root: true });
    } else {
      dispatch("notifications/clearNotification", "updates-available", { root: true });
    }
  },
  /**
   * As updates happen, we get responses here.
   */
  async onUpdateResponse({ commit }, payload) {
    commit("setUpdateResponse", payload);
  },
  /**
   * Notifications of specific updates
   */
  async onUpdatedMoonraker({ commit }, payload) {
    consola.debug("Finished updating moonraker", payload);
    SocketActions.machineUpdateStatus();
    commit("socket/setSocketDisconnecting", true, { root: true });
  },
  async onUpdatedKlipper(_, payload) {
    consola.debug("Finished updating klipper", payload);
    SocketActions.machineUpdateStatus();
  },
  async onUpdatedClient(_, payload) {
    consola.debug("Finished updating a client", payload);
    SocketActions.machineUpdateStatus();
  },
  async onUpdatedFluidd(_, payload) {
    consola.debug("Finished updating fluidd, reloading", payload);
    window.location.reload();
  },
  async onUpdatedSystem(_, payload) {
    consola.debug("Finished updating system", payload);
    SocketActions.machineUpdateStatus();
  },
  async onUpdatedAll(_, payload) {
    consola.debug("Finished updating all services", payload);
    window.location.reload();
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImFjdGlvbnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHR5cGUgeyBBY3Rpb25UcmVlIH0gZnJvbSAndnVleCdcbmltcG9ydCB7IGNvbnNvbGEgfSBmcm9tICdjb25zb2xhJ1xuaW1wb3J0IHR5cGUgeyBWZXJzaW9uU3RhdGUgfSBmcm9tICcuL3R5cGVzJ1xuaW1wb3J0IHR5cGUgeyBSb290U3RhdGUgfSBmcm9tICcuLi90eXBlcydcbmltcG9ydCB7IFNvY2tldEFjdGlvbnMgfSBmcm9tICdAL2FwaS9zb2NrZXRBY3Rpb25zJ1xuaW1wb3J0IGkxOG4gZnJvbSAnQC9wbHVnaW5zL2kxOG4nXG5cbmV4cG9ydCBjb25zdCBhY3Rpb25zOiBBY3Rpb25UcmVlPFZlcnNpb25TdGF0ZSwgUm9vdFN0YXRlPiA9IHtcbiAgLyoqXG4gICAqIFJlc2V0IG91ciBzdG9yZVxuICAgKi9cbiAgYXN5bmMgcmVzZXQgKHsgY29tbWl0IH0pIHtcbiAgICBjb21taXQoJ3NldFJlc2V0JylcbiAgfSxcblxuICAvKipcbiAgICogTWFrZSBhIHNvY2tldCByZXF1ZXN0IHRvIGluaXQgdGhlIHZlcnNpb24gY29tcG9uZW50LlxuICAgKi9cbiAgYXN5bmMgaW5pdCAoeyByb290R2V0dGVycyB9KSB7XG4gICAgLy8gTXVvbk9TIFNFQy04OiB1cGRhdGVzIGFyZSBwcm90ZWN0ZWQgYW5kIHRoaXMgYnJvd3NlciBoYXMgbm8gaWRlbnRpdHksXG4gICAgLy8gc28gdGhlIHJlcXVlc3Qgd291bGQgb25seSBiZSByZWZ1c2VkLiBUaGUgcGFuZWwgc2F5cyBzbyBpbnN0ZWFkLlxuICAgIC8vIGBwcm90ZWN0aW9uL29uU3RhdHVzYCBjYWxscyB0aGlzIGFnYWluIGlmIHRoYXQgY2hhbmdlcy5cbiAgICBpZiAocm9vdEdldHRlcnNbJ3Byb3RlY3Rpb24vaXNMb2NrZWQnXSkgcmV0dXJuXG4gICAgU29ja2V0QWN0aW9ucy5tYWNoaW5lVXBkYXRlU3RhdHVzKClcbiAgfSxcblxuICAvKipcbiAgICogSW5pdHMgYW55IGZpbGUgY29uZmlnIHdlIG1heSBoYXZlLlxuICAgKi9cbiAgYXN5bmMgb25VcGRhdGVTdGF0dXMgKHsgY29tbWl0LCBkaXNwYXRjaCwgZ2V0dGVycyB9LCBwYXlsb2FkKSB7XG4gICAgY29tbWl0KCdzZXRVcGRhdGVTdGF0dXMnLCBwYXlsb2FkKVxuXG4gICAgaWYgKGdldHRlcnMuaGFzVXBkYXRlcykge1xuICAgICAgZGlzcGF0Y2goJ25vdGlmaWNhdGlvbnMvcHVzaE5vdGlmaWNhdGlvbicsIHtcbiAgICAgICAgaWQ6ICd1cGRhdGVzLWF2YWlsYWJsZScsXG4gICAgICAgIHRpdGxlOiBpMThuLnQoJ2FwcC52ZXJzaW9uLmxhYmVsLnVwZGF0ZXNfYXZhaWxhYmxlJyksXG4gICAgICAgIHRvOiAnL3NldHRpbmdzI3ZlcnNpb25zJyxcbiAgICAgICAgYnRuVGV4dDogaTE4bi50KCdhcHAudmVyc2lvbi5idG4udmlld192ZXJzaW9ucycpLFxuICAgICAgICB0eXBlOiAnaW5mbycsXG4gICAgICAgIG1lcmdlOiB0cnVlXG4gICAgICB9LCB7IHJvb3Q6IHRydWUgfSlcbiAgICB9IGVsc2Uge1xuICAgICAgZGlzcGF0Y2goJ25vdGlmaWNhdGlvbnMvY2xlYXJOb3RpZmljYXRpb24nLCAndXBkYXRlcy1hdmFpbGFibGUnLCB7IHJvb3Q6IHRydWUgfSlcbiAgICB9XG4gIH0sXG5cbiAgLyoqXG4gICAqIEFzIHVwZGF0ZXMgaGFwcGVuLCB3ZSBnZXQgcmVzcG9uc2VzIGhlcmUuXG4gICAqL1xuICBhc3luYyBvblVwZGF0ZVJlc3BvbnNlICh7IGNvbW1pdCB9LCBwYXlsb2FkKSB7XG4gICAgY29tbWl0KCdzZXRVcGRhdGVSZXNwb25zZScsIHBheWxvYWQpXG4gIH0sXG5cbiAgLyoqXG4gICAqIE5vdGlmaWNhdGlvbnMgb2Ygc3BlY2lmaWMgdXBkYXRlc1xuICAgKi9cbiAgYXN5bmMgb25VcGRhdGVkTW9vbnJha2VyICh7IGNvbW1pdCB9LCBwYXlsb2FkKSB7XG4gICAgY29uc29sYS5kZWJ1ZygnRmluaXNoZWQgdXBkYXRpbmcgbW9vbnJha2VyJywgcGF5bG9hZClcbiAgICBTb2NrZXRBY3Rpb25zLm1hY2hpbmVVcGRhdGVTdGF0dXMoKVxuICAgIC8vIFdlIGRvIHRoaXMgYmVjYXVzZSBtb29ucmFrZXIgaXMgZXhwZWN0ZWQgdG8gcmVzdGFydC5cbiAgICBjb21taXQoJ3NvY2tldC9zZXRTb2NrZXREaXNjb25uZWN0aW5nJywgdHJ1ZSwgeyByb290OiB0cnVlIH0pXG4gIH0sXG5cbiAgYXN5bmMgb25VcGRhdGVkS2xpcHBlciAoXywgcGF5bG9hZCkge1xuICAgIGNvbnNvbGEuZGVidWcoJ0ZpbmlzaGVkIHVwZGF0aW5nIGtsaXBwZXInLCBwYXlsb2FkKVxuICAgIFNvY2tldEFjdGlvbnMubWFjaGluZVVwZGF0ZVN0YXR1cygpXG4gIH0sXG5cbiAgYXN5bmMgb25VcGRhdGVkQ2xpZW50IChfLCBwYXlsb2FkKSB7XG4gICAgY29uc29sYS5kZWJ1ZygnRmluaXNoZWQgdXBkYXRpbmcgYSBjbGllbnQnLCBwYXlsb2FkKVxuICAgIFNvY2tldEFjdGlvbnMubWFjaGluZVVwZGF0ZVN0YXR1cygpXG4gIH0sXG5cbiAgYXN5bmMgb25VcGRhdGVkRmx1aWRkIChfLCBwYXlsb2FkKSB7XG4gICAgY29uc29sYS5kZWJ1ZygnRmluaXNoZWQgdXBkYXRpbmcgZmx1aWRkLCByZWxvYWRpbmcnLCBwYXlsb2FkKVxuICAgIHdpbmRvdy5sb2NhdGlvbi5yZWxvYWQoKVxuICB9LFxuXG4gIGFzeW5jIG9uVXBkYXRlZFN5c3RlbSAoXywgcGF5bG9hZCkge1xuICAgIGNvbnNvbGEuZGVidWcoJ0ZpbmlzaGVkIHVwZGF0aW5nIHN5c3RlbScsIHBheWxvYWQpXG4gICAgU29ja2V0QWN0aW9ucy5tYWNoaW5lVXBkYXRlU3RhdHVzKClcbiAgfSxcblxuICBhc3luYyBvblVwZGF0ZWRBbGwgKF8sIHBheWxvYWQpIHtcbiAgICBjb25zb2xhLmRlYnVnKCdGaW5pc2hlZCB1cGRhdGluZyBhbGwgc2VydmljZXMnLCBwYXlsb2FkKVxuICAgIHdpbmRvdy5sb2NhdGlvbi5yZWxvYWQoKVxuICB9XG59XG4iXSwibWFwcGluZ3MiOiJBQUNBLFNBQVMsZUFBZTtBQUd4QixTQUFTLHFCQUFxQjtBQUM5QixPQUFPLFVBQVU7QUFFVixhQUFNLFVBQStDO0FBQUE7QUFBQTtBQUFBO0FBQUEsRUFJMUQsTUFBTSxNQUFPLEVBQUUsT0FBTyxHQUFHO0FBQ3ZCLFdBQU8sVUFBVTtBQUFBLEVBQ25CO0FBQUE7QUFBQTtBQUFBO0FBQUEsRUFLQSxNQUFNLEtBQU0sRUFBRSxZQUFZLEdBQUc7QUFJM0IsUUFBSSxZQUFZLHFCQUFxQixFQUFHO0FBQ3hDLGtCQUFjLG9CQUFvQjtBQUFBLEVBQ3BDO0FBQUE7QUFBQTtBQUFBO0FBQUEsRUFLQSxNQUFNLGVBQWdCLEVBQUUsUUFBUSxVQUFVLFFBQVEsR0FBRyxTQUFTO0FBQzVELFdBQU8sbUJBQW1CLE9BQU87QUFFakMsUUFBSSxRQUFRLFlBQVk7QUFDdEIsZUFBUyxrQ0FBa0M7QUFBQSxRQUN6QyxJQUFJO0FBQUEsUUFDSixPQUFPLEtBQUssRUFBRSxxQ0FBcUM7QUFBQSxRQUNuRCxJQUFJO0FBQUEsUUFDSixTQUFTLEtBQUssRUFBRSwrQkFBK0I7QUFBQSxRQUMvQyxNQUFNO0FBQUEsUUFDTixPQUFPO0FBQUEsTUFDVCxHQUFHLEVBQUUsTUFBTSxLQUFLLENBQUM7QUFBQSxJQUNuQixPQUFPO0FBQ0wsZUFBUyxtQ0FBbUMscUJBQXFCLEVBQUUsTUFBTSxLQUFLLENBQUM7QUFBQSxJQUNqRjtBQUFBLEVBQ0Y7QUFBQTtBQUFBO0FBQUE7QUFBQSxFQUtBLE1BQU0saUJBQWtCLEVBQUUsT0FBTyxHQUFHLFNBQVM7QUFDM0MsV0FBTyxxQkFBcUIsT0FBTztBQUFBLEVBQ3JDO0FBQUE7QUFBQTtBQUFBO0FBQUEsRUFLQSxNQUFNLG1CQUFvQixFQUFFLE9BQU8sR0FBRyxTQUFTO0FBQzdDLFlBQVEsTUFBTSwrQkFBK0IsT0FBTztBQUNwRCxrQkFBYyxvQkFBb0I7QUFFbEMsV0FBTyxpQ0FBaUMsTUFBTSxFQUFFLE1BQU0sS0FBSyxDQUFDO0FBQUEsRUFDOUQ7QUFBQSxFQUVBLE1BQU0saUJBQWtCLEdBQUcsU0FBUztBQUNsQyxZQUFRLE1BQU0sNkJBQTZCLE9BQU87QUFDbEQsa0JBQWMsb0JBQW9CO0FBQUEsRUFDcEM7QUFBQSxFQUVBLE1BQU0sZ0JBQWlCLEdBQUcsU0FBUztBQUNqQyxZQUFRLE1BQU0sOEJBQThCLE9BQU87QUFDbkQsa0JBQWMsb0JBQW9CO0FBQUEsRUFDcEM7QUFBQSxFQUVBLE1BQU0sZ0JBQWlCLEdBQUcsU0FBUztBQUNqQyxZQUFRLE1BQU0sdUNBQXVDLE9BQU87QUFDNUQsV0FBTyxTQUFTLE9BQU87QUFBQSxFQUN6QjtBQUFBLEVBRUEsTUFBTSxnQkFBaUIsR0FBRyxTQUFTO0FBQ2pDLFlBQVEsTUFBTSw0QkFBNEIsT0FBTztBQUNqRCxrQkFBYyxvQkFBb0I7QUFBQSxFQUNwQztBQUFBLEVBRUEsTUFBTSxhQUFjLEdBQUcsU0FBUztBQUM5QixZQUFRLE1BQU0sa0NBQWtDLE9BQU87QUFDdkQsV0FBTyxTQUFTLE9BQU87QUFBQSxFQUN6QjtBQUNGOyIsIm5hbWVzIjpbXX0=