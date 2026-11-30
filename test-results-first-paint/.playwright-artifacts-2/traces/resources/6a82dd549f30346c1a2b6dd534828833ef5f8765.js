import { SocketActions } from "/src/api/socketActions.ts";
export const actions = {
  async reset({ commit }) {
    commit("setReset");
  },
  async init() {
    SocketActions.serverJobQueueStatus();
  },
  async onJobQueueStatus({ commit }, payload) {
    if (payload) {
      commit("setQueueState", payload.queue_state);
      commit("setQueuedJobs", payload.queued_jobs);
    }
  },
  async onJobQueueChanged({ commit }, payload) {
    if (payload) {
      const { queue_state, updated_queue } = payload;
      if (queue_state) {
        commit("setQueueState", queue_state);
      }
      if (updated_queue !== void 0 && updated_queue !== null) {
        commit("setQueuedJobs", updated_queue);
      }
    }
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImFjdGlvbnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHR5cGUgeyBBY3Rpb25UcmVlIH0gZnJvbSAndnVleCdcbmltcG9ydCB0eXBlIHsgSm9iUXVldWVTdGF0ZSwgUXVldWVkSm9iLCBRdWV1ZVN0YXRlIH0gZnJvbSAnLi90eXBlcydcbmltcG9ydCB0eXBlIHsgUm9vdFN0YXRlIH0gZnJvbSAnLi4vdHlwZXMnXG5pbXBvcnQgeyBTb2NrZXRBY3Rpb25zIH0gZnJvbSAnQC9hcGkvc29ja2V0QWN0aW9ucydcblxuZXhwb3J0IGNvbnN0IGFjdGlvbnM6IEFjdGlvblRyZWU8Sm9iUXVldWVTdGF0ZSwgUm9vdFN0YXRlPiA9IHtcbiAgYXN5bmMgcmVzZXQgKHsgY29tbWl0IH0pIHtcbiAgICBjb21taXQoJ3NldFJlc2V0JylcbiAgfSxcblxuICBhc3luYyBpbml0ICgpIHtcbiAgICBTb2NrZXRBY3Rpb25zLnNlcnZlckpvYlF1ZXVlU3RhdHVzKClcbiAgfSxcblxuICBhc3luYyBvbkpvYlF1ZXVlU3RhdHVzICh7IGNvbW1pdCB9LCBwYXlsb2FkIDogeyBxdWV1ZV9zdGF0ZTogUXVldWVTdGF0ZSwgcXVldWVkX2pvYnM6IFF1ZXVlZEpvYltdIH0pIHtcbiAgICBpZiAocGF5bG9hZCkge1xuICAgICAgY29tbWl0KCdzZXRRdWV1ZVN0YXRlJywgcGF5bG9hZC5xdWV1ZV9zdGF0ZSlcbiAgICAgIGNvbW1pdCgnc2V0UXVldWVkSm9icycsIHBheWxvYWQucXVldWVkX2pvYnMpXG4gICAgfVxuICB9LFxuXG4gIGFzeW5jIG9uSm9iUXVldWVDaGFuZ2VkICh7IGNvbW1pdCB9LCBwYXlsb2FkIDogeyBhY3Rpb246IHN0cmluZywgcXVldWVfc3RhdGU/OiBRdWV1ZVN0YXRlLCB1cGRhdGVkX3F1ZXVlPzogUXVldWVkSm9iW10gfCBudWxsIH0pIHtcbiAgICBpZiAocGF5bG9hZCkge1xuICAgICAgY29uc3QgeyBxdWV1ZV9zdGF0ZSwgdXBkYXRlZF9xdWV1ZSB9ID0gcGF5bG9hZFxuXG4gICAgICBpZiAocXVldWVfc3RhdGUpIHtcbiAgICAgICAgY29tbWl0KCdzZXRRdWV1ZVN0YXRlJywgcXVldWVfc3RhdGUpXG4gICAgICB9XG5cbiAgICAgIGlmICh1cGRhdGVkX3F1ZXVlICE9PSB1bmRlZmluZWQgJiYgdXBkYXRlZF9xdWV1ZSAhPT0gbnVsbCkge1xuICAgICAgICBjb21taXQoJ3NldFF1ZXVlZEpvYnMnLCB1cGRhdGVkX3F1ZXVlKVxuICAgICAgfVxuICAgIH1cbiAgfVxufVxuIl0sIm1hcHBpbmdzIjoiQUFHQSxTQUFTLHFCQUFxQjtBQUV2QixhQUFNLFVBQWdEO0FBQUEsRUFDM0QsTUFBTSxNQUFPLEVBQUUsT0FBTyxHQUFHO0FBQ3ZCLFdBQU8sVUFBVTtBQUFBLEVBQ25CO0FBQUEsRUFFQSxNQUFNLE9BQVE7QUFDWixrQkFBYyxxQkFBcUI7QUFBQSxFQUNyQztBQUFBLEVBRUEsTUFBTSxpQkFBa0IsRUFBRSxPQUFPLEdBQUcsU0FBaUU7QUFDbkcsUUFBSSxTQUFTO0FBQ1gsYUFBTyxpQkFBaUIsUUFBUSxXQUFXO0FBQzNDLGFBQU8saUJBQWlCLFFBQVEsV0FBVztBQUFBLElBQzdDO0FBQUEsRUFDRjtBQUFBLEVBRUEsTUFBTSxrQkFBbUIsRUFBRSxPQUFPLEdBQUcsU0FBNEY7QUFDL0gsUUFBSSxTQUFTO0FBQ1gsWUFBTSxFQUFFLGFBQWEsY0FBYyxJQUFJO0FBRXZDLFVBQUksYUFBYTtBQUNmLGVBQU8saUJBQWlCLFdBQVc7QUFBQSxNQUNyQztBQUVBLFVBQUksa0JBQWtCLFVBQWEsa0JBQWtCLE1BQU07QUFDekQsZUFBTyxpQkFBaUIsYUFBYTtBQUFBLE1BQ3ZDO0FBQUEsSUFDRjtBQUFBLEVBQ0Y7QUFDRjsiLCJuYW1lcyI6W119