import {
  quotaErrorCallbacks
} from "./chunk-BG4JH7UG.js";
import {
  finalAssertExports,
  logger
} from "./chunk-5EQ32IZM.js";

// ../fluidd-e2e/node_modules/workbox-core/registerQuotaErrorCallback.js
function registerQuotaErrorCallback(callback) {
  if (true) {
    finalAssertExports.isType(callback, "function", {
      moduleName: "workbox-core",
      funcName: "register",
      paramName: "callback"
    });
  }
  quotaErrorCallbacks.add(callback);
  if (true) {
    logger.log("Registered a callback to respond to quota errors.", callback);
  }
}

// ../fluidd-e2e/node_modules/workbox-core/_private/dontWaitFor.js
function dontWaitFor(promise) {
  void promise.then(() => {
  });
}

export {
  registerQuotaErrorCallback,
  dontWaitFor
};
//# sourceMappingURL=chunk-JC6VGLCX.js.map
