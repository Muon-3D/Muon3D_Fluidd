export const getters = {
  /**
   * Indicates if our socket is connected / open.
   */
  getConnectionState: (state) => {
    return state.open;
  },
  /**
   * Indicates if our socket is attempting to connect still..
   */
  getConnectingState: (state) => {
    return state.connecting;
  },
  getApiConnected: (state) => {
    return state.apiConnected;
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImdldHRlcnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHR5cGUgeyBHZXR0ZXJUcmVlIH0gZnJvbSAndnVleCdcbmltcG9ydCB0eXBlIHsgU29ja2V0U3RhdGUgfSBmcm9tICcuL3R5cGVzJ1xuaW1wb3J0IHR5cGUgeyBSb290U3RhdGUgfSBmcm9tICcuLi90eXBlcydcblxuZXhwb3J0IGNvbnN0IGdldHRlcnM6IEdldHRlclRyZWU8U29ja2V0U3RhdGUsIFJvb3RTdGF0ZT4gPSB7XG4gIC8qKlxuICAgKiBJbmRpY2F0ZXMgaWYgb3VyIHNvY2tldCBpcyBjb25uZWN0ZWQgLyBvcGVuLlxuICAgKi9cbiAgZ2V0Q29ubmVjdGlvblN0YXRlOiAoc3RhdGUpOiBib29sZWFuID0+IHtcbiAgICByZXR1cm4gc3RhdGUub3BlblxuICB9LFxuXG4gIC8qKlxuICAgKiBJbmRpY2F0ZXMgaWYgb3VyIHNvY2tldCBpcyBhdHRlbXB0aW5nIHRvIGNvbm5lY3Qgc3RpbGwuLlxuICAgKi9cbiAgZ2V0Q29ubmVjdGluZ1N0YXRlOiAoc3RhdGUpOiBib29sZWFuID0+IHtcbiAgICByZXR1cm4gc3RhdGUuY29ubmVjdGluZ1xuICB9LFxuXG4gIGdldEFwaUNvbm5lY3RlZDogKHN0YXRlKSA9PiB7XG4gICAgcmV0dXJuIHN0YXRlLmFwaUNvbm5lY3RlZFxuICB9XG59XG4iXSwibWFwcGluZ3MiOiJBQUlPLGFBQU0sVUFBOEM7QUFBQTtBQUFBO0FBQUE7QUFBQSxFQUl6RCxvQkFBb0IsQ0FBQyxVQUFtQjtBQUN0QyxXQUFPLE1BQU07QUFBQSxFQUNmO0FBQUE7QUFBQTtBQUFBO0FBQUEsRUFLQSxvQkFBb0IsQ0FBQyxVQUFtQjtBQUN0QyxXQUFPLE1BQU07QUFBQSxFQUNmO0FBQUEsRUFFQSxpQkFBaUIsQ0FBQyxVQUFVO0FBQzFCLFdBQU8sTUFBTTtBQUFBLEVBQ2Y7QUFDRjsiLCJuYW1lcyI6W119