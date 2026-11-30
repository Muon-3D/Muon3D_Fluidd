import { defaultState } from "/src/store/mesh/state.ts";
export const mutations = {
  /**
   * Reset state
   */
  setReset(state) {
    Object.assign(state, defaultState());
  },
  setMatrix(state, payload) {
    state.matrix = payload;
  },
  setScale(state, payload) {
    state.scale = payload;
  },
  setBoxScale(state, payload) {
    state.boxScale = payload;
  },
  setWireframe(state, payload) {
    state.wireframe = payload;
  },
  setFlatSurface(state, payload) {
    state.flatSurface = payload;
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbIm11dGF0aW9ucy50cyJdLCJzb3VyY2VzQ29udGVudCI6WyJpbXBvcnQgdHlwZSB7IE11dGF0aW9uVHJlZSB9IGZyb20gJ3Z1ZXgnXG5pbXBvcnQgeyBkZWZhdWx0U3RhdGUgfSBmcm9tICcuL3N0YXRlJ1xuaW1wb3J0IHR5cGUgeyBNZXNoU3RhdGUgfSBmcm9tICcuL3R5cGVzJ1xuXG5leHBvcnQgY29uc3QgbXV0YXRpb25zOiBNdXRhdGlvblRyZWU8TWVzaFN0YXRlPiA9IHtcbiAgLyoqXG4gICAqIFJlc2V0IHN0YXRlXG4gICAqL1xuICBzZXRSZXNldCAoc3RhdGUpIHtcbiAgICBPYmplY3QuYXNzaWduKHN0YXRlLCBkZWZhdWx0U3RhdGUoKSlcbiAgfSxcblxuICBzZXRNYXRyaXggKHN0YXRlLCBwYXlsb2FkKSB7XG4gICAgc3RhdGUubWF0cml4ID0gcGF5bG9hZFxuICB9LFxuXG4gIHNldFNjYWxlIChzdGF0ZSwgcGF5bG9hZCkge1xuICAgIHN0YXRlLnNjYWxlID0gcGF5bG9hZFxuICB9LFxuXG4gIHNldEJveFNjYWxlIChzdGF0ZSwgcGF5bG9hZCkge1xuICAgIHN0YXRlLmJveFNjYWxlID0gcGF5bG9hZFxuICB9LFxuXG4gIHNldFdpcmVmcmFtZSAoc3RhdGUsIHBheWxvYWQpIHtcbiAgICBzdGF0ZS53aXJlZnJhbWUgPSBwYXlsb2FkXG4gIH0sXG5cbiAgc2V0RmxhdFN1cmZhY2UgKHN0YXRlLCBwYXlsb2FkKSB7XG4gICAgc3RhdGUuZmxhdFN1cmZhY2UgPSBwYXlsb2FkXG4gIH1cbn1cbiJdLCJtYXBwaW5ncyI6IkFBQ0EsU0FBUyxvQkFBb0I7QUFHdEIsYUFBTSxZQUFxQztBQUFBO0FBQUE7QUFBQTtBQUFBLEVBSWhELFNBQVUsT0FBTztBQUNmLFdBQU8sT0FBTyxPQUFPLGFBQWEsQ0FBQztBQUFBLEVBQ3JDO0FBQUEsRUFFQSxVQUFXLE9BQU8sU0FBUztBQUN6QixVQUFNLFNBQVM7QUFBQSxFQUNqQjtBQUFBLEVBRUEsU0FBVSxPQUFPLFNBQVM7QUFDeEIsVUFBTSxRQUFRO0FBQUEsRUFDaEI7QUFBQSxFQUVBLFlBQWEsT0FBTyxTQUFTO0FBQzNCLFVBQU0sV0FBVztBQUFBLEVBQ25CO0FBQUEsRUFFQSxhQUFjLE9BQU8sU0FBUztBQUM1QixVQUFNLFlBQVk7QUFBQSxFQUNwQjtBQUFBLEVBRUEsZUFBZ0IsT0FBTyxTQUFTO0FBQzlCLFVBQU0sY0FBYztBQUFBLEVBQ3RCO0FBQ0Y7IiwibmFtZXMiOltdfQ==