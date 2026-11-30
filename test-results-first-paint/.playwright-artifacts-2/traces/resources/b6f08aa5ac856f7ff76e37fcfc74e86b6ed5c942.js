import { SocketActions } from "/src/api/socketActions.ts";
export const actions = {
  /**
   * Reset our store
   */
  async reset({ commit }) {
    commit("setReset");
  },
  /**
   * Inits moonraker component
   */
  async init() {
    SocketActions.serverAnnouncementsList();
  },
  async onAnnouncementsList({ commit }, payload) {
    if (payload) {
      commit("setAnnouncementsList", payload);
    }
  },
  async onAnnouncementUpdate({ commit }, payload) {
    if (payload) {
      commit("setAnnouncementsList", payload);
    }
  },
  async onAnnouncementDismissed({ commit }, payload) {
    if (payload) {
      commit("setAnnouncementDismissed", { entry_id: payload.entry_id, dismissed: true });
    }
  },
  async onAnnouncementWake({ commit }, payload) {
    if (payload) {
      commit("setAnnouncementDismissed", { entry_id: payload.entry_id, dismissed: false });
    }
  },
  async dismiss(_, payload) {
    SocketActions.serverAnnouncementsDismiss(payload.entry_id, payload.wake_time);
  },
  async dismissAll({ state }) {
    const entries = [...state.entries];
    entries.forEach(async (entry) => await SocketActions.serverAnnouncementsDismiss(entry.entry_id));
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImFjdGlvbnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHR5cGUgeyBBY3Rpb25UcmVlIH0gZnJvbSAndnVleCdcbmltcG9ydCB0eXBlIHsgQW5ub3VuY2VtZW50c1N0YXRlLCBBbm5vdW5jZW1lbnQgfSBmcm9tICcuL3R5cGVzJ1xuaW1wb3J0IHR5cGUgeyBSb290U3RhdGUgfSBmcm9tICcuLi90eXBlcydcbmltcG9ydCB7IFNvY2tldEFjdGlvbnMgfSBmcm9tICdAL2FwaS9zb2NrZXRBY3Rpb25zJ1xuXG5leHBvcnQgY29uc3QgYWN0aW9uczogQWN0aW9uVHJlZTxBbm5vdW5jZW1lbnRzU3RhdGUsIFJvb3RTdGF0ZT4gPSB7XG4gIC8qKlxuICAgKiBSZXNldCBvdXIgc3RvcmVcbiAgICovXG4gIGFzeW5jIHJlc2V0ICh7IGNvbW1pdCB9KSB7XG4gICAgY29tbWl0KCdzZXRSZXNldCcpXG4gIH0sXG5cbiAgLyoqXG4gICAqIEluaXRzIG1vb25yYWtlciBjb21wb25lbnRcbiAgICovXG4gIGFzeW5jIGluaXQgKCkge1xuICAgIFNvY2tldEFjdGlvbnMuc2VydmVyQW5ub3VuY2VtZW50c0xpc3QoKVxuICB9LFxuXG4gIGFzeW5jIG9uQW5ub3VuY2VtZW50c0xpc3QgKHsgY29tbWl0IH0sIHBheWxvYWQpIHtcbiAgICBpZiAocGF5bG9hZCkge1xuICAgICAgY29tbWl0KCdzZXRBbm5vdW5jZW1lbnRzTGlzdCcsIHBheWxvYWQpXG4gICAgfVxuICB9LFxuXG4gIGFzeW5jIG9uQW5ub3VuY2VtZW50VXBkYXRlICh7IGNvbW1pdCB9LCBwYXlsb2FkKSB7XG4gICAgaWYgKHBheWxvYWQpIHtcbiAgICAgIGNvbW1pdCgnc2V0QW5ub3VuY2VtZW50c0xpc3QnLCBwYXlsb2FkKVxuICAgIH1cbiAgfSxcblxuICBhc3luYyBvbkFubm91bmNlbWVudERpc21pc3NlZCAoeyBjb21taXQgfSwgcGF5bG9hZCkge1xuICAgIGlmIChwYXlsb2FkKSB7XG4gICAgICBjb21taXQoJ3NldEFubm91bmNlbWVudERpc21pc3NlZCcsIHsgZW50cnlfaWQ6IHBheWxvYWQuZW50cnlfaWQsIGRpc21pc3NlZDogdHJ1ZSB9KVxuICAgIH1cbiAgfSxcblxuICBhc3luYyBvbkFubm91bmNlbWVudFdha2UgKHsgY29tbWl0IH0sIHBheWxvYWQpIHtcbiAgICBpZiAocGF5bG9hZCkge1xuICAgICAgY29tbWl0KCdzZXRBbm5vdW5jZW1lbnREaXNtaXNzZWQnLCB7IGVudHJ5X2lkOiBwYXlsb2FkLmVudHJ5X2lkLCBkaXNtaXNzZWQ6IGZhbHNlIH0pXG4gICAgfVxuICB9LFxuXG4gIGFzeW5jIGRpc21pc3MgKF8sIHBheWxvYWQpIHtcbiAgICBTb2NrZXRBY3Rpb25zLnNlcnZlckFubm91bmNlbWVudHNEaXNtaXNzKHBheWxvYWQuZW50cnlfaWQsIHBheWxvYWQud2FrZV90aW1lKVxuICB9LFxuXG4gIGFzeW5jIGRpc21pc3NBbGwgKHsgc3RhdGUgfSkge1xuICAgIGNvbnN0IGVudHJpZXMgPSBbLi4uc3RhdGUuZW50cmllc11cblxuICAgIGVudHJpZXMuZm9yRWFjaChhc3luYyAoZW50cnk6IEFubm91bmNlbWVudCkgPT4gYXdhaXQgU29ja2V0QWN0aW9ucy5zZXJ2ZXJBbm5vdW5jZW1lbnRzRGlzbWlzcyhlbnRyeS5lbnRyeV9pZCkpXG4gIH1cbn1cbiJdLCJtYXBwaW5ncyI6IkFBR0EsU0FBUyxxQkFBcUI7QUFFdkIsYUFBTSxVQUFxRDtBQUFBO0FBQUE7QUFBQTtBQUFBLEVBSWhFLE1BQU0sTUFBTyxFQUFFLE9BQU8sR0FBRztBQUN2QixXQUFPLFVBQVU7QUFBQSxFQUNuQjtBQUFBO0FBQUE7QUFBQTtBQUFBLEVBS0EsTUFBTSxPQUFRO0FBQ1osa0JBQWMsd0JBQXdCO0FBQUEsRUFDeEM7QUFBQSxFQUVBLE1BQU0sb0JBQXFCLEVBQUUsT0FBTyxHQUFHLFNBQVM7QUFDOUMsUUFBSSxTQUFTO0FBQ1gsYUFBTyx3QkFBd0IsT0FBTztBQUFBLElBQ3hDO0FBQUEsRUFDRjtBQUFBLEVBRUEsTUFBTSxxQkFBc0IsRUFBRSxPQUFPLEdBQUcsU0FBUztBQUMvQyxRQUFJLFNBQVM7QUFDWCxhQUFPLHdCQUF3QixPQUFPO0FBQUEsSUFDeEM7QUFBQSxFQUNGO0FBQUEsRUFFQSxNQUFNLHdCQUF5QixFQUFFLE9BQU8sR0FBRyxTQUFTO0FBQ2xELFFBQUksU0FBUztBQUNYLGFBQU8sNEJBQTRCLEVBQUUsVUFBVSxRQUFRLFVBQVUsV0FBVyxLQUFLLENBQUM7QUFBQSxJQUNwRjtBQUFBLEVBQ0Y7QUFBQSxFQUVBLE1BQU0sbUJBQW9CLEVBQUUsT0FBTyxHQUFHLFNBQVM7QUFDN0MsUUFBSSxTQUFTO0FBQ1gsYUFBTyw0QkFBNEIsRUFBRSxVQUFVLFFBQVEsVUFBVSxXQUFXLE1BQU0sQ0FBQztBQUFBLElBQ3JGO0FBQUEsRUFDRjtBQUFBLEVBRUEsTUFBTSxRQUFTLEdBQUcsU0FBUztBQUN6QixrQkFBYywyQkFBMkIsUUFBUSxVQUFVLFFBQVEsU0FBUztBQUFBLEVBQzlFO0FBQUEsRUFFQSxNQUFNLFdBQVksRUFBRSxNQUFNLEdBQUc7QUFDM0IsVUFBTSxVQUFVLENBQUMsR0FBRyxNQUFNLE9BQU87QUFFakMsWUFBUSxRQUFRLE9BQU8sVUFBd0IsTUFBTSxjQUFjLDJCQUEyQixNQUFNLFFBQVEsQ0FBQztBQUFBLEVBQy9HO0FBQ0Y7IiwibmFtZXMiOltdfQ==