import formatAsFile from "/src/util/format-as-file.ts";
import getFilePaths from "/src/util/get-file-paths.ts";
import { SocketActions } from "/src/api/socketActions.ts";
import { Globals } from "/src/globals.ts";
export const actions = {
  /**
   * Reset our store
   */
  async reset({ commit }) {
    commit("setReset");
  },
  async onServerFilesGetDirectory({ commit }, payload) {
    const { disk_usage, files, dirs, __request__: request } = payload;
    const { path } = request.params;
    const filteredDirs = dirs.filter(
      (file) => !Globals.FILTERED_FOLDER_NAMES.includes(file.dirname) && !Globals.FILTERED_FILES_PREFIX.some((e) => file.dirname.startsWith(e)) && !Globals.FILTERED_FILES_EXTENSION.some((e) => file.dirname.endsWith(e))
    );
    commit("setDiskUsage", disk_usage);
    commit("setServerFilesGetDirectory", { path, content: { files, dirs: filteredDirs } });
  },
  async onServerFilesListRoot({ commit }, payload) {
    const { root } = payload.__request__.params;
    commit("setServerFilesListRoot", { root, files: [...payload] });
  },
  /**
   * If we request the metadata (a file..) then we load and update here.
   */
  async onFileMetaData({ commit, rootState }, payload) {
    const root = "gcodes";
    const paths = getFilePaths(payload.filename, root);
    if (!paths.filtered) {
      const file = formatAsFile(root, payload);
      const filepath = file.path ? `${file.path}/${file.filename}` : `${file.filename}`;
      if (filepath === rootState.printer.printer.print_stats.filename) {
        commit("printer/setSocketNotify", { key: "current_file", payload: file }, { root: true });
      }
      const update = {
        paths,
        root,
        file
      };
      commit("setFileUpdate", update);
    }
  },
  /**
   * Automated notifications from moonraker.
   */
  // Old notifications for backwards compat
  async notifyCopyItem({ dispatch }, payload) {
    dispatch("notifyModifyFile", payload);
  },
  async notifyMoveItem({ dispatch }, payload) {
    dispatch("notifyMoveFile", payload);
  },
  async notifyUploadFile({ dispatch }, payload) {
    dispatch("notifyCreateFile", payload);
  },
  // New notifications
  async notifyRootUpdate({ commit }, payload) {
    const root = payload.item.root;
    commit("setResetRoot", root);
    SocketActions.serverFilesGetDirectory(root, root);
  },
  async notifyModifyFile(_, payload) {
    const root = payload.item.root;
    const itemPaths = getFilePaths(payload.item.path, root);
    if (!itemPaths.filtered) {
      SocketActions.serverFilesGetDirectory(root, itemPaths.rootPath);
    }
    if (payload.source_item) {
      const sourcePaths = getFilePaths(payload.source_item.path, root);
      if (!sourcePaths.filtered && itemPaths.rootPath !== sourcePaths.rootPath) {
        SocketActions.serverFilesGetDirectory(root, sourcePaths.rootPath);
      }
    }
  },
  async notifyCreateFile({ commit, dispatch, rootState }, payload) {
    const root = payload.item.root;
    const paths = getFilePaths(payload.item.path, root);
    if (!paths.filtered) {
      const file = formatAsFile(root, payload.item);
      if (root === "gcodes" && file.extension === "gcode") {
        const gcodePreviewFile = rootState.gcodePreview.file;
        if (gcodePreviewFile && gcodePreviewFile.path === file.path && gcodePreviewFile.filename === file.filename) {
          dispatch("gcodePreview/reset", void 0, { root: true });
        }
        SocketActions.serverFilesMetadata(payload.item.path);
      } else {
        const update = {
          paths,
          root,
          file
        };
        commit("setFileUpdate", update);
      }
    }
  },
  async notifyCreateDir(_, payload) {
    const root = payload.item.root;
    const paths = getFilePaths(payload.item.path, root);
    if (!paths.filtered) {
      SocketActions.serverFilesGetDirectory(root, paths.rootPath);
    }
  },
  async notifyMoveFile(_, payload) {
    const root = payload.item.root;
    const itemPaths = getFilePaths(payload.item.path, root);
    if (!itemPaths.filtered) {
      SocketActions.serverFilesGetDirectory(root, itemPaths.rootPath);
    }
    if (payload.source_item) {
      const sourcePaths = getFilePaths(payload.source_item.path, root);
      if (!sourcePaths.filtered && itemPaths.rootPath !== sourcePaths.rootPath) {
        SocketActions.serverFilesGetDirectory(root, sourcePaths.rootPath);
      }
    }
  },
  async notifyMoveDir({ commit }, payload) {
    const root = payload.item.root;
    const itemPaths = getFilePaths(payload.item.path, root);
    if (!itemPaths.filtered) {
      SocketActions.serverFilesGetDirectory(root, itemPaths.rootPath);
    }
    if (payload.source_item) {
      const sourcePaths = getFilePaths(payload.source_item.path, root);
      if (!sourcePaths.filtered && itemPaths.rootPath !== sourcePaths.rootPath) {
        SocketActions.serverFilesGetDirectory(root, sourcePaths.rootPath);
        commit("setPathDelete", { path: `${sourcePaths.rootPath}/${sourcePaths.filename}`, root });
      }
    }
  },
  async notifyDeleteFile({ commit }, payload) {
    const root = payload.item.root;
    const paths = getFilePaths(payload.item.path, root);
    if (!paths.filtered) {
      const file = formatAsFile(root, payload.item);
      const update = {
        paths,
        root,
        file
      };
      commit("setItemDelete", update);
    }
  },
  async notifyDeleteDir({ commit }, payload) {
    const root = payload.item.root;
    const paths = getFilePaths(payload.item.path, root);
    if (!paths.filtered) {
      const dir = formatAsFile(root, payload.item);
      const update = {
        paths,
        root,
        file: dir
      };
      commit("setItemDelete", update);
      commit("setPathDelete", { path: `${paths.rootPath}/${paths.filename}`, root });
    }
  },
  /**
   * Handles the state of current uploads and downloads.
   */
  async updateFileUpload({ commit }, payload) {
    commit("setUpdateFileUpload", payload);
  },
  async removeFileUpload({ commit }, payload) {
    commit("setRemoveFileUpload", payload);
  },
  async updateFileDownload({ commit }, payload) {
    commit("setUpdateFileDownload", payload);
  },
  async removeFileDownload({ commit }, payload) {
    commit("setRemoveFileDownload", payload);
  },
  async updateCurrentPathByRoot({ commit }, payload) {
    commit("setCurrentPath", payload);
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImFjdGlvbnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHR5cGUgeyBBY3Rpb25UcmVlIH0gZnJvbSAndnVleCdcbmltcG9ydCB0eXBlIHsgRmlsZXNTdGF0ZSwgS2xpcHBlckZpbGUsIEtsaXBwZXJEaXIsIEZpbGVDaGFuZ2VTb2NrZXRSZXNwb25zZSwgRmlsZVVwZGF0ZSwgS2xpcHBlckZpbGVXaXRoTWV0YSwgRGlza1VzYWdlIH0gZnJvbSAnLi90eXBlcydcbmltcG9ydCB0eXBlIHsgUm9vdFN0YXRlIH0gZnJvbSAnLi4vdHlwZXMnXG5pbXBvcnQgZm9ybWF0QXNGaWxlIGZyb20gJ0AvdXRpbC9mb3JtYXQtYXMtZmlsZSdcbmltcG9ydCBnZXRGaWxlUGF0aHMgZnJvbSAnQC91dGlsL2dldC1maWxlLXBhdGhzJ1xuaW1wb3J0IHsgU29ja2V0QWN0aW9ucyB9IGZyb20gJ0AvYXBpL3NvY2tldEFjdGlvbnMnXG5pbXBvcnQgeyBHbG9iYWxzIH0gZnJvbSAnQC9nbG9iYWxzJ1xuXG5leHBvcnQgY29uc3QgYWN0aW9uczogQWN0aW9uVHJlZTxGaWxlc1N0YXRlLCBSb290U3RhdGU+ID0ge1xuICAvKipcbiAgICogUmVzZXQgb3VyIHN0b3JlXG4gICAqL1xuICBhc3luYyByZXNldCAoeyBjb21taXQgfSkge1xuICAgIGNvbW1pdCgnc2V0UmVzZXQnKVxuICB9LFxuXG4gIGFzeW5jIG9uU2VydmVyRmlsZXNHZXREaXJlY3RvcnkgKHsgY29tbWl0IH0sIHBheWxvYWQ6IHsgZGlza191c2FnZTogRGlza1VzYWdlOyBmaWxlczogKEtsaXBwZXJGaWxlIHwgS2xpcHBlckZpbGVXaXRoTWV0YSlbXTsgZGlyczogS2xpcHBlckRpcltdOyBfX3JlcXVlc3RfXzogYW55IH0pIHtcbiAgICBjb25zdCB7IGRpc2tfdXNhZ2UsIGZpbGVzLCBkaXJzLCBfX3JlcXVlc3RfXzogcmVxdWVzdCB9ID0gcGF5bG9hZFxuICAgIGNvbnN0IHsgcGF0aCB9ID0gcmVxdWVzdC5wYXJhbXNcblxuICAgIGNvbnN0IGZpbHRlcmVkRGlycyA9IGRpcnNcbiAgICAgIC5maWx0ZXIoZmlsZSA9PlxuICAgICAgICAhR2xvYmFscy5GSUxURVJFRF9GT0xERVJfTkFNRVMuaW5jbHVkZXMoZmlsZS5kaXJuYW1lKSAmJlxuICAgICAgICAhR2xvYmFscy5GSUxURVJFRF9GSUxFU19QUkVGSVguc29tZShlID0+IGZpbGUuZGlybmFtZS5zdGFydHNXaXRoKGUpKSAmJlxuICAgICAgICAhR2xvYmFscy5GSUxURVJFRF9GSUxFU19FWFRFTlNJT04uc29tZShlID0+IGZpbGUuZGlybmFtZS5lbmRzV2l0aChlKSlcbiAgICAgIClcblxuICAgIGNvbW1pdCgnc2V0RGlza1VzYWdlJywgZGlza191c2FnZSlcbiAgICBjb21taXQoJ3NldFNlcnZlckZpbGVzR2V0RGlyZWN0b3J5JywgeyBwYXRoLCBjb250ZW50OiB7IGZpbGVzLCBkaXJzOiBmaWx0ZXJlZERpcnMgfSB9KVxuICB9LFxuXG4gIGFzeW5jIG9uU2VydmVyRmlsZXNMaXN0Um9vdCAoeyBjb21taXQgfSwgcGF5bG9hZCkge1xuICAgIGNvbnN0IHsgcm9vdCB9ID0gcGF5bG9hZC5fX3JlcXVlc3RfXy5wYXJhbXNcblxuICAgIGNvbW1pdCgnc2V0U2VydmVyRmlsZXNMaXN0Um9vdCcsIHsgcm9vdCwgZmlsZXM6IFsuLi5wYXlsb2FkXSB9KVxuICB9LFxuXG4gIC8qKlxuICAgKiBJZiB3ZSByZXF1ZXN0IHRoZSBtZXRhZGF0YSAoYSBmaWxlLi4pIHRoZW4gd2UgbG9hZCBhbmQgdXBkYXRlIGhlcmUuXG4gICAqL1xuICBhc3luYyBvbkZpbGVNZXRhRGF0YSAoeyBjb21taXQsIHJvb3RTdGF0ZSB9LCBwYXlsb2FkOiBLbGlwcGVyRmlsZSB8IEtsaXBwZXJGaWxlV2l0aE1ldGEpIHtcbiAgICBjb25zdCByb290ID0gJ2djb2RlcycgLy8gV2UnZCBvbmx5IGV2ZXIgbG9hZCBtZXRhZGF0YSBmb3IgZ2NvZGUgZmlsZXMuXG4gICAgY29uc3QgcGF0aHMgPSBnZXRGaWxlUGF0aHMocGF5bG9hZC5maWxlbmFtZSwgcm9vdClcblxuICAgIGlmICghcGF0aHMuZmlsdGVyZWQpIHtcbiAgICAgIGNvbnN0IGZpbGUgPSBmb3JtYXRBc0ZpbGUocm9vdCwgcGF5bG9hZClcbiAgICAgIGNvbnN0IGZpbGVwYXRoID0gKGZpbGUucGF0aCkgPyBgJHtmaWxlLnBhdGh9LyR7ZmlsZS5maWxlbmFtZX1gIDogYCR7ZmlsZS5maWxlbmFtZX1gXG5cbiAgICAgIC8vIElmIHRoaXMgaXMgYW4gdXBkYXRlIHRvIHRoZSBjdXJyZW50bHkgcHJpbnRpbmcgZmlsZSwgdGhlbiBwdXNoIGl0IHRvXG4gICAgICAvLyBjdXJyZW50X2ZpbGUuXG4gICAgICBpZiAoZmlsZXBhdGggPT09IHJvb3RTdGF0ZS5wcmludGVyLnByaW50ZXIucHJpbnRfc3RhdHMuZmlsZW5hbWUpIHtcbiAgICAgICAgY29tbWl0KCdwcmludGVyL3NldFNvY2tldE5vdGlmeScsIHsga2V5OiAnY3VycmVudF9maWxlJywgcGF5bG9hZDogZmlsZSB9LCB7IHJvb3Q6IHRydWUgfSlcbiAgICAgIH1cblxuICAgICAgLy8gQXBwbHkgdGhlIG1ldGFkYXRhIHRvIG91ciBzcGVjaWZpYyBmaWxlLlxuICAgICAgY29uc3QgdXBkYXRlOiBGaWxlVXBkYXRlID0ge1xuICAgICAgICBwYXRocyxcbiAgICAgICAgcm9vdCxcbiAgICAgICAgZmlsZVxuICAgICAgfVxuICAgICAgY29tbWl0KCdzZXRGaWxlVXBkYXRlJywgdXBkYXRlKVxuICAgIH1cbiAgfSxcblxuICAvKipcbiAgICogQXV0b21hdGVkIG5vdGlmaWNhdGlvbnMgZnJvbSBtb29ucmFrZXIuXG4gICAqL1xuXG4gIC8vIE9sZCBub3RpZmljYXRpb25zIGZvciBiYWNrd2FyZHMgY29tcGF0XG4gIGFzeW5jIG5vdGlmeUNvcHlJdGVtICh7IGRpc3BhdGNoIH0sIHBheWxvYWQpIHsgZGlzcGF0Y2goJ25vdGlmeU1vZGlmeUZpbGUnLCBwYXlsb2FkKSB9LFxuICBhc3luYyBub3RpZnlNb3ZlSXRlbSAoeyBkaXNwYXRjaCB9LCBwYXlsb2FkKSB7IGRpc3BhdGNoKCdub3RpZnlNb3ZlRmlsZScsIHBheWxvYWQpIH0sXG4gIGFzeW5jIG5vdGlmeVVwbG9hZEZpbGUgKHsgZGlzcGF0Y2ggfSwgcGF5bG9hZCkgeyBkaXNwYXRjaCgnbm90aWZ5Q3JlYXRlRmlsZScsIHBheWxvYWQpIH0sXG5cbiAgLy8gTmV3IG5vdGlmaWNhdGlvbnNcbiAgYXN5bmMgbm90aWZ5Um9vdFVwZGF0ZSAoeyBjb21taXQgfSwgcGF5bG9hZDogRmlsZUNoYW5nZVNvY2tldFJlc3BvbnNlKSB7XG4gICAgY29uc3Qgcm9vdCA9IHBheWxvYWQuaXRlbS5yb290XG4gICAgY29tbWl0KCdzZXRSZXNldFJvb3QnLCByb290KVxuICAgIFNvY2tldEFjdGlvbnMuc2VydmVyRmlsZXNHZXREaXJlY3Rvcnkocm9vdCwgcm9vdClcbiAgfSxcblxuICBhc3luYyBub3RpZnlNb2RpZnlGaWxlIChfLCBwYXlsb2FkOiBGaWxlQ2hhbmdlU29ja2V0UmVzcG9uc2UpIHtcbiAgICBjb25zdCByb290ID0gcGF5bG9hZC5pdGVtLnJvb3RcbiAgICBjb25zdCBpdGVtUGF0aHMgPSBnZXRGaWxlUGF0aHMocGF5bG9hZC5pdGVtLnBhdGgsIHJvb3QpXG5cbiAgICBpZiAoIWl0ZW1QYXRocy5maWx0ZXJlZCkge1xuICAgICAgU29ja2V0QWN0aW9ucy5zZXJ2ZXJGaWxlc0dldERpcmVjdG9yeShyb290LCBpdGVtUGF0aHMucm9vdFBhdGgpXG4gICAgfVxuXG4gICAgaWYgKHBheWxvYWQuc291cmNlX2l0ZW0pIHtcbiAgICAgIGNvbnN0IHNvdXJjZVBhdGhzID0gZ2V0RmlsZVBhdGhzKHBheWxvYWQuc291cmNlX2l0ZW0ucGF0aCwgcm9vdClcblxuICAgICAgaWYgKCFzb3VyY2VQYXRocy5maWx0ZXJlZCAmJiBpdGVtUGF0aHMucm9vdFBhdGggIT09IHNvdXJjZVBhdGhzLnJvb3RQYXRoKSB7XG4gICAgICAgIFNvY2tldEFjdGlvbnMuc2VydmVyRmlsZXNHZXREaXJlY3Rvcnkocm9vdCwgc291cmNlUGF0aHMucm9vdFBhdGgpXG4gICAgICB9XG4gICAgfVxuICB9LFxuXG4gIGFzeW5jIG5vdGlmeUNyZWF0ZUZpbGUgKHsgY29tbWl0LCBkaXNwYXRjaCwgcm9vdFN0YXRlIH0sIHBheWxvYWQ6IEZpbGVDaGFuZ2VTb2NrZXRSZXNwb25zZSkge1xuICAgIGNvbnN0IHJvb3QgPSBwYXlsb2FkLml0ZW0ucm9vdFxuICAgIGNvbnN0IHBhdGhzID0gZ2V0RmlsZVBhdGhzKHBheWxvYWQuaXRlbS5wYXRoLCByb290KVxuXG4gICAgaWYgKCFwYXRocy5maWx0ZXJlZCkge1xuICAgICAgY29uc3QgZmlsZSA9IGZvcm1hdEFzRmlsZShyb290LCBwYXlsb2FkLml0ZW0pXG4gICAgICBpZiAocm9vdCA9PT0gJ2djb2RlcycgJiYgZmlsZS5leHRlbnNpb24gPT09ICdnY29kZScpIHtcbiAgICAgICAgLy8gSWYgdGhlIGZpbGUgaW4gdGhlIGdjb2RlIHByZXZpZXcgaXMgdGhlIHNhbWUgYXMgdGhlIG9uZSBiZWluZyB1cGRhdGVkLCB0aGVuIHJlc2V0IGdjb2RlIHByZXZpZXdcbiAgICAgICAgY29uc3QgZ2NvZGVQcmV2aWV3RmlsZSA9IHJvb3RTdGF0ZS5nY29kZVByZXZpZXcuZmlsZVxuICAgICAgICBpZiAoZ2NvZGVQcmV2aWV3RmlsZSAmJiBnY29kZVByZXZpZXdGaWxlLnBhdGggPT09IGZpbGUucGF0aCAmJiBnY29kZVByZXZpZXdGaWxlLmZpbGVuYW1lID09PSBmaWxlLmZpbGVuYW1lKSB7XG4gICAgICAgICAgZGlzcGF0Y2goJ2djb2RlUHJldmlldy9yZXNldCcsIHVuZGVmaW5lZCwgeyByb290OiB0cnVlIH0pXG4gICAgICAgIH1cblxuICAgICAgICAvLyBGb3IgZ2NvZGUgZmlsZXMsIGdldCB0aGUgbWV0YWRhdGEgYW5kIHRoZSBtZXRhIHVwZGF0ZSB3aWxsIHRha2UgY2FyZSBvZiB0aGUgcmVzdC5cbiAgICAgICAgU29ja2V0QWN0aW9ucy5zZXJ2ZXJGaWxlc01ldGFkYXRhKHBheWxvYWQuaXRlbS5wYXRoKVxuICAgICAgfSBlbHNlIHtcbiAgICAgICAgY29uc3QgdXBkYXRlOiBGaWxlVXBkYXRlID0ge1xuICAgICAgICAgIHBhdGhzLFxuICAgICAgICAgIHJvb3QsXG4gICAgICAgICAgZmlsZVxuICAgICAgICB9XG4gICAgICAgIGNvbW1pdCgnc2V0RmlsZVVwZGF0ZScsIHVwZGF0ZSlcbiAgICAgIH1cbiAgICB9XG4gIH0sXG5cbiAgYXN5bmMgbm90aWZ5Q3JlYXRlRGlyIChfLCBwYXlsb2FkOiBGaWxlQ2hhbmdlU29ja2V0UmVzcG9uc2UpIHtcbiAgICBjb25zdCByb290ID0gcGF5bG9hZC5pdGVtLnJvb3RcbiAgICBjb25zdCBwYXRocyA9IGdldEZpbGVQYXRocyhwYXlsb2FkLml0ZW0ucGF0aCwgcm9vdClcblxuICAgIGlmICghcGF0aHMuZmlsdGVyZWQpIHtcbiAgICAgIFNvY2tldEFjdGlvbnMuc2VydmVyRmlsZXNHZXREaXJlY3Rvcnkocm9vdCwgcGF0aHMucm9vdFBhdGgpXG4gICAgfVxuICB9LFxuXG4gIGFzeW5jIG5vdGlmeU1vdmVGaWxlIChfLCBwYXlsb2FkOiBGaWxlQ2hhbmdlU29ja2V0UmVzcG9uc2UpIHtcbiAgICBjb25zdCByb290ID0gcGF5bG9hZC5pdGVtLnJvb3RcbiAgICBjb25zdCBpdGVtUGF0aHMgPSBnZXRGaWxlUGF0aHMocGF5bG9hZC5pdGVtLnBhdGgsIHJvb3QpXG5cbiAgICBpZiAoIWl0ZW1QYXRocy5maWx0ZXJlZCkge1xuICAgICAgU29ja2V0QWN0aW9ucy5zZXJ2ZXJGaWxlc0dldERpcmVjdG9yeShyb290LCBpdGVtUGF0aHMucm9vdFBhdGgpXG4gICAgfVxuXG4gICAgaWYgKHBheWxvYWQuc291cmNlX2l0ZW0pIHtcbiAgICAgIGNvbnN0IHNvdXJjZVBhdGhzID0gZ2V0RmlsZVBhdGhzKHBheWxvYWQuc291cmNlX2l0ZW0ucGF0aCwgcm9vdClcblxuICAgICAgaWYgKCFzb3VyY2VQYXRocy5maWx0ZXJlZCAmJiBpdGVtUGF0aHMucm9vdFBhdGggIT09IHNvdXJjZVBhdGhzLnJvb3RQYXRoKSB7XG4gICAgICAgIFNvY2tldEFjdGlvbnMuc2VydmVyRmlsZXNHZXREaXJlY3Rvcnkocm9vdCwgc291cmNlUGF0aHMucm9vdFBhdGgpXG4gICAgICB9XG4gICAgfVxuICB9LFxuXG4gIGFzeW5jIG5vdGlmeU1vdmVEaXIgKHsgY29tbWl0IH0sIHBheWxvYWQ6IEZpbGVDaGFuZ2VTb2NrZXRSZXNwb25zZSkge1xuICAgIGNvbnN0IHJvb3QgPSBwYXlsb2FkLml0ZW0ucm9vdFxuICAgIGNvbnN0IGl0ZW1QYXRocyA9IGdldEZpbGVQYXRocyhwYXlsb2FkLml0ZW0ucGF0aCwgcm9vdClcblxuICAgIGlmICghaXRlbVBhdGhzLmZpbHRlcmVkKSB7XG4gICAgICBTb2NrZXRBY3Rpb25zLnNlcnZlckZpbGVzR2V0RGlyZWN0b3J5KHJvb3QsIGl0ZW1QYXRocy5yb290UGF0aClcbiAgICB9XG5cbiAgICBpZiAocGF5bG9hZC5zb3VyY2VfaXRlbSkge1xuICAgICAgY29uc3Qgc291cmNlUGF0aHMgPSBnZXRGaWxlUGF0aHMocGF5bG9hZC5zb3VyY2VfaXRlbS5wYXRoLCByb290KVxuXG4gICAgICBpZiAoIXNvdXJjZVBhdGhzLmZpbHRlcmVkICYmIGl0ZW1QYXRocy5yb290UGF0aCAhPT0gc291cmNlUGF0aHMucm9vdFBhdGgpIHtcbiAgICAgICAgU29ja2V0QWN0aW9ucy5zZXJ2ZXJGaWxlc0dldERpcmVjdG9yeShyb290LCBzb3VyY2VQYXRocy5yb290UGF0aClcblxuICAgICAgICBjb21taXQoJ3NldFBhdGhEZWxldGUnLCB7IHBhdGg6IGAke3NvdXJjZVBhdGhzLnJvb3RQYXRofS8ke3NvdXJjZVBhdGhzLmZpbGVuYW1lfWAsIHJvb3QgfSlcbiAgICAgIH1cbiAgICB9XG4gIH0sXG5cbiAgYXN5bmMgbm90aWZ5RGVsZXRlRmlsZSAoeyBjb21taXQgfSwgcGF5bG9hZDogRmlsZUNoYW5nZVNvY2tldFJlc3BvbnNlKSB7XG4gICAgY29uc3Qgcm9vdCA9IHBheWxvYWQuaXRlbS5yb290XG4gICAgY29uc3QgcGF0aHMgPSBnZXRGaWxlUGF0aHMocGF5bG9hZC5pdGVtLnBhdGgsIHJvb3QpXG5cbiAgICBpZiAoIXBhdGhzLmZpbHRlcmVkKSB7XG4gICAgICBjb25zdCBmaWxlID0gZm9ybWF0QXNGaWxlKHJvb3QsIHBheWxvYWQuaXRlbSlcbiAgICAgIGNvbnN0IHVwZGF0ZTogRmlsZVVwZGF0ZSA9IHtcbiAgICAgICAgcGF0aHMsXG4gICAgICAgIHJvb3QsXG4gICAgICAgIGZpbGVcbiAgICAgIH1cbiAgICAgIGNvbW1pdCgnc2V0SXRlbURlbGV0ZScsIHVwZGF0ZSlcbiAgICB9XG4gIH0sXG5cbiAgYXN5bmMgbm90aWZ5RGVsZXRlRGlyICh7IGNvbW1pdCB9LCBwYXlsb2FkOiBGaWxlQ2hhbmdlU29ja2V0UmVzcG9uc2UpIHtcbiAgICBjb25zdCByb290ID0gcGF5bG9hZC5pdGVtLnJvb3RcbiAgICBjb25zdCBwYXRocyA9IGdldEZpbGVQYXRocyhwYXlsb2FkLml0ZW0ucGF0aCwgcm9vdClcblxuICAgIGlmICghcGF0aHMuZmlsdGVyZWQpIHtcbiAgICAgIGNvbnN0IGRpciA9IGZvcm1hdEFzRmlsZShyb290LCBwYXlsb2FkLml0ZW0pXG4gICAgICBjb25zdCB1cGRhdGU6IEZpbGVVcGRhdGUgPSB7XG4gICAgICAgIHBhdGhzLFxuICAgICAgICByb290LFxuICAgICAgICBmaWxlOiBkaXJcbiAgICAgIH1cbiAgICAgIGNvbW1pdCgnc2V0SXRlbURlbGV0ZScsIHVwZGF0ZSlcbiAgICAgIGNvbW1pdCgnc2V0UGF0aERlbGV0ZScsIHsgcGF0aDogYCR7cGF0aHMucm9vdFBhdGh9LyR7cGF0aHMuZmlsZW5hbWV9YCwgcm9vdCB9KVxuICAgIH1cbiAgfSxcblxuICAvKipcbiAgICogSGFuZGxlcyB0aGUgc3RhdGUgb2YgY3VycmVudCB1cGxvYWRzIGFuZCBkb3dubG9hZHMuXG4gICAqL1xuICBhc3luYyB1cGRhdGVGaWxlVXBsb2FkICh7IGNvbW1pdCB9LCBwYXlsb2FkKSB7XG4gICAgY29tbWl0KCdzZXRVcGRhdGVGaWxlVXBsb2FkJywgcGF5bG9hZClcbiAgfSxcblxuICBhc3luYyByZW1vdmVGaWxlVXBsb2FkICh7IGNvbW1pdCB9LCBwYXlsb2FkKSB7XG4gICAgY29tbWl0KCdzZXRSZW1vdmVGaWxlVXBsb2FkJywgcGF5bG9hZClcbiAgfSxcblxuICBhc3luYyB1cGRhdGVGaWxlRG93bmxvYWQgKHsgY29tbWl0IH0sIHBheWxvYWQpIHtcbiAgICBjb21taXQoJ3NldFVwZGF0ZUZpbGVEb3dubG9hZCcsIHBheWxvYWQpXG4gIH0sXG5cbiAgYXN5bmMgcmVtb3ZlRmlsZURvd25sb2FkICh7IGNvbW1pdCB9LCBwYXlsb2FkKSB7XG4gICAgY29tbWl0KCdzZXRSZW1vdmVGaWxlRG93bmxvYWQnLCBwYXlsb2FkKVxuICB9LFxuXG4gIGFzeW5jIHVwZGF0ZUN1cnJlbnRQYXRoQnlSb290ICh7IGNvbW1pdCB9LCBwYXlsb2FkKSB7XG4gICAgY29tbWl0KCdzZXRDdXJyZW50UGF0aCcsIHBheWxvYWQpXG4gIH1cbn1cbiJdLCJtYXBwaW5ncyI6IkFBR0EsT0FBTyxrQkFBa0I7QUFDekIsT0FBTyxrQkFBa0I7QUFDekIsU0FBUyxxQkFBcUI7QUFDOUIsU0FBUyxlQUFlO0FBRWpCLGFBQU0sVUFBNkM7QUFBQTtBQUFBO0FBQUE7QUFBQSxFQUl4RCxNQUFNLE1BQU8sRUFBRSxPQUFPLEdBQUc7QUFDdkIsV0FBTyxVQUFVO0FBQUEsRUFDbkI7QUFBQSxFQUVBLE1BQU0sMEJBQTJCLEVBQUUsT0FBTyxHQUFHLFNBQXdIO0FBQ25LLFVBQU0sRUFBRSxZQUFZLE9BQU8sTUFBTSxhQUFhLFFBQVEsSUFBSTtBQUMxRCxVQUFNLEVBQUUsS0FBSyxJQUFJLFFBQVE7QUFFekIsVUFBTSxlQUFlLEtBQ2xCO0FBQUEsTUFBTyxVQUNOLENBQUMsUUFBUSxzQkFBc0IsU0FBUyxLQUFLLE9BQU8sS0FDcEQsQ0FBQyxRQUFRLHNCQUFzQixLQUFLLE9BQUssS0FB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