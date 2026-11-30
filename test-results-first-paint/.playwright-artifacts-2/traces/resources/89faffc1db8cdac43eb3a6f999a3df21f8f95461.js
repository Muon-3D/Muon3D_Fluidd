var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __decorateClass = (decorators, target, key, kind) => {
  var result = kind > 1 ? void 0 : kind ? __getOwnPropDesc(target, key) : target;
  for (var i = decorators.length - 1, decorator; i >= 0; i--)
    if (decorator = decorators[i])
      result = (kind ? decorator(target, key, result) : decorator(result)) || result;
  if (kind && result) __defProp(target, key, result);
  return result;
};
import Vue from "/.vite-e2e/4291/deps/vue.js?v=9b9fafc7";
import { Component } from "/.vite-e2e/4291/deps/vue-property-decorator.js?v=9b9fafc7";
let ToolheadMixin = class extends Vue {
  get hasExtruder() {
    return this.$store.getters["printer/getHasExtruder"];
  }
  get hasMultipleExtruders() {
    return this.$store.getters["printer/getHasMultipleExtruders"];
  }
  get activeExtruder() {
    return this.$store.getters["printer/getActiveExtruder"];
  }
  get extruderReady() {
    const activeExtruder = this.activeExtruder;
    return activeExtruder?.can_extrude ?? (activeExtruder !== void 0 && activeExtruder.temperature >= 0 && activeExtruder.min_extrude_temp >= 0 && activeExtruder.temperature >= activeExtruder.min_extrude_temp);
  }
  get filamentDiameter() {
    return this.activeExtruder?.config?.filament_diameter || 1.75;
  }
  get nozzleDiameter() {
    return this.activeExtruder?.config?.nozzle_diameter || 0.4;
  }
  get maxExtrudeSpeed() {
    return this.activeExtruder?.config?.max_extrude_only_velocity || 500;
  }
  get maxExtrudeLength() {
    return this.activeExtruder?.config?.max_extrude_only_distance || 50;
  }
  get allHomed() {
    return this.$store.getters["printer/getHomedAxes"]("xyz");
  }
  get xyHomed() {
    return this.$store.getters["printer/getHomedAxes"]("xy");
  }
  get xHomed() {
    return this.$store.getters["printer/getHomedAxes"]("x");
  }
  get yHomed() {
    return this.$store.getters["printer/getHomedAxes"]("y");
  }
  get zHomed() {
    return this.$store.getters["printer/getHomedAxes"]("z");
  }
  get xHasMultipleSteppers() {
    return !!this.$store.getters["printer/getPrinterSettings"]("stepper_x1");
  }
  get yHasMultipleSteppers() {
    return !!this.$store.getters["printer/getPrinterSettings"]("stepper_y1");
  }
  get zHasMultipleSteppers() {
    return !!this.$store.getters["printer/getPrinterSettings"]("stepper_z1");
  }
  get hasHomingOverride() {
    return this.$store.getters["printer/getHasHomingOverride"];
  }
  get isManualProbeActive() {
    return this.$store.getters["printer/getIsManualProbeActive"];
  }
  get isBedScrewsAdjustActive() {
    return this.$store.getters["printer/getIsBedScrewsAdjustActive"];
  }
  get hasScrewsTiltAdjustResults() {
    return this.$store.getters["printer/getHasScrewsTiltAdjustResults"];
  }
};
ToolheadMixin = __decorateClass([
  Component
], ToolheadMixin);
export {
  ToolheadMixin as default
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbInRvb2xoZWFkLnRzIl0sInNvdXJjZXNDb250ZW50IjpbImltcG9ydCBWdWUgZnJvbSAndnVlJ1xuaW1wb3J0IHsgQ29tcG9uZW50IH0gZnJvbSAndnVlLXByb3BlcnR5LWRlY29yYXRvcidcbmltcG9ydCB0eXBlIHsgRXh0cnVkZXIgfSBmcm9tICdAL3N0b3JlL3ByaW50ZXIvdHlwZXMnXG5cbkBDb21wb25lbnRcbmV4cG9ydCBkZWZhdWx0IGNsYXNzIFRvb2xoZWFkTWl4aW4gZXh0ZW5kcyBWdWUge1xuICBnZXQgaGFzRXh0cnVkZXIgKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLiRzdG9yZS5nZXR0ZXJzWydwcmludGVyL2dldEhhc0V4dHJ1ZGVyJ10gYXMgYm9vbGVhblxuICB9XG5cbiAgZ2V0IGhhc011bHRpcGxlRXh0cnVkZXJzICgpOiBib29sZWFuIHtcbiAgICByZXR1cm4gdGhpcy4kc3RvcmUuZ2V0dGVyc1sncHJpbnRlci9nZXRIYXNNdWx0aXBsZUV4dHJ1ZGVycyddIGFzIGJvb2xlYW5cbiAgfVxuXG4gIGdldCBhY3RpdmVFeHRydWRlciAoKTogRXh0cnVkZXIgfCB1bmRlZmluZWQge1xuICAgIHJldHVybiB0aGlzLiRzdG9yZS5nZXR0ZXJzWydwcmludGVyL2dldEFjdGl2ZUV4dHJ1ZGVyJ10gYXMgRXh0cnVkZXIgfCB1bmRlZmluZWRcbiAgfVxuXG4gIGdldCBleHRydWRlclJlYWR5ICgpOiBib29sZWFuIHtcbiAgICBjb25zdCBhY3RpdmVFeHRydWRlciA9IHRoaXMuYWN0aXZlRXh0cnVkZXJcblxuICAgIHJldHVybiAoXG4gICAgICBhY3RpdmVFeHRydWRlcj8uY2FuX2V4dHJ1ZGUgPz9cbiAgICAgIChcbiAgICAgICAgYWN0aXZlRXh0cnVkZXIgIT09IHVuZGVmaW5lZCAmJlxuICAgICAgICBhY3RpdmVFeHRydWRlci50ZW1wZXJhdHVyZSA+PSAwICYmXG4gICAgICAgIGFjdGl2ZUV4dHJ1ZGVyLm1pbl9leHRydWRlX3RlbXAgPj0gMCAmJlxuICAgICAgICBhY3RpdmVFeHRydWRlci50ZW1wZXJhdHVyZSA+PSBhY3RpdmVFeHRydWRlci5taW5fZXh0cnVkZV90ZW1wXG4gICAgICApXG4gICAgKVxuICB9XG5cbiAgZ2V0IGZpbGFtZW50RGlhbWV0ZXIgKCk6IG51bWJlciB7XG4gICAgcmV0dXJuIHRoaXMuYWN0aXZlRXh0cnVkZXI/LmNvbmZpZz8uZmlsYW1lbnRfZGlhbWV0ZXIgfHwgMS43NVxuICB9XG5cbiAgZ2V0IG5venpsZURpYW1ldGVyICgpOiBudW1iZXIge1xuICAgIHJldHVybiB0aGlzLmFjdGl2ZUV4dHJ1ZGVyPy5jb25maWc/Lm5venpsZV9kaWFtZXRlciB8fCAwLjRcbiAgfVxuXG4gIGdldCBtYXhFeHRydWRlU3BlZWQgKCk6IG51bWJlciB7XG4gICAgcmV0dXJuIHRoaXMuYWN0aXZlRXh0cnVkZXI/LmNvbmZpZz8ubWF4X2V4dHJ1ZGVfb25seV92ZWxvY2l0eSB8fCA1MDBcbiAgfVxuXG4gIGdldCBtYXhFeHRydWRlTGVuZ3RoICgpOiBudW1iZXIge1xuICAgIHJldHVybiB0aGlzLmFjdGl2ZUV4dHJ1ZGVyPy5jb25maWc/Lm1heF9leHRydWRlX29ubHlfZGlzdGFuY2UgfHwgNTBcbiAgfVxuXG4gIGdldCBhbGxIb21lZCAoKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMuJHN0b3JlLmdldHRlcnNbJ3ByaW50ZXIvZ2V0SG9tZWRBeGVzJ10oJ3h5eicpIGFzIGJvb2xlYW5cbiAgfVxuXG4gIGdldCB4eUhvbWVkICgpOiBib29sZWFuIHtcbiAgICByZXR1cm4gdGhpcy4kc3RvcmUuZ2V0dGVyc1sncHJpbnRlci9nZXRIb21lZEF4ZXMnXSgneHknKSBhcyBib29sZWFuXG4gIH1cblxuICBnZXQgeEhvbWVkICgpOiBib29sZWFuIHtcbiAgICByZXR1cm4gdGhpcy4kc3RvcmUuZ2V0dGVyc1sncHJpbnRlci9nZXRIb21lZEF4ZXMnXSgneCcpIGFzIGJvb2xlYW5cbiAgfVxuXG4gIGdldCB5SG9tZWQgKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLiRzdG9yZS5nZXR0ZXJzWydwcmludGVyL2dldEhvbWVkQXhlcyddKCd5JykgYXMgYm9vbGVhblxuICB9XG5cbiAgZ2V0IHpIb21lZCAoKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMuJHN0b3JlLmdldHRlcnNbJ3ByaW50ZXIvZ2V0SG9tZWRBeGVzJ10oJ3onKSBhcyBib29sZWFuXG4gIH1cblxuICBnZXQgeEhhc011bHRpcGxlU3RlcHBlcnMgKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiAhIXRoaXMuJHN0b3JlLmdldHRlcnNbJ3ByaW50ZXIvZ2V0UHJpbnRlclNldHRpbmdzJ10oJ3N0ZXBwZXJfeDEnKSBhcyBib29sZWFuXG4gIH1cblxuICBnZXQgeUhhc011bHRpcGxlU3RlcHBlcnMgKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiAhIXRoaXMuJHN0b3JlLmdldHRlcnNbJ3ByaW50ZXIvZ2V0UHJpbnRlclNldHRpbmdzJ10oJ3N0ZXBwZXJfeTEnKSBhcyBib29sZWFuXG4gIH1cblxuICBnZXQgekhhc011bHRpcGxlU3RlcHBlcnMgKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiAhIXRoaXMuJHN0b3JlLmdldHRlcnNbJ3ByaW50ZXIvZ2V0UHJpbnRlclNldHRpbmdzJ10oJ3N0ZXBwZXJfejEnKSBhcyBib29sZWFuXG4gIH1cblxuICBnZXQgaGFzSG9taW5nT3ZlcnJpZGUgKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLiRzdG9yZS5nZXR0ZXJzWydwcmludGVyL2dldEhhc0hvbWluZ092ZXJyaWRlJ10gYXMgYm9vbGVhblxuICB9XG5cbiAgZ2V0IGlzTWFudWFsUHJvYmVBY3RpdmUgKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLiRzdG9yZS5nZXR0ZXJzWydwcmludGVyL2dldElzTWFudWFsUHJvYmVBY3RpdmUnXSBhcyBib29sZWFuXG4gIH1cblxuICBnZXQgaXNCZWRTY3Jld3NBZGp1c3RBY3RpdmUgKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLiRzdG9yZS5nZXR0ZXJzWydwcmludGVyL2dldElzQmVkU2NyZXdzQWRqdXN0QWN0aXZlJ10gYXMgYm9vbGVhblxuICB9XG5cbiAgZ2V0IGhhc1NjcmV3c1RpbHRBZGp1c3RSZXN1bHRzICgpOiBib29sZWFuIHtcbiAgICByZXR1cm4gdGhpcy4kc3RvcmUuZ2V0dGVyc1sncHJpbnRlci9nZXRIYXNTY3Jld3NUaWx0QWRqdXN0UmVzdWx0cyddIGFzIGJvb2xlYW5cbiAgfVxufVxuIl0sIm1hcHBpbmdzIjoiOzs7Ozs7Ozs7O0FBQUEsT0FBTyxTQUFTO0FBQ2hCLFNBQVMsaUJBQWlCO0FBSTFCLElBQXFCLGdCQUFyQixjQUEyQyxJQUFJO0FBQUEsRUFDN0MsSUFBSSxjQUF3QjtBQUMxQixXQUFPLEtBQUssT0FBTyxRQUFRLHdCQUF3QjtBQUFBLEVBQ3JEO0FBQUEsRUFFQSxJQUFJLHVCQUFpQztBQUNuQyxXQUFPLEtBQUssT0FBTyxRQUFRLGlDQUFpQztBQUFBLEVBQzlEO0FBQUEsRUFFQSxJQUFJLGlCQUF3QztBQUMxQyxXQUFPLEtBQUssT0FBTyxRQUFRLDJCQUEyQjtBQUFBLEVBQ3hEO0FBQUEsRUFFQSxJQUFJLGdCQUEwQjtBQUM1QixVQUFNLGlCQUFpQixLQUFLO0FBRTVCLFdBQ0UsZ0JBQWdCLGdCQUVkLG1CQUFtQixVQUNuQixlQUFlLGVBQWUsS0FDOUIsZUFBZSxvQkFBb0IsS0FDbkMsZUFBZSxlQUFlLGVBQWU7QUFBQSxFQUduRDtBQUFBLEVBRUEsSUFBSSxtQkFBNEI7QUFDOUIsV0FBTyxLQUFLLGdCQUFnQixRQUFRLHFCQUFxQjtBQUFBLEVBQzNEO0FBQUEsRUFFQSxJQUFJLGlCQUEwQjtBQUM1QixXQUFPLEtBQUssZ0JBQWdCLFFBQVEsbUJBQW1CO0FBQUEsRUFDekQ7QUFBQSxFQUVBLElBQUksa0JBQTJCO0FBQzdCLFdBQU8sS0FBSyxnQkFBZ0IsUUFBUSw2QkFBNkI7QUFBQSxFQUNuRTtBQUFBLEVBRUEsSUFBSSxtQkFBNEI7QUFDOUIsV0FBTyxLQUFLLGdCQUFnQixRQUFRLDZCQUE2QjtBQUFBLEVBQ25FO0FBQUEsRUFFQSxJQUFJLFdBQXFCO0FBQ3ZCLFdBQU8sS0FBSyxPQUFPLFFBQVEsc0JBQXNCLEVBQUUsS0FBSztBQUFBLEVBQzFEO0FBQUEsRUFFQSxJQUFJLFVBQW9CO0FBQ3RCLFdBQU8sS0FBSyxPQUFPLFFBQVEsc0JBQXNCLEVBQUUsSUFBSTtBQUFBLEVBQ3pEO0FBQUEsRUFFQSxJQUFJLFNBQW1CO0FBQ3JCLFdBQU8sS0FBSyxPQUFPLFFBQVEsc0JBQXNCLEVBQUUsR0FBRztBQUFBLEVBQ3hEO0FBQUEsRUFFQSxJQUFJLFNBQW1CO0FBQ3JCLFdBQU8sS0FBSyxPQUFPLFFBQVEsc0JBQXNCLEVBQUUsR0FBRztBQUFBLEVBQ3hEO0FBQUEsRUFFQSxJQUFJLFNBQW1CO0FBQ3JCLFdBQU8sS0FBSyxPQUFPLFFBQVEsc0JBQXNCLEVBQUUsR0FBRztBQUFBLEVBQ3hEO0FBQUEsRUFFQSxJQUFJLHVCQUFpQztBQUNuQyxXQUFPLENBQUMsQ0FBQyxLQUFLLE9BQU8sUUFBUSw0QkFBNEIsRUFBRSxZQUFZO0FBQUEsRUFDekU7QUFBQSxFQUVBLElBQUksdUJBQWlDO0FBQ25DLFdBQU8sQ0FBQyxDQUFDLEtBQUssT0FBTyxRQUFRLDRCQUE0QixFQUFFLFlBQVk7QUFBQSxFQUN6RTtBQUFBLEVBRUEsSUFBSSx1QkFBaUM7QUFDbkMsV0FBTyxDQUFDLENBQUMsS0FBSyxPQUFPLFFBQVEsNEJBQTRCLEVBQUUsWUFBWTtBQUFBLEVBQ3pFO0FBQUEsRUFFQSxJQUFJLG9CQUE4QjtBQUNoQyxXQUFPLEtBQUssT0FBTyxRQUFRLDhCQUE4QjtBQUFBLEVBQzNEO0FBQUEsRUFFQSxJQUFJLHNCQUFnQztBQUNsQyxXQUFPLEtBQUssT0FBTyxRQUFRLGdDQUFnQztBQUFBLEVBQzdEO0FBQUEsRUFFQSxJQUFJLDBCQUFvQztBQUN0QyxXQUFPLEtBQUssT0FBTyxRQUFRLG9DQUFvQztBQUFBLEVBQ2pFO0FBQUEsRUFFQSxJQUFJLDZCQUF1QztBQUN6QyxXQUFPLEtBQUssT0FBTyxRQUFRLHVDQUF1QztBQUFBLEVBQ3BFO0FBQ0Y7QUExRnFCLGdCQUFyQjtBQUFBLEVBREM7QUFBQSxHQUNvQjtBQUFyQjtBQUFBLEVBQU8saUJBTFA7QUFBQTsiLCJuYW1lcyI6W119