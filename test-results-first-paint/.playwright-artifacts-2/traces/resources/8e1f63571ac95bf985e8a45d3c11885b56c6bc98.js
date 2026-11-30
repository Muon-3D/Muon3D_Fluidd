import { defaultState } from "/src/store/socket/state.ts";
export const mutations = {
  /**
   * Reset state
   */
  setReset(state) {
    Object.assign(state, defaultState());
  },
  setSocketOpen(state, payload) {
    if (state.open !== payload) state.open = payload;
    if (state.disconnecting) state.disconnecting = false;
  },
  setSocketConnecting(state, payload) {
    if (state.connecting !== payload) state.connecting = payload;
  },
  setSocketStalled(state, payload) {
    if (state.stalled !== payload) state.stalled = payload;
  },
  setSocketReadyState(state, payload) {
    state.ready = payload;
  },
  setAcceptNotifications(state, payload) {
    state.acceptingNotifications = payload;
  },
  setSocketDisconnecting(state, payload) {
    state.disconnecting = payload;
  },
  setApiConnected(state, payload) {
    state.apiConnected = payload;
  },
  setConnectionId(state, payload) {
    state.connectionId = payload;
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbIm11dGF0aW9ucy50cyJdLCJzb3VyY2VzQ29udGVudCI6WyJpbXBvcnQgdHlwZSB7IE11dGF0aW9uVHJlZSB9IGZyb20gJ3Z1ZXgnXG5pbXBvcnQgdHlwZSB7IFNvY2tldFN0YXRlIH0gZnJvbSAnLi90eXBlcydcbmltcG9ydCB7IGRlZmF1bHRTdGF0ZSB9IGZyb20gJy4vc3RhdGUnXG5cbmV4cG9ydCBjb25zdCBtdXRhdGlvbnM6IE11dGF0aW9uVHJlZTxTb2NrZXRTdGF0ZT4gPSB7XG4gIC8qKlxuICAgKiBSZXNldCBzdGF0ZVxuICAgKi9cbiAgc2V0UmVzZXQgKHN0YXRlKSB7XG4gICAgT2JqZWN0LmFzc2lnbihzdGF0ZSwgZGVmYXVsdFN0YXRlKCkpXG4gIH0sXG5cbiAgc2V0U29ja2V0T3BlbiAoc3RhdGUsIHBheWxvYWQpIHtcbiAgICBpZiAoc3RhdGUub3BlbiAhPT0gcGF5bG9hZCkgc3RhdGUub3BlbiA9IHBheWxvYWRcbiAgICBpZiAoc3RhdGUuZGlzY29ubmVjdGluZykgc3RhdGUuZGlzY29ubmVjdGluZyA9IGZhbHNlXG4gIH0sXG5cbiAgc2V0U29ja2V0Q29ubmVjdGluZyAoc3RhdGUsIHBheWxvYWQpIHtcbiAgICBpZiAoc3RhdGUuY29ubmVjdGluZyAhPT0gcGF5bG9hZCkgc3RhdGUuY29ubmVjdGluZyA9IHBheWxvYWRcbiAgfSxcblxuICBzZXRTb2NrZXRTdGFsbGVkIChzdGF0ZSwgcGF5bG9hZDogYm9vbGVhbikge1xuICAgIGlmIChzdGF0ZS5zdGFsbGVkICE9PSBwYXlsb2FkKSBzdGF0ZS5zdGFsbGVkID0gcGF5bG9hZFxuICB9LFxuXG4gIHNldFNvY2tldFJlYWR5U3RhdGUgKHN0YXRlLCBwYXlsb2FkKSB7XG4gICAgc3RhdGUucmVhZHkgPSBwYXlsb2FkXG4gIH0sXG5cbiAgc2V0QWNjZXB0Tm90aWZpY2F0aW9ucyAoc3RhdGUsIHBheWxvYWQpIHtcbiAgICBzdGF0ZS5hY2NlcHRpbmdOb3RpZmljYXRpb25zID0gcGF5bG9hZFxuICB9LFxuXG4gIHNldFNvY2tldERpc2Nvbm5lY3RpbmcgKHN0YXRlLCBwYXlsb2FkKSB7XG4gICAgc3RhdGUuZGlzY29ubmVjdGluZyA9IHBheWxvYWRcbiAgfSxcblxuICBzZXRBcGlDb25uZWN0ZWQgKHN0YXRlLCBwYXlsb2FkKSB7XG4gICAgc3RhdGUuYXBpQ29ubmVjdGVkID0gcGF5bG9hZFxuICB9LFxuXG4gIHNldENvbm5lY3Rpb25JZCAoc3RhdGUsIHBheWxvYWQpIHtcbiAgICBzdGF0ZS5jb25uZWN0aW9uSWQgPSBwYXlsb2FkXG4gIH1cbn1cbiJdLCJtYXBwaW5ncyI6IkFBRUEsU0FBUyxvQkFBb0I7QUFFdEIsYUFBTSxZQUF1QztBQUFBO0FBQUE7QUFBQTtBQUFBLEVBSWxELFNBQVUsT0FBTztBQUNmLFdBQU8sT0FBTyxPQUFPLGFBQWEsQ0FBQztBQUFBLEVBQ3JDO0FBQUEsRUFFQSxjQUFlLE9BQU8sU0FBUztBQUM3QixRQUFJLE1BQU0sU0FBUyxRQUFTLE9BQU0sT0FBTztBQUN6QyxRQUFJLE1BQU0sY0FBZSxPQUFNLGdCQUFnQjtBQUFBLEVBQ2pEO0FBQUEsRUFFQSxvQkFBcUIsT0FBTyxTQUFTO0FBQ25DLFFBQUksTUFBTSxlQUFlLFFBQVMsT0FBTSxhQUFhO0FBQUEsRUFDdkQ7QUFBQSxFQUVBLGlCQUFrQixPQUFPLFNBQWtCO0FBQ3pDLFFBQUksTUFBTSxZQUFZLFFBQVMsT0FBTSxVQUFVO0FBQUEsRUFDakQ7QUFBQSxFQUVBLG9CQUFxQixPQUFPLFNBQVM7QUFDbkMsVUFBTSxRQUFRO0FBQUEsRUFDaEI7QUFBQSxFQUVBLHVCQUF3QixPQUFPLFNBQVM7QUFDdEMsVUFBTSx5QkFBeUI7QUFBQSxFQUNqQztBQUFBLEVBRUEsdUJBQXdCLE9BQU8sU0FBUztBQUN0QyxVQUFNLGdCQUFnQjtBQUFBLEVBQ3hCO0FBQUEsRUFFQSxnQkFBaUIsT0FBTyxTQUFTO0FBQy9CLFVBQU0sZUFBZTtBQUFBLEVBQ3ZCO0FBQUEsRUFFQSxnQkFBaUIsT0FBTyxTQUFTO0FBQy9CLFVBQU0sZUFBZTtBQUFBLEVBQ3ZCO0FBQ0Y7IiwibmFtZXMiOltdfQ==