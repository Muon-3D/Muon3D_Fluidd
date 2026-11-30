const _tempWaitExpr = /^(?:ok\s+)?(?:b|t\d+):\d+\.\d+ \/\d+\.+\d+/i;
export const getters = {
  /**
   * Return a list of all available console entries, filtered appropriately.
   */
  getConsoleEntries: (state, getters2, rootState) => {
    const hideTempWaits = rootState.config.uiSettings.general.hideTempWaits ?? true;
    const items = state.console.filter((entry) => {
      return (!entry.time || entry.time * 1e3 > state.lastCleared) && (!hideTempWaits || !_tempWaitExpr.test(entry.message)) && !state.consoleFilters.some((f, i) => f.enabled && state.consoleFiltersRegexp[i].test(entry.message));
    });
    return items;
  },
  getFilters: (state) => {
    return state.consoleFilters;
  },
  getAllKnownCommands: (state) => {
    const commands = {
      TESTZ: "",
      ABORT: "",
      ACCEPT: "",
      ADJUSTED: "",
      ...state.gcodeHelp
    };
    return commands;
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImdldHRlcnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHR5cGUgeyBHZXR0ZXJUcmVlIH0gZnJvbSAndnVleCdcbmltcG9ydCB0eXBlIHsgQ29uc29sZVN0YXRlLCBHY29kZUhlbHAgfSBmcm9tICcuL3R5cGVzJ1xuaW1wb3J0IHR5cGUgeyBSb290U3RhdGUgfSBmcm9tICcuLi90eXBlcydcblxuY29uc3QgX3RlbXBXYWl0RXhwciA9IC9eKD86b2tcXHMrKT8oPzpifHRcXGQrKTpcXGQrXFwuXFxkKyBcXC9cXGQrXFwuK1xcZCsvaVxuXG5leHBvcnQgY29uc3QgZ2V0dGVyczogR2V0dGVyVHJlZTxDb25zb2xlU3RhdGUsIFJvb3RTdGF0ZT4gPSB7XG4gIC8qKlxuICAgKiBSZXR1cm4gYSBsaXN0IG9mIGFsbCBhdmFpbGFibGUgY29uc29sZSBlbnRyaWVzLCBmaWx0ZXJlZCBhcHByb3ByaWF0ZWx5LlxuICAgKi9cbiAgZ2V0Q29uc29sZUVudHJpZXM6IChzdGF0ZSwgZ2V0dGVycywgcm9vdFN0YXRlKSA9PiB7XG4gICAgY29uc3QgaGlkZVRlbXBXYWl0cyA9IHJvb3RTdGF0ZS5jb25maWcudWlTZXR0aW5ncy5nZW5lcmFsLmhpZGVUZW1wV2FpdHMgPz8gdHJ1ZVxuXG4gICAgY29uc3QgaXRlbXMgPSBzdGF0ZS5jb25zb2xlLmZpbHRlcihlbnRyeSA9PiB7XG4gICAgICByZXR1cm4gKCFlbnRyeS50aW1lIHx8IGVudHJ5LnRpbWUgKiAxMDAwID4gc3RhdGUubGFzdENsZWFyZWQpICYmXG4gICAgICAoIWhpZGVUZW1wV2FpdHMgfHwgIV90ZW1wV2FpdEV4cHIudGVzdChlbnRyeS5tZXNzYWdlKSkgJiZcbiAgICAgICghc3RhdGUuY29uc29sZUZpbHRlcnMuc29tZSgoZiwgaSkgPT4gZi5lbmFibGVkICYmIHN0YXRlLmNvbnNvbGVGaWx0ZXJzUmVnZXhwW2ldLnRlc3QoZW50cnkubWVzc2FnZSkpKVxuICAgIH0pXG5cbiAgICByZXR1cm4gaXRlbXNcbiAgfSxcblxuICBnZXRGaWx0ZXJzOiAoc3RhdGUpID0+IHtcbiAgICByZXR1cm4gc3RhdGUuY29uc29sZUZpbHRlcnNcbiAgfSxcblxuICBnZXRBbGxLbm93bkNvbW1hbmRzOiAoc3RhdGUpOiBHY29kZUhlbHAgPT4ge1xuICAgIGNvbnN0IGNvbW1hbmRzOiBHY29kZUhlbHAgPSB7XG4gICAgICBURVNUWjogJycsXG4gICAgICBBQk9SVDogJycsXG4gICAgICBBQ0NFUFQ6ICcnLFxuICAgICAgQURKVVNURUQ6ICcnLFxuICAgICAgLi4uc3RhdGUuZ2NvZGVIZWxwXG4gICAgfVxuXG4gICAgcmV0dXJuIGNvbW1hbmRzXG4gIH1cbn1cbiJdLCJtYXBwaW5ncyI6IkFBSUEsTUFBTSxnQkFBZ0I7QUFFZixhQUFNLFVBQStDO0FBQUE7QUFBQTtBQUFBO0FBQUEsRUFJMUQsbUJBQW1CLENBQUMsT0FBT0EsVUFBUyxjQUFjO0FBQ2hELFVBQU0sZ0JBQWdCLFVBQVUsT0FBTyxXQUFXLFFBQVEsaUJBQWlCO0FBRTNFLFVBQU0sUUFBUSxNQUFNLFFBQVEsT0FBTyxXQUFTO0FBQzFDLGNBQVEsQ0FBQyxNQUFNLFFBQVEsTUFBTSxPQUFPLE1BQU8sTUFBTSxpQkFDaEQsQ0FBQyxpQkFBaUIsQ0FBQyxjQUFjLEtBQUssTUFBTSxPQUFPLE1BQ25ELENBQUMsTUFBTSxlQUFlLEtBQUssQ0FBQyxHQUFHLE1BQU0sRUFBRSxXQUFXLE1BQU0scUJBQXFCLENBQUMsRUFBRSxLQUFLLE1BQU0sT0FBTyxDQUFDO0FBQUEsSUFDdEcsQ0FBQztBQUVELFdBQU87QUFBQSxFQUNUO0FBQUEsRUFFQSxZQUFZLENBQUMsVUFBVTtBQUNyQixXQUFPLE1BQU07QUFBQSxFQUNmO0FBQUEsRUFFQSxxQkFBcUIsQ0FBQyxVQUFxQjtBQUN6QyxVQUFNLFdBQXNCO0FBQUEsTUFDMUIsT0FBTztBQUFBLE1BQ1AsT0FBTztBQUFBLE1BQ1AsUUFBUTtBQUFBLE1BQ1IsVUFBVTtBQUFBLE1BQ1YsR0FBRyxNQUFNO0FBQUEsSUFDWDtBQUVBLFdBQU87QUFBQSxFQUNUO0FBQ0Y7IiwibmFtZXMiOlsiZ2V0dGVycyJdfQ==