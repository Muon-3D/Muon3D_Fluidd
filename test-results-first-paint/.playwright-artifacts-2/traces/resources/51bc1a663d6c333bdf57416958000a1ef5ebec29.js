export const getters = {
  getNotifications: (state, getters2) => {
    let notifications = [...state.notifications].sort((a, b) => {
      return b.timestamp - a.timestamp;
    });
    notifications = notifications.concat(getters2.getAnnouncementsAsNotifications);
    return [
      ...notifications.filter((n) => n.type === "error"),
      ...notifications.filter((n) => n.type !== "error")
    ];
  },
  getAnnouncementsAsNotifications: (state, getters2, rootState, rootGetters) => {
    const announcements = rootGetters["announcements/getAnnouncements"];
    return announcements.map((a) => ({
      id: a.entry_id,
      type: "announcement",
      to: a.url,
      title: a.title,
      description: a.description,
      timestamp: a.date,
      clear: true,
      merge: true
    }));
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImdldHRlcnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHR5cGUgeyBHZXR0ZXJUcmVlIH0gZnJvbSAndnVleCdcbmltcG9ydCB0eXBlIHsgQXBwTm90aWZpY2F0aW9uLCBOb3RpZmljYXRpb25zU3RhdGUgfSBmcm9tICcuL3R5cGVzJ1xuaW1wb3J0IHR5cGUgeyBBbm5vdW5jZW1lbnQgfSBmcm9tICcuLi9hbm5vdW5jZW1lbnRzL3R5cGVzJ1xuaW1wb3J0IHR5cGUgeyBSb290U3RhdGUgfSBmcm9tICcuLi90eXBlcydcblxuZXhwb3J0IGNvbnN0IGdldHRlcnM6IEdldHRlclRyZWU8Tm90aWZpY2F0aW9uc1N0YXRlLCBSb290U3RhdGU+ID0ge1xuICBnZXROb3RpZmljYXRpb25zOiAoc3RhdGUsIGdldHRlcnMpID0+IHtcbiAgICAvLyBTb3J0IGJ5IGRhdGVzdGFtcCwgbW9zdCByZWNlbnQgZmlyc3QuXG4gICAgbGV0IG5vdGlmaWNhdGlvbnMgPSBbLi4uc3RhdGUubm90aWZpY2F0aW9uc10uc29ydCgoYSwgYikgPT4ge1xuICAgICAgcmV0dXJuIGIudGltZXN0YW1wIC0gYS50aW1lc3RhbXBcbiAgICB9KVxuXG4gICAgbm90aWZpY2F0aW9ucyA9IG5vdGlmaWNhdGlvbnMuY29uY2F0KGdldHRlcnMuZ2V0QW5ub3VuY2VtZW50c0FzTm90aWZpY2F0aW9ucylcblxuICAgIC8vIEVhc2llciB0byByZWFkLlxuICAgIHJldHVybiBbXG4gICAgICAuLi5ub3RpZmljYXRpb25zLmZpbHRlcihuID0+IG4udHlwZSA9PT0gJ2Vycm9yJyksXG4gICAgICAuLi5ub3RpZmljYXRpb25zLmZpbHRlcihuID0+IG4udHlwZSAhPT0gJ2Vycm9yJylcbiAgICBdXG4gIH0sXG5cbiAgZ2V0QW5ub3VuY2VtZW50c0FzTm90aWZpY2F0aW9uczogKHN0YXRlLCBnZXR0ZXJzLCByb290U3RhdGUsIHJvb3RHZXR0ZXJzKSA9PiB7XG4gICAgY29uc3QgYW5ub3VuY2VtZW50cyA9IHJvb3RHZXR0ZXJzWydhbm5vdW5jZW1lbnRzL2dldEFubm91bmNlbWVudHMnXVxuXG4gICAgcmV0dXJuIGFubm91bmNlbWVudHMubWFwKChhOiBBbm5vdW5jZW1lbnQpOiBBcHBOb3RpZmljYXRpb24gPT4gKHtcbiAgICAgIGlkOiBhLmVudHJ5X2lkLFxuICAgICAgdHlwZTogJ2Fubm91bmNlbWVudCcsXG4gICAgICB0bzogYS51cmwsXG4gICAgICB0aXRsZTogYS50aXRsZSxcbiAgICAgIGRlc2NyaXB0aW9uOiBhLmRlc2NyaXB0aW9uLFxuICAgICAgdGltZXN0YW1wOiBhLmRhdGUsXG4gICAgICBjbGVhcjogdHJ1ZSxcbiAgICAgIG1lcmdlOiB0cnVlXG4gICAgfSkpXG4gIH1cbn1cbiJdLCJtYXBwaW5ncyI6IkFBS08sYUFBTSxVQUFxRDtBQUFBLEVBQ2hFLGtCQUFrQixDQUFDLE9BQU9BLGFBQVk7QUFFcEMsUUFBSSxnQkFBZ0IsQ0FBQyxHQUFHLE1BQU0sYUFBYSxFQUFFLEtBQUssQ0FBQyxHQUFHLE1BQU07QUFDMUQsYUFBTyxFQUFFLFlBQVksRUFBRTtBQUFBLElBQ3pCLENBQUM7QUFFRCxvQkFBZ0IsY0FBYyxPQUFPQSxTQUFRLCtCQUErQjtBQUc1RSxXQUFPO0FBQUEsTUFDTCxHQUFHLGNBQWMsT0FBTyxPQUFLLEVBQUUsU0FBUyxPQUFPO0FBQUEsTUFDL0MsR0FBRyxjQUFjLE9BQU8sT0FBSyxFQUFFLFNBQVMsT0FBTztBQUFBLElBQ2pEO0FBQUEsRUFDRjtBQUFBLEVBRUEsaUNBQWlDLENBQUMsT0FBT0EsVUFBUyxXQUFXLGdCQUFnQjtBQUMzRSxVQUFNLGdCQUFnQixZQUFZLGdDQUFnQztBQUVsRSxXQUFPLGNBQWMsSUFBSSxDQUFDLE9BQXNDO0FBQUEsTUFDOUQsSUFBSSxFQUFFO0FBQUEsTUFDTixNQUFNO0FBQUEsTUFDTixJQUFJLEVBQUU7QUFBQSxNQUNOLE9BQU8sRUFBRTtBQUFBLE1BQ1QsYUFBYSxFQUFFO0FBQUEsTUFDZixXQUFXLEVBQUU7QUFBQSxNQUNiLE9BQU87QUFBQSxNQUNQLE9BQU87QUFBQSxJQUNULEVBQUU7QUFBQSxFQUNKO0FBQ0Y7IiwibmFtZXMiOlsiZ2V0dGVycyJdfQ==