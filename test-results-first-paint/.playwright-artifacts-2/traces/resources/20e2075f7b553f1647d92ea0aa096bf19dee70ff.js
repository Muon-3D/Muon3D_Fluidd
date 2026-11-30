export const getters = {
  getActiveSpool: (state) => {
    return state.availableSpools.find((spool) => spool.id === state.activeSpool);
  },
  getActiveSpoolId: (state) => {
    return state.activeSpool;
  },
  getAvailableSpools: (state) => {
    return state.availableSpools;
  },
  getSpoolById: (state) => {
    return (id) => state.availableSpools.find((spool) => spool.id === id);
  },
  getConnected: (state) => {
    return state.connected;
  },
  getAvailable: (state) => {
    return state.connected && state.availableSpools.length;
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImdldHRlcnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHR5cGUgeyBHZXR0ZXJUcmVlIH0gZnJvbSAndnVleCdcbmltcG9ydCB0eXBlIHsgU3Bvb2wsIFNwb29sbWFuU3RhdGUgfSBmcm9tICcuL3R5cGVzJ1xuaW1wb3J0IHR5cGUgeyBSb290U3RhdGUgfSBmcm9tICcuLi90eXBlcydcblxuZXhwb3J0IGNvbnN0IGdldHRlcnM6IEdldHRlclRyZWU8U3Bvb2xtYW5TdGF0ZSwgUm9vdFN0YXRlPiA9IHtcbiAgZ2V0QWN0aXZlU3Bvb2w6IChzdGF0ZSkgPT4ge1xuICAgIHJldHVybiBzdGF0ZS5hdmFpbGFibGVTcG9vbHMuZmluZChzcG9vbCA9PiBzcG9vbC5pZCA9PT0gc3RhdGUuYWN0aXZlU3Bvb2wpXG4gIH0sXG5cbiAgZ2V0QWN0aXZlU3Bvb2xJZDogKHN0YXRlKSA9PiB7XG4gICAgcmV0dXJuIHN0YXRlLmFjdGl2ZVNwb29sXG4gIH0sXG5cbiAgZ2V0QXZhaWxhYmxlU3Bvb2xzOiAoc3RhdGUpID0+IHtcbiAgICByZXR1cm4gc3RhdGUuYXZhaWxhYmxlU3Bvb2xzXG4gIH0sXG5cbiAgZ2V0U3Bvb2xCeUlkOiAoc3RhdGUpID0+IHtcbiAgICByZXR1cm4gKGlkOiBudW1iZXIpID0+IHN0YXRlLmF2YWlsYWJsZVNwb29scy5maW5kKChzcG9vbDogU3Bvb2wpID0+IHNwb29sLmlkID09PSBpZClcbiAgfSxcblxuICBnZXRDb25uZWN0ZWQ6IChzdGF0ZSkgPT4ge1xuICAgIHJldHVybiBzdGF0ZS5jb25uZWN0ZWRcbiAgfSxcblxuICBnZXRBdmFpbGFibGU6IChzdGF0ZSkgPT4ge1xuICAgIHJldHVybiBzdGF0ZS5jb25uZWN0ZWQgJiYgc3RhdGUuYXZhaWxhYmxlU3Bvb2xzLmxlbmd0aFxuICB9XG59XG4iXSwibWFwcGluZ3MiOiJBQUlPLGFBQU0sVUFBZ0Q7QUFBQSxFQUMzRCxnQkFBZ0IsQ0FBQyxVQUFVO0FBQ3pCLFdBQU8sTUFBTSxnQkFBZ0IsS0FBSyxXQUFTLE1BQU0sT0FBTyxNQUFNLFdBQVc7QUFBQSxFQUMzRTtBQUFBLEVBRUEsa0JBQWtCLENBQUMsVUFBVTtBQUMzQixXQUFPLE1BQU07QUFBQSxFQUNmO0FBQUEsRUFFQSxvQkFBb0IsQ0FBQyxVQUFVO0FBQzdCLFdBQU8sTUFBTTtBQUFBLEVBQ2Y7QUFBQSxFQUVBLGNBQWMsQ0FBQyxVQUFVO0FBQ3ZCLFdBQU8sQ0FBQyxPQUFlLE1BQU0sZ0JBQWdCLEtBQUssQ0FBQyxVQUFpQixNQUFNLE9BQU8sRUFBRTtBQUFBLEVBQ3JGO0FBQUEsRUFFQSxjQUFjLENBQUMsVUFBVTtBQUN2QixXQUFPLE1BQU07QUFBQSxFQUNmO0FBQUEsRUFFQSxjQUFjLENBQUMsVUFBVTtBQUN2QixXQUFPLE1BQU0sYUFBYSxNQUFNLGdCQUFnQjtBQUFBLEVBQ2xEO0FBQ0Y7IiwibmFtZXMiOltdfQ==