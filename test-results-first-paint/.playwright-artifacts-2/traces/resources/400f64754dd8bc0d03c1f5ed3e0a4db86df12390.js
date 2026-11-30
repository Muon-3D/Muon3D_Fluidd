import _Vue from "/.vite-e2e/4291/deps/vue.js?v=9b9fafc7";
import { EventBus } from "/src/eventBus.ts";
import { consola } from "/.vite-e2e/4291/deps/consola.js?v=9b9fafc7";
import axios, { AxiosError } from "/.vite-e2e/4291/deps/axios.js?v=9b9fafc7";
import { Globals } from "/src/globals.ts";
import { isManagedApiUrl } from "/src/services/muon-cloud/origin.ts";
import { policyRefusedText } from "/src/services/managed-transport/refusal.ts";
const createHttpClient = (store) => {
  const httpClient = axios.create({
    withAuth: true,
    timeout: Globals.NETWORK_REQUEST_TIMEOUT
  });
  httpClient.defaults.headers.common["Content-Type"] = "application/json";
  const unauthenticatedPaths = [
    "/access/login",
    "/access/refresh_token"
  ];
  const handledErrorRequests = {
    400: [
      "/access/login"
    ],
    // Behind the muon-link Bluetooth bridge the printer refuses these for
    // every role. The socket opens without a one-shot token, and the page
    // keeps the printer's address when it can't learn its name (KAN-435).
    403: [
      "/access/oneshot_token",
      "/server/muon/identity"
    ],
    502: [
      "/access/oneshot_token",
      "/access/user"
    ]
  };
  const quietErrorRequests = [
    "/server/muon/dev_mode/request",
    "/server/muon/identity/name",
    "/server/muon/timezone",
    "/access/settings"
  ];
  const requestInterceptor = async (config) => {
    if (config.url !== "/access/refresh_jwt") {
      const isExpiring = await store.dispatch("auth/checkToken");
      if (isExpiring) {
        const token = await store.dispatch("auth/refreshTokens");
        if (token) config.headers.Authorization = `Bearer ${token}`;
      }
    }
    const path = config.url || "";
    if (unauthenticatedPaths.includes(path)) config.withAuth = false;
    return config;
  };
  const responseInterceptor = (response) => {
    switch (response.status) {
      case 200:
        if (store.state.config.apiUrl && response.config.baseURL === store.state.config.apiUrl && response.config.withAuth) {
          store.commit("auth/setAuthenticated", true);
        }
        break;
      default:
    }
    return response;
  };
  const errorInterceptor = (error) => {
    let message;
    if (!error.response || error.code === "ERR_NETWORK") {
      if (error.message) message = error.message;
      consola.debug(message || "Network error");
      return Promise.reject(error);
    }
    if (typeof error.response.data === "object") {
      const answer = error.response.data.error;
      message = typeof answer === "string" ? answer : answer?.message;
    } else {
      message = error.response.data;
    }
    const url = error.config?.url || "";
    const quiet = quietErrorRequests.includes(url) || url.startsWith("/server/muon/usb/");
    if (error.response.status === 403 && isManagedApiUrl(store.state.config.apiUrl) && (error.config?.method ?? "get").toLowerCase() === "get" && (/muon-link policy refused/.test(message ?? "") || policyRefusedText(message))) {
      consola.debug("Refused through Muon3D", url, message);
      return Promise.reject(error);
    }
    switch (error.response.status) {
      case 500:
        consola.debug(error.response.status, error.message, message);
        if (!quiet) EventBus.$emit(message || "Server error", { type: "error" });
        break;
      case 502:
      case 403:
      case 400:
        consola.debug(error.response.status, error.message, message);
        if (!quiet && !handledErrorRequests[error.response.status].includes(url)) {
          EventBus.$emit(message || "Server error", { type: "error" });
        }
        break;
      case 401:
        if (error.config?.withAuth) {
          store.dispatch("auth/logout");
        }
        break;
      case 404:
        consola.debug(error.response.status, error.message, message);
        break;
      default:
        consola.debug(error.response.status, error.message);
        if (!quiet) EventBus.$emit(message || "Server error", { type: "error" });
    }
    return Promise.reject(error);
  };
  httpClient.interceptors.request.use(requestInterceptor, errorInterceptor);
  httpClient.interceptors.response.use(responseInterceptor, errorInterceptor);
  return httpClient;
};
export const HttpClientPlugin = {
  install(Vue, options) {
    if (!options?.store) {
      throw new Error("store is required");
    }
    const httpClient = createHttpClient(options.store);
    Vue.prototype.$httpClient = httpClient;
    Vue.$httpClient = httpClient;
  }
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbImh0dHBDbGllbnQudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IF9WdWUgZnJvbSAndnVlJ1xuaW1wb3J0IHsgRXZlbnRCdXMgfSBmcm9tICdAL2V2ZW50QnVzJ1xuaW1wb3J0IHsgY29uc29sYSB9IGZyb20gJ2NvbnNvbGEnXG5pbXBvcnQgYXhpb3MsIHsgQXhpb3NFcnJvciwgdHlwZSBJbnRlcm5hbEF4aW9zUmVxdWVzdENvbmZpZywgdHlwZSBBeGlvc1Jlc3BvbnNlIH0gZnJvbSAnYXhpb3MnXG5pbXBvcnQgeyBHbG9iYWxzIH0gZnJvbSAnQC9nbG9iYWxzJ1xuaW1wb3J0IHR5cGUgeyBTdG9yZSB9IGZyb20gJ3Z1ZXgnXG5pbXBvcnQgdHlwZSB7IFJvb3RTdGF0ZSB9IGZyb20gJ0Avc3RvcmUvdHlwZXMnXG5pbXBvcnQgeyBpc01hbmFnZWRBcGlVcmwgfSBmcm9tICdAL3NlcnZpY2VzL211b24tY2xvdWQvb3JpZ2luJ1xuaW1wb3J0IHsgcG9saWN5UmVmdXNlZFRleHQgfSBmcm9tICdAL3NlcnZpY2VzL21hbmFnZWQtdHJhbnNwb3J0L3JlZnVzYWwnXG5cbmNvbnN0IGNyZWF0ZUh0dHBDbGllbnQgPSAoc3RvcmU6IFN0b3JlPFJvb3RTdGF0ZT4pID0+IHtcbiAgLy8gQ3JlYXRlIGEgYmFzZSBpbnN0YW5jZSB3aXRoIHNhbmUgZGVmYXVsdHMuXG4gIGNvbnN0IGh0dHBDbGllbnQgPSBheGlvcy5jcmVhdGUoe1xuICAgIHdpdGhBdXRoOiB0cnVlLFxuICAgIHRpbWVvdXQ6IEdsb2JhbHMuTkVUV09SS19SRVFVRVNUX1RJTUVPVVRcbiAgfSlcblxuICBodHRwQ2xpZW50LmRlZmF1bHRzLmhlYWRlcnMuY29tbW9uWydDb250ZW50LVR5cGUnXSA9ICdhcHBsaWNhdGlvbi9qc29uJ1xuXG4gIC8vIEZvciB0aGVzZSBwYXRocywgd2UgZm9yY2UgcmVtb3ZlIHRoZSB3aXRoQXV0aCBmbGFnLlxuICBjb25zdCB1bmF1dGhlbnRpY2F0ZWRQYXRocyA9IFtcbiAgICAnL2FjY2Vzcy9sb2dpbicsXG4gICAgJy9hY2Nlc3MvcmVmcmVzaF90b2tlbidcbiAgXVxuXG4gIC8vIEZvciB0aGVzZSBwYXRocywgd2UgZG9uJ3QgZW1pdCBhbiBlcnJvciBiZWNhdXNlIHdlIGhhbmRsZSB0aGVtXG4gIC8vIGRvd25zdHJlYW0uXG4gIGNvbnN0IGhhbmRsZWRFcnJvclJlcXVlc3RzID0ge1xuICAgIDQwMDogW1xuICAgICAgJy9hY2Nlc3MvbG9naW4nXG4gICAgXSxcbiAgICAvLyBCZWhpbmQgdGhlIG11b24tbGluayBCbHVldG9vdGggYnJpZGdlIHRoZSBwcmludGVyIHJlZnVzZXMgdGhlc2UgZm9yXG4gICAgLy8gZXZlcnkgcm9sZS4gVGhlIHNvY2tldCBvcGVucyB3aXRob3V0IGEgb25lLXNob3QgdG9rZW4sIGFuZCB0aGUgcGFnZVxuICAgIC8vIGtlZXBzIHRoZSBwcmludGVyJ3MgYWRkcmVzcyB3aGVuIGl0IGNhbid0IGxlYXJuIGl0cyBuYW1lIChLQU4tNDM1KS5cbiAgICA0MDM6IFtcbiAgICAgICcvYWNjZXNzL29uZXNob3RfdG9rZW4nLFxuICAgICAgJy9zZXJ2ZXIvbXVvbi9pZGVudGl0eSdcbiAgICBdLFxuICAgIDUwMjogW1xuICAgICAgJy9hY2Nlc3Mvb25lc2hvdF90b2tlbicsXG4gICAgICAnL2FjY2Vzcy91c2VyJ1xuICAgIF1cbiAgfVxuXG4gIC8vIEZvciB0aGVzZSBwYXRocywgbm8gc3RhdHVzIGlzIHRvYXN0ZWQ6IHRoZSBwYWdlIHRoYXQgYXNrZWQgc2hvd3MgdGhlXG4gIC8vIHByaW50ZXIncyBhbnN3ZXIgaXRzZWxmIChhIGRldmVsb3Blci1tb2RlIHJlZnVzYWwgbmFtZXMgd2hvIG1heSBhc2spLlxuICBjb25zdCBxdWlldEVycm9yUmVxdWVzdHMgPSBbXG4gICAgJy9zZXJ2ZXIvbXVvbi9kZXZfbW9kZS9yZXF1ZXN0JyxcbiAgICAnL3NlcnZlci9tdW9uL2lkZW50aXR5L25hbWUnLFxuICAgICcvc2VydmVyL211b24vdGltZXpvbmUnLFxuICAgICcvYWNjZXNzL3NldHRpbmdzJ1xuICBdXG5cbiAgY29uc3QgcmVxdWVzdEludGVyY2VwdG9yID0gYXN5bmMgKGNvbmZpZzogSW50ZXJuYWxBeGlvc1JlcXVlc3RDb25maWcpID0+IHtcbiAgICAvLyBDaGVjayBvdXIgYXV0aCB0b2tlbi5cbiAgICAvLyBJZiB0aGUgdG9rZW4gaXMgYWJvdXQgdG8gZXhwaXJlLi4uXG4gICAgLy8gQXR0ZW1wdCB0byByZWZyZXNoIHRoZSB0b2tlbi5cbiAgICAvLyBUaGlzIHdvdWxkIG9ubHkgcnVuIGlmIHdlIGhhdmUgdG9rZW5zIGRlZmluZWQuIE90aGVyd2lzZSBpdCdzXG4gICAgLy8gYXNzdW1lZCB3ZSdyZSB0cnVzdGVkIGJ5IG1vb25yYWtlci5cbiAgICAvLyBEb24ndCBjaGVjayBmb3IgdGhlIHJlZnJlc2ggdG9rZW4gcGF0aFxuICAgIGlmIChjb25maWcudXJsICE9PSAnL2FjY2Vzcy9yZWZyZXNoX2p3dCcpIHtcbiAgICAgIGNvbnN0IGlzRXhwaXJpbmcgPSBhd2FpdCBzdG9yZS5kaXNwYXRjaCgnYXV0aC9jaGVja1Rva2VuJylcbiAgICAgIGlmIChpc0V4cGlyaW5nKSB7XG4gICAgICAgIGNvbnN0IHRva2VuID0gYXdhaXQgc3RvcmUuZGlzcGF0Y2goJ2F1dGgvcmVmcmVzaFRva2VucycpXG4gICAgICAgIGlmICh0b2tlbikgY29uZmlnLmhlYWRlcnMuQXV0aG9yaXphdGlvbiA9IGBCZWFyZXIgJHt0b2tlbn1gXG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gSWYgdGhpcyBpcyBhIHJlcXVlc3QgZm9yIGFuIGFwaSBwYXRoIGtub3duIHRvIG5vdCBiZSBhdXRoZW50aWNhdGVkLCB0aGVuXG4gICAgLy8gcmVtb3ZlIHRoZSB3aXRoQXV0aCBmbGFnLlxuICAgIGNvbnN0IHBhdGggPSBjb25maWcudXJsIHx8ICcnXG4gICAgaWYgKHVuYXV0aGVudGljYXRlZFBhdGhzLmluY2x1ZGVzKHBhdGgpKSBjb25maWcud2l0aEF1dGggPSBmYWxzZVxuXG4gICAgcmV0dXJuIGNvbmZpZ1xuICB9XG5cbiAgY29uc3QgcmVzcG9uc2VJbnRlcmNlcHRvciA9IChyZXNwb25zZTogQXhpb3NSZXNwb25zZSkgPT4ge1xuICAgIHN3aXRjaCAocmVzcG9uc2Uuc3RhdHVzKSB7XG4gICAgICBjYXNlIDIwMDpcbiAgICAgIC8vIFdlIGNhbiByZWFzb25hYmx5IGFzc3VtZSB0aGF0IHN1Y2Nlc3NmdWxsIG1vb25yYWtlciByZXNwb25zZXNcbiAgICAgIC8vIGRldGVybWluZSBhIHVzZXIgaXMgdHJ1c3RlZCBvciBhdXRoZW50aWNhdGVkIGluIHNvbWUgd2F5LlxuICAgICAgICBpZiAoXG4gICAgICAgICAgc3RvcmUuc3RhdGUuY29uZmlnLmFwaVVybCAmJlxuICAgICAgICAgIHJlc3BvbnNlLmNvbmZpZy5iYXNlVVJMID09PSBzdG9yZS5zdGF0ZS5jb25maWcuYXBpVXJsICYmXG4gICAgICAgICAgcmVzcG9uc2UuY29uZmlnLndpdGhBdXRoXG4gICAgICAgICkge1xuICAgICAgICAvLyBTZXQgYXV0aGVudGljYXRlZCB0byB0cnVlLlxuICAgICAgICAgIHN0b3JlLmNvbW1pdCgnYXV0aC9zZXRBdXRoZW50aWNhdGVkJywgdHJ1ZSlcbiAgICAgICAgfVxuICAgICAgICBicmVha1xuICAgICAgZGVmYXVsdDpcbiAgICB9XG4gICAgcmV0dXJuIHJlc3BvbnNlXG4gIH1cblxuICBjb25zdCBlcnJvckludGVyY2VwdG9yID0gKGVycm9yOiBBeGlvc0Vycm9yPHN0cmluZyB8IHsgZXJyb3I/OiBzdHJpbmcgfCB7IG1lc3NhZ2U/OiBzdHJpbmd9IH0gfCB1bmRlZmluZWQ+KSA9PiB7XG4gICAgbGV0IG1lc3NhZ2U6IHN0cmluZyB8IHVuZGVmaW5lZFxuXG4gICAgLy8gQ2hlY2sgaWYgaXRzIGEgbmV0d29yayAvIHNlcnZlciBlcnJvci5cbiAgICBpZiAoIWVycm9yLnJlc3BvbnNlIHx8IGVycm9yLmNvZGUgPT09ICdFUlJfTkVUV09SSycpIHtcbiAgICAvLyBOZXR3b3JrIC8gU2VydmVyIEVycm9yLlxuICAgICAgaWYgKGVycm9yLm1lc3NhZ2UpIG1lc3NhZ2UgPSBlcnJvci5tZXNzYWdlXG4gICAgICBjb25zb2xhLmRlYnVnKG1lc3NhZ2UgfHwgJ05ldHdvcmsgZXJyb3InKVxuICAgICAgcmV0dXJuIFByb21pc2UucmVqZWN0KGVycm9yKVxuICAgIH1cblxuICAgIC8vIEFsbCBvdGhlciBlcnJvcnMuIG11b24tbGluayBhbnN3ZXJzIGEgcmVmdXNhbCBhcyB7XCJlcnJvclwiOiBcIjx3aHk+XCJ9LlxuICAgIGlmICh0eXBlb2YgZXJyb3IucmVzcG9uc2UuZGF0YSA9PT0gJ29iamVjdCcpIHtcbiAgICAgIGNvbnN0IGFuc3dlciA9IGVycm9yLnJlc3BvbnNlLmRhdGEuZXJyb3JcbiAgICAgIG1lc3NhZ2UgPSB0eXBlb2YgYW5zd2VyID09PSAnc3RyaW5nJyA/IGFuc3dlciA6IGFuc3dlcj8ubWVzc2FnZVxuICAgIH0gZWxzZSB7XG4gICAgICBtZXNzYWdlID0gZXJyb3IucmVzcG9uc2UuZGF0YVxuICAgIH1cblxuICAgIGNvbnN0IHVybCA9IGVycm9yLmNvbmZpZz8udXJsIHx8ICcnXG4gICAgLy8gVGhlIFVTQiByb3V0ZXMgYW5zd2VyIGluIHRoZSBwYWdlIGl0c2VsZiAoYSBzdGljayB0aGF0IGlzIGdvbmUsIG5vIHNwYWNlLi4uKS5cbiAgICBjb25zdCBxdWlldCA9IHF1aWV0RXJyb3JSZXF1ZXN0cy5pbmNsdWRlcyh1cmwpIHx8IHVybC5zdGFydHNXaXRoKCcvc2VydmVyL211b24vdXNiLycpXG5cbiAgICAvLyBBIGNsb3VkIHByaW50ZXIncyBnYXRld2F5IHJlZnVzZXMgd2hhdCBhIHJlbW90ZSBzZXNzaW9uIG1heSBuZXZlclxuICAgIC8vIHJlYWNoIChNb29ucmFrZXIncyB1c2VycywgdGhlIEF1eCBBUEksIHVwZGF0ZXMpLiBBIHJlYWQgcmVmdXNlZCB0aGF0XG4gICAgLy8gd2F5IGlzIGV4cGVjdGVkLCBhbmQgdGhlIHBhZ2Ugc2hvd3MgdGhlIGZlYXR1cmUgYXMgdW5hdmFpbGFibGU7IGFcbiAgICAvLyB0b2FzdCBvbiBlYWNoIG9uZSBvbmx5IHNhaWQgXCJTZXJ2ZXIgZXJyb3JcIiAoMTQgT2N0IDIwMjYpLlxuICAgIGlmIChcbiAgICAgIGVycm9yLnJlc3BvbnNlLnN0YXR1cyA9PT0gNDAzICYmXG4gICAgICBpc01hbmFnZWRBcGlVcmwoc3RvcmUuc3RhdGUuY29uZmlnLmFwaVVybCkgJiZcbiAgICAgIChlcnJvci5jb25maWc/Lm1ldGhvZCA/PyAnZ2V0JykudG9Mb3dlckNhc2UoKSA9PT0gJ2dldCcgJiZcbiAgICAgICgvbXVvbi1saW5rIHBvbGljeSByZWZ1c2VkLy50ZXN0KG1lc3NhZ2UgPz8gJycpIHx8IHBvbGljeVJlZnVzZWRUZXh0KG1lc3NhZ2UpKVxuICAgICkge1xuICAgICAgY29uc29sYS5kZWJ1ZygnUmVmdXNlZCB0aHJvdWdoIE11b24zRCcsIHVybCwgbWVzc2FnZSlcbiAgICAgIHJldHVybiBQcm9taXNlLnJlamVjdChlcnJvcilcbiAgICB9XG4gICAgc3dpdGNoIChlcnJvci5yZXNwb25zZS5zdGF0dXMpIHtcbiAgICAgIGNhc2UgNTAwOlxuICAgICAgICBjb25zb2xhLmRlYnVnKGVycm9yLnJlc3BvbnNlLnN0YXR1cywgZXJyb3IubWVzc2FnZSwgbWVzc2FnZSlcbiAgICAgICAgaWYgKCFxdWlldCkgRXZlbnRCdXMuJGVtaXQobWVzc2FnZSB8fCAnU2VydmVyIGVycm9yJywgeyB0eXBlOiAnZXJyb3InIH0pXG4gICAgICAgIGJyZWFrXG4gICAgICBjYXNlIDUwMjpcbiAgICAgIGNhc2UgNDAzOlxuICAgICAgY2FzZSA0MDA6XG4gICAgICAgIGNvbnNvbGEuZGVidWcoZXJyb3IucmVzcG9uc2Uuc3RhdHVzLCBlcnJvci5tZXNzYWdlLCBtZXNzYWdlKVxuICAgICAgICBpZiAoIXF1aWV0ICYmICFoYW5kbGVkRXJyb3JSZXF1ZXN0c1tlcnJvci5yZXNwb25zZS5zdGF0dXNdLmluY2x1ZGVzKHVybCkpIHtcbiAgICAgICAgICBFdmVudEJ1cy4kZW1pdChtZXNzYWdlIHx8ICdTZXJ2ZXIgZXJyb3InLCB7IHR5cGU6ICdlcnJvcicgfSlcbiAgICAgICAgfVxuICAgICAgICBicmVha1xuICAgICAgY2FzZSA0MDE6XG4gICAgICAgIGlmIChlcnJvci5jb25maWc/LndpdGhBdXRoKSB7XG4gICAgICAgIC8vIGxvZ291dC5cbiAgICAgICAgICBzdG9yZS5kaXNwYXRjaCgnYXV0aC9sb2dvdXQnKVxuICAgICAgICB9XG4gICAgICAgIGJyZWFrXG4gICAgICBjYXNlIDQwNDpcbiAgICAgICAgY29uc29sYS5kZWJ1ZyhlcnJvci5yZXNwb25zZS5zdGF0dXMsIGVycm9yLm1lc3NhZ2UsIG1lc3NhZ2UpXG4gICAgICAgIC8vIEV2ZW50QnVzLiRlbWl0KG1lc3NhZ2UgfHwgJ1NlcnZlciBlcnJvcicsIHsgdHlwZTogJ3dhcm5pbmcnIH0pXG4gICAgICAgIGJyZWFrXG4gICAgICBkZWZhdWx0OlxuICAgICAgICBjb25zb2xhLmRlYnVnKGVycm9yLnJlc3BvbnNlLnN0YXR1cywgZXJyb3IubWVzc2FnZSlcbiAgICAgICAgaWYgKCFxdWlldCkgRXZlbnRCdXMuJGVtaXQobWVzc2FnZSB8fCAnU2VydmVyIGVycm9yJywgeyB0eXBlOiAnZXJyb3InIH0pXG4gICAgfVxuXG4gICAgcmV0dXJuIFByb21pc2UucmVqZWN0KGVycm9yKVxuICB9XG5cbiAgaHR0cENsaWVudC5pbnRlcmNlcHRvcnMucmVxdWVzdC51c2UocmVxdWVzdEludGVyY2VwdG9yLCBlcnJvckludGVyY2VwdG9yKVxuICBodHRwQ2xpZW50LmludGVyY2VwdG9ycy5yZXNwb25zZS51c2UocmVzcG9uc2VJbnRlcmNlcHRvciwgZXJyb3JJbnRlcmNlcHRvcilcblxuICByZXR1cm4gaHR0cENsaWVudFxufVxuXG4vLyBFeHRlbmQgYXhpb3MgY29uZmlnIHRvIGluY2x1ZGUgYW55dGhpbmcgd2UgbWF5IG5lZWQuXG5kZWNsYXJlIG1vZHVsZSAnYXhpb3MnIHtcbiAgZXhwb3J0IGludGVyZmFjZSBBeGlvc1JlcXVlc3RDb25maWcge1xuICAgIC8vIEVuYWJsZXMgYXhpb3MgdG8gcmVkaXJlY3QgaWYgd2UgZW5jb3VudGVyIGEgNDAxLCBhbmQgc2V0cyB0aGVcbiAgICAvLyBhdXRoZW50aWNhdGVkIGZsYWcgZGVwZW5kYW50IG9uIG91ciByZXNwb25zZXMuXG4gICAgd2l0aEF1dGg/OiBib29sZWFuO1xuICB9XG59XG5cbmV4cG9ydCBjb25zdCBIdHRwQ2xpZW50UGx1Z2luID0ge1xuICBpbnN0YWxsIChWdWU6IHR5cGVvZiBfVnVlLCBvcHRpb25zPzogSHR0cENsaWVudFBsdWdpbk9wdGlvbnMpIHtcbiAgICBpZiAoIW9wdGlvbnM/LnN0b3JlKSB7XG4gICAgICB0aHJvdyBuZXcgRXJyb3IoJ3N0b3JlIGlzIHJlcXVpcmVkJylcbiAgICB9XG5cbiAgICBjb25zdCBodHRwQ2xpZW50ID0gY3JlYXRlSHR0cENsaWVudChvcHRpb25zLnN0b3JlKVxuICAgIFZ1ZS5wcm90b3R5cGUuJGh0dHBDbGllbnQgPSBodHRwQ2xpZW50XG4gICAgVnVlLiRodHRwQ2xpZW50ID0gaHR0cENsaWVudFxuICB9XG59XG5cbmludGVyZmFjZSBIdHRwQ2xpZW50UGx1Z2luT3B0aW9ucyB7XG4gIHN0b3JlPzogU3RvcmU8Um9vdFN0YXRlPlxufVxuXG5kZWNsYXJlIG1vZHVsZSAndnVlL3R5cGVzL3Z1ZScge1xuICBpbnRlcmZhY2UgVnVlIHtcbiAgICAkaHR0cENsaWVudDogUmV0dXJuVHlwZTx0eXBlb2YgY3JlYXRlSHR0cENsaWVudD47XG4gIH1cblxuICBpbnRlcmZhY2UgVnVlQ29uc3RydWN0b3Ige1xuICAgICRodHRwQ2xpZW50OiBSZXR1cm5UeXBlPHR5cGVvZiBjcmVhdGVIdHRwQ2xpZW50PjtcbiAgfVxufVxuIl0sIm1hcHBpbmdzIjoiQUFBQSxPQUFPLFVBQVU7QUFDakIsU0FBUyxnQkFBZ0I7QUFDekIsU0FBUyxlQUFlO0FBQ3hCLE9BQU8sU0FBUyxrQkFBdUU7QUFDdkYsU0FBUyxlQUFlO0FBR3hCLFNBQVMsdUJBQXVCO0FBQ2hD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