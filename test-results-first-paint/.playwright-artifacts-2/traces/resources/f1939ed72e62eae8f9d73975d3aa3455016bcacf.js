import { defaultState } from "/src/store/wait/state.ts";
export const mutations = {
  /**
   * Reset state
   */
  setReset(state) {
    Object.assign(state, defaultState());
  },
  /**
   * Add a wait, ensuring we don't add dupes.
   */
  setAddWait(state, payload) {
    const i = state.waits.indexOf(payload);
    if (i === -1) state.waits.push(payload);
  },
  /**
   * Remove a wait, if found.
   */
  setRemoveWait(state, payload) {
    const i = state.waits.indexOf(payload);
    if (i !== -1) state.waits.splice(i, 1);
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbIm11dGF0aW9ucy50cyJdLCJzb3VyY2VzQ29udGVudCI6WyJpbXBvcnQgdHlwZSB7IE11dGF0aW9uVHJlZSB9IGZyb20gJ3Z1ZXgnXG5pbXBvcnQgdHlwZSB7IFdhaXRTdGF0ZSB9IGZyb20gJy4vdHlwZXMnXG5pbXBvcnQgeyBkZWZhdWx0U3RhdGUgfSBmcm9tICcuL3N0YXRlJ1xuXG5leHBvcnQgY29uc3QgbXV0YXRpb25zOiBNdXRhdGlvblRyZWU8V2FpdFN0YXRlPiA9IHtcbiAgLyoqXG4gICAqIFJlc2V0IHN0YXRlXG4gICAqL1xuICBzZXRSZXNldCAoc3RhdGUpIHtcbiAgICBPYmplY3QuYXNzaWduKHN0YXRlLCBkZWZhdWx0U3RhdGUoKSlcbiAgfSxcblxuICAvKipcbiAgICogQWRkIGEgd2FpdCwgZW5zdXJpbmcgd2UgZG9uJ3QgYWRkIGR1cGVzLlxuICAgKi9cbiAgc2V0QWRkV2FpdCAoc3RhdGUsIHBheWxvYWQpIHtcbiAgICBjb25zdCBpID0gc3RhdGUud2FpdHMuaW5kZXhPZihwYXlsb2FkKVxuICAgIGlmIChpID09PSAtMSkgc3RhdGUud2FpdHMucHVzaChwYXlsb2FkKVxuICB9LFxuXG4gIC8qKlxuICAgKiBSZW1vdmUgYSB3YWl0LCBpZiBmb3VuZC5cbiAgICovXG4gIHNldFJlbW92ZVdhaXQgKHN0YXRlLCBwYXlsb2FkKSB7XG4gICAgY29uc3QgaSA9IHN0YXRlLndhaXRzLmluZGV4T2YocGF5bG9hZClcbiAgICBpZiAoaSAhPT0gLTEpIHN0YXRlLndhaXRzLnNwbGljZShpLCAxKVxuICB9XG59XG4iXSwibWFwcGluZ3MiOiJBQUVBLFNBQVMsb0JBQW9CO0FBRXRCLGFBQU0sWUFBcUM7QUFBQTtBQUFBO0FBQUE7QUFBQSxFQUloRCxTQUFVLE9BQU87QUFDZixXQUFPLE9BQU8sT0FBTyxhQUFhLENBQUM7QUFBQSxFQUNyQztBQUFBO0FBQUE7QUFBQTtBQUFBLEVBS0EsV0FBWSxPQUFPLFNBQVM7QUFDMUIsVUFBTSxJQUFJLE1BQU0sTUFBTSxRQUFRLE9BQU87QUFDckMsUUFBSSxNQUFNLEdBQUksT0FBTSxNQUFNLEtBQUssT0FBTztBQUFBLEVBQ3hDO0FBQUE7QUFBQTtBQUFBO0FBQUEsRUFLQSxjQUFlLE9BQU8sU0FBUztBQUM3QixVQUFNLElBQUksTUFBTSxNQUFNLFFBQVEsT0FBTztBQUNyQyxRQUFJLE1BQU0sR0FBSSxPQUFNLE1BQU0sT0FBTyxHQUFHLENBQUM7QUFBQSxFQUN2QztBQUNGOyIsIm5hbWVzIjpbXX0=