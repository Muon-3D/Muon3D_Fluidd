import { SocketActions } from "/src/api/socketActions.ts";
import setUrlQueryParam from "/src/util/set-url-query-param.ts";
import { httpClientActions } from "/src/api/httpClientActions.ts";
import { Globals } from "/src/globals.ts";
const legacyCameraTypeToWebcamService = {
  mjpgstream: "mjpegstreamer",
  mjpgadaptive: "mjpegstreamer-adaptive",
  iframe: "iframe",
  ipstream: "ipstream"
};
const mjpegstreamerServices = [
  "mjpegstreamer",
  "mjpegstreamer-adaptive"
];
export const actions = {
  async reset({ commit }) {
    commit("setReset");
  },
  async init() {
    SocketActions.serverWebcamsList();
  },
  async initWebcams({ commit }, payload) {
    commit("setInitWebcams", payload);
  },
  async initLegacyCameras(_, payload) {
    if (payload.cameras) {
      for (const legacyCamera of payload.cameras) {
        const service = legacyCameraTypeToWebcamService[legacyCamera.type];
        const isMjpegStreamer = mjpegstreamerServices.includes(service);
        const webcam = {
          name: legacyCamera.name,
          location: "printer",
          service,
          icon: "mdiWebcam",
          enabled: legacyCamera.enabled ?? true,
          targetFps: legacyCamera.fpstarget || 15,
          targetFpsIdle: legacyCamera.fpsidletarget || 5,
          urlStream: isMjpegStreamer && legacyCamera.url ? setUrlQueryParam(legacyCamera.url, "action", "stream") : legacyCamera.url,
          urlSnapshot: isMjpegStreamer && legacyCamera.url ? setUrlQueryParam(legacyCamera.url, "action", "snapshot") : legacyCamera.url,
          flipX: legacyCamera.flipX ?? false,
          flipY: legacyCamera.flipY ?? false,
          rotation: legacyCamera.rotate ? +legacyCamera.rotate : 0,
          aspectRatio: "4:3",
          extraData: {}
        };
        await httpClientActions.serverDatabaseItemPost(Globals.MOONRAKER_DB.webcams.NAMESPACE, legacyCamera.id, webcam);
      }
      await httpClientActions.serverDatabaseItemDelete(Globals.MOONRAKER_DB.fluidd.NAMESPACE, Globals.MOONRAKER_DB.fluidd.ROOTS.cameras.name);
    }
  },
  async updateWebcam({ commit }, payload) {
    commit("setUpdateWebcam", payload);
    SocketActions.serverWebcamsWrite(payload);
  },
  async removeWebcam({ commit }, payload) {
    commit("setRemoveWebcam", payload);
    SocketActions.serverWebcamsDelete(payload);
  },
  async updateActiveWebcam({ commit, state }, payload) {
    commit("setActiveWebcam", payload);
    SocketActions.serverWrite(Globals.MOONRAKER_DB.fluidd.ROOTS.webcams.name + ".activeWebcam", state.activeWebcam);
  },
  async onWebcamsList({ commit }, payload) {
    if (payload) {
      commit("setWebcamsList", payload);
    }
  },
  async onWebcamsChanged({ commit }, payload) {
    if (payload) {
      commit("setWebcamsList", payload);
    }
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImFjdGlvbnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHR5cGUgeyBBY3Rpb25UcmVlIH0gZnJvbSAndnVleCdcbmltcG9ydCB0eXBlIHsgV2ViY2Ftc1N0YXRlLCBXZWJjYW1Db25maWcsIFdlYmNhbVNlcnZpY2UsIFdlYmNhbVJvdGF0aW9uLCBMZWdhY3lDYW1lcmFzU3RhdGUsIExlZ2FjeUNhbWVyYVR5cGUsIERhdGFiYXNlV2ViY2FtQ29uZmlnIH0gZnJvbSAnLi90eXBlcydcbmltcG9ydCB0eXBlIHsgUm9vdFN0YXRlIH0gZnJvbSAnLi4vdHlwZXMnXG5pbXBvcnQgeyBTb2NrZXRBY3Rpb25zIH0gZnJvbSAnQC9hcGkvc29ja2V0QWN0aW9ucydcbmltcG9ydCBzZXRVcmxRdWVyeVBhcmFtIGZyb20gJ0AvdXRpbC9zZXQtdXJsLXF1ZXJ5LXBhcmFtJ1xuaW1wb3J0IHsgaHR0cENsaWVudEFjdGlvbnMgfSBmcm9tICdAL2FwaS9odHRwQ2xpZW50QWN0aW9ucydcbmltcG9ydCB7IEdsb2JhbHMgfSBmcm9tICdAL2dsb2JhbHMnXG5cbmNvbnN0IGxlZ2FjeUNhbWVyYVR5cGVUb1dlYmNhbVNlcnZpY2U6IFJlY29yZDxMZWdhY3lDYW1lcmFUeXBlLCBXZWJjYW1TZXJ2aWNlPiA9IHtcbiAgbWpwZ3N0cmVhbTogJ21qcGVnc3RyZWFtZXInLFxuICBtanBnYWRhcHRpdmU6ICdtanBlZ3N0cmVhbWVyLWFkYXB0aXZlJyxcbiAgaWZyYW1lOiAnaWZyYW1lJyxcbiAgaXBzdHJlYW06ICdpcHN0cmVhbSdcbn1cblxuY29uc3QgbWpwZWdzdHJlYW1lclNlcnZpY2VzOiBXZWJjYW1TZXJ2aWNlW10gPSBbXG4gICdtanBlZ3N0cmVhbWVyJyxcbiAgJ21qcGVnc3RyZWFtZXItYWRhcHRpdmUnXG5dXG5cbmV4cG9ydCBjb25zdCBhY3Rpb25zOiBBY3Rpb25UcmVlPFdlYmNhbXNTdGF0ZSwgUm9vdFN0YXRlPiA9IHtcbiAgYXN5bmMgcmVzZXQgKHsgY29tbWl0IH0pIHtcbiAgICBjb21taXQoJ3NldFJlc2V0JylcbiAgfSxcblxuICBhc3luYyBpbml0ICgpIHtcbiAgICBTb2NrZXRBY3Rpb25zLnNlcnZlcldlYmNhbXNMaXN0KClcbiAgfSxcblxuICBhc3luYyBpbml0V2ViY2FtcyAoeyBjb21taXQgfSwgcGF5bG9hZCkge1xuICAgIGNvbW1pdCgnc2V0SW5pdFdlYmNhbXMnLCBwYXlsb2FkKVxuICB9LFxuXG4gIGFzeW5jIGluaXRMZWdhY3lDYW1lcmFzIChfLCBwYXlsb2FkOiBMZWdhY3lDYW1lcmFzU3RhdGUpIHtcbiAgICBpZiAocGF5bG9hZC5jYW1lcmFzKSB7XG4gICAgICBmb3IgKGNvbnN0IGxlZ2FjeUNhbWVyYSBvZiBwYXlsb2FkLmNhbWVyYXMpIHtcbiAgICAgICAgY29uc3Qgc2VydmljZSA9IGxlZ2FjeUNhbWVyYVR5cGVUb1dlYmNhbVNlcnZpY2VbbGVnYWN5Q2FtZXJhLnR5cGVdXG4gICAgICAgIGNvbnN0IGlzTWpwZWdTdHJlYW1lciA9IG1qcGVnc3RyZWFtZXJTZXJ2aWNlcy5pbmNsdWRlcyhzZXJ2aWNlKVxuXG4gICAgICAgIGNvbnN0IHdlYmNhbTogRGF0YWJhc2VXZWJjYW1Db25maWcgPSB7XG4gICAgICAgICAgbmFtZTogbGVnYWN5Q2FtZXJhLm5hbWUsXG4gICAgICAgICAgbG9jYXRpb246ICdwcmludGVyJyxcbiAgICAgICAgICBzZXJ2aWNlLFxuICAgICAgICAgIGljb246ICdtZGlXZWJjYW0nLFxuICAgICAgICAgIGVuYWJsZWQ6IGxlZ2FjeUNhbWVyYS5lbmFibGVkID8/IHRydWUsXG4gICAgICAgICAgdGFyZ2V0RnBzOiBsZWdhY3lDYW1lcmEuZnBzdGFyZ2V0IHx8IDE1LFxuICAgICAgICAgIHRhcmdldEZwc0lkbGU6IGxlZ2FjeUNhbWVyYS5mcHNpZGxldGFyZ2V0IHx8IDUsXG4gICAgICAgICAgdXJsU3RyZWFtOiBpc01qcGVnU3RyZWFtZXIgJiYgbGVnYWN5Q2FtZXJhLnVybCA/IHNldFVybFF1ZXJ5UGFyYW0obGVnYWN5Q2FtZXJhLnVybCwgJ2FjdGlvbicsICdzdHJlYW0nKSA6IGxlZ2FjeUNhbWVyYS51cmwsXG4gICAgICAgICAgdXJsU25hcHNob3Q6IGlzTWpwZWdTdHJlYW1lciAmJiBsZWdhY3lDYW1lcmEudXJsID8gc2V0VXJsUXVlcnlQYXJhbShsZWdhY3lDYW1lcmEudXJsLCAnYWN0aW9uJywgJ3NuYXBzaG90JykgOiBsZWdhY3lDYW1lcmEudXJsLFxuICAgICAgICAgIGZsaXBYOiBsZWdhY3lDYW1lcmEuZmxpcFggPz8gZmFsc2UsXG4gICAgICAgICAgZmxpcFk6IGxlZ2FjeUNhbWVyYS5mbGlwWSA/PyBmYWxzZSxcbiAgICAgICAgICByb3RhdGlvbjogbGVnYWN5Q2FtZXJhLnJvdGF0ZSA/ICtsZWdhY3lDYW1lcmEucm90YXRlIGFzIFdlYmNhbVJvdGF0aW9uIDogMCxcbiAgICAgICAgICBhc3BlY3RSYXRpbzogJzQ6MycsXG4gICAgICAgICAgZXh0cmFEYXRhOiB7fVxuICAgICAgICB9XG5cbiAgICAgICAgYXdhaXQgaHR0cENsaWVudEFjdGlvbnMuc2VydmVyRGF0YWJhc2VJdGVtUG9zdChHbG9iYWxzLk1PT05SQUtFUl9EQi53ZWJjYW1zLk5BTUVTUEFDRSwgbGVnYWN5Q2FtZXJhLmlkLCB3ZWJjYW0pXG4gICAgICB9XG5cbiAgICAgIGF3YWl0IGh0dHBDbGllbnRBY3Rpb25zLnNlcnZlckRhdGFiYXNlSXRlbURlbGV0ZShHbG9iYWxzLk1PT05SQUtFUl9EQi5mbHVpZGQuTkFNRVNQQUNFLCBHbG9iYWxzLk1PT05SQUtFUl9EQi5mbHVpZGQuUk9PVFMuY2FtZXJhcy5uYW1lKVxuICAgIH1cbiAgfSxcblxuICBhc3luYyB1cGRhdGVXZWJjYW0gKHsgY29tbWl0IH0sIHBheWxvYWQ6IFdlYmNhbUNvbmZpZykge1xuICAgIGNvbW1pdCgnc2V0VXBkYXRlV2ViY2FtJywgcGF5bG9hZClcblxuICAgIFNvY2tldEFjdGlvbnMuc2VydmVyV2ViY2Ftc1dyaXRlKHBheWxvYWQpXG4gIH0sXG5cbiAgYXN5bmMgcmVtb3ZlV2ViY2FtICh7IGNvbW1pdCB9LCBwYXlsb2FkOiBzdHJpbmcpIHtcbiAgICBjb21taXQoJ3NldFJlbW92ZVdlYmNhbScsIHBheWxvYWQpXG5cbiAgICBTb2NrZXRBY3Rpb25zLnNlcnZlcldlYmNhbXNEZWxldGUocGF5bG9hZClcbiAgfSxcblxuICBhc3luYyB1cGRhdGVBY3RpdmVXZWJjYW0gKHsgY29tbWl0LCBzdGF0ZSB9LCBwYXlsb2FkOiBzdHJpbmcpIHtcbiAgICBjb21taXQoJ3NldEFjdGl2ZVdlYmNhbScsIHBheWxvYWQpXG5cbiAgICBTb2NrZXRBY3Rpb25zLnNlcnZlcldyaXRlKEdsb2JhbHMuTU9PTlJBS0VSX0RCLmZsdWlkZC5ST09UUy53ZWJjYW1zLm5hbWUgKyAnLmFjdGl2ZVdlYmNhbScsIHN0YXRlLmFjdGl2ZVdlYmNhbSlcbiAgfSxcblxuICBhc3luYyBvbldlYmNhbXNMaXN0ICh7IGNvbW1pdCB9LCBwYXlsb2FkOiB7IHdlYmNhbXM6IFdlYmNhbUNvbmZpZ1tdIH0pIHtcbiAgICBpZiAocGF5bG9hZCkge1xuICAgICAgY29tbWl0KCdzZXRXZWJjYW1zTGlzdCcsIHBheWxvYWQpXG4gICAgfVxuICB9LFxuXG4gIGFzeW5jIG9uV2ViY2Ftc0NoYW5nZWQgKHsgY29tbWl0IH0sIHBheWxvYWQ6IHsgd2ViY2FtczogV2ViY2FtQ29uZmlnW10gfSkge1xuICAgIGlmIChwYXlsb2FkKSB7XG4gICAgICBjb21taXQoJ3NldFdlYmNhbXNMaXN0JywgcGF5bG9hZClcbiAgICB9XG4gIH1cbn1cbiJdLCJtYXBwaW5ncyI6IkFBR0EsU0FBUyxxQkFBcUI7QUFDOUIsT0FBTyxzQkFBc0I7QUFDN0IsU0FBUyx5QkFBeUI7QUFDbEMsU0FBUyxlQUFlO0FBRXhCLE1BQU0sa0NBQTJFO0FBQUEsRUFDL0UsWUFBWTtBQUFBLEVBQ1osY0FBYztBQUFBLEVBQ2QsUUFBUTtBQUFBLEVBQ1IsVUFBVTtBQUNaO0FBRUEsTUFBTSx3QkFBeUM7QUFBQSxFQUM3QztBQUFBLEVBQ0E7QUFDRjtBQUVPLGFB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