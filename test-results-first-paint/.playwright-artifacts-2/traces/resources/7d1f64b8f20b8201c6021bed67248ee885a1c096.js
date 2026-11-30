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
import { Component, Vue, Watch } from "/.vite-e2e/4291/deps/vue-property-decorator.js?v=9b9fafc7";
import { PositionPredictor, PredictionLoop } from "/src/services/control/position-predict.ts";
const engines = /* @__PURE__ */ new WeakMap();
let PredictedHeadMixin = class extends Vue {
  /** X, Y, Z to draw, or null before the first report. */
  predictedHead = null;
  get headReport() {
    const printer = this.$store.state.printer.printer;
    const printing = ["printing", "paused"].includes(printer.print_stats?.state);
    const live = printer.motion_report?.live_position;
    const commanded = printer.toolhead?.position;
    return {
      live: Array.isArray(live) ? live : null,
      velocity: typeof printer.motion_report?.live_velocity === "number" ? printer.motion_report.live_velocity : null,
      commanded: Array.isArray(commanded) && !printing ? commanded : null
    };
  }
  created() {
    engines.set(this, { predictor: new PositionPredictor(), loop: new PredictionLoop((now) => this.drawHead(now)) });
    this.onHeadReport();
  }
  beforeDestroy() {
    engines.get(this)?.loop.stop();
    engines.delete(this);
  }
  onHeadReport() {
    const engine = engines.get(this);
    const r = this.headReport;
    const position = r.live ?? r.commanded ?? this.$store.state.printer.printer.toolhead?.position;
    if (!position || !engine) return;
    const now = performance.now();
    engine.predictor.report({ position, velocity: r.live ? r.velocity : 0, target: r.live ? r.commanded : null, at: now });
    this.drawHead(now);
    engine.loop.wake();
  }
  /** One frame. True while there is more to draw. */
  drawHead(now) {
    const predictor = engines.get(this)?.predictor;
    if (!predictor) return false;
    const p = predictor.at(now);
    if (p) {
      const shown = this.predictedHead;
      if (!shown || p.some((v, i) => Math.abs(v - shown[i]) >= 0.01)) this.predictedHead = p;
    }
    return !predictor.settled(now);
  }
};
__decorateClass([
  Watch("headReport")
], PredictedHeadMixin.prototype, "onHeadReport", 1);
PredictedHeadMixin = __decorateClass([
  Component
], PredictedHeadMixin);
export {
  PredictedHeadMixin as default
};

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbInByZWRpY3RlZC1oZWFkLnRzIl0sInNvdXJjZXNDb250ZW50IjpbImltcG9ydCB7IENvbXBvbmVudCwgVnVlLCBXYXRjaCB9IGZyb20gJ3Z1ZS1wcm9wZXJ0eS1kZWNvcmF0b3InXG5pbXBvcnQgeyBQb3NpdGlvblByZWRpY3RvciwgUHJlZGljdGlvbkxvb3AsIHR5cGUgVmVjMyB9IGZyb20gJ0Avc2VydmljZXMvY29udHJvbC9wb3NpdGlvbi1wcmVkaWN0J1xuXG4vKipcbiAqIGBwcmVkaWN0ZWRIZWFkYDogdGhlIHRvb2xoZWFkIHBvc2l0aW9uIHRvIGRyYXcsIHNtb290aGVkIGFuZCBwcmVkaWN0ZWRcbiAqIGJldHdlZW4gc3RhdHVzIHVwZGF0ZXMgKHNlcnZpY2VzL2NvbnRyb2wvcG9zaXRpb24tcHJlZGljdCkuIEl0IGNoYW5nZXNcbiAqIG9uY2UgYSBmcmFtZSB3aGlsZSB0aGUgaGVhZCBtb3ZlcyBhbmQgdGhlIHBhZ2UgaXMgdmlzaWJsZSwgYW5kIG5vdCBhdCBhbGxcbiAqIG90aGVyd2lzZS4gTWl4IGl0IGludG8gdGhlIHNtYWxsZXN0IGNvbXBvbmVudCB0aGF0IGRyYXdzIHRoZSBoZWFkLCBzbyBhXG4gKiBmcmFtZSByZS1yZW5kZXJzIG9ubHkgdGhhdC5cbiAqXG4gKiBGZWQgZnJvbSBtb3Rpb25fcmVwb3J0IChsaXZlX3Bvc2l0aW9uLCBsaXZlX3ZlbG9jaXR5KSB0b3dhcmQgdGhlIGNvbW1hbmRlZFxuICogdG9vbGhlYWQucG9zaXRpb24gKG1pZC1wcmludCwgYWxvbmcgdGhlIHdheSBpdCBsYXN0IHdlbnQpOyBvbiBhIHByaW50ZXJcbiAqIHdpdGhvdXQgbW90aW9uX3JlcG9ydCwgdGhlIHRvb2xoZWFkIHBvc2l0aW9uIGFzIGl0IGlzLlxuICovXG4vKiogRWFjaCBjb21wb25lbnQncyBwcmVkaWN0b3IgYW5kIGZyYW1lIGxvb3AsIGtlcHQgb2ZmIHRoZSBjb21wb25lbnQgc28gVnVlIGRvZXNuJ3QgbWFrZSB0aGVtIHJlYWN0aXZlLiAqL1xuY29uc3QgZW5naW5lcyA9IG5ldyBXZWFrTWFwPFZ1ZSwgeyBwcmVkaWN0b3I6IFBvc2l0aW9uUHJlZGljdG9yLCBsb29wOiBQcmVkaWN0aW9uTG9vcCB9PigpXG5cbkBDb21wb25lbnRcbmV4cG9ydCBkZWZhdWx0IGNsYXNzIFByZWRpY3RlZEhlYWRNaXhpbiBleHRlbmRzIFZ1ZSB7XG4gIC8qKiBYLCBZLCBaIHRvIGRyYXcsIG9yIG51bGwgYmVmb3JlIHRoZSBmaXJzdCByZXBvcnQuICovXG4gIHByZWRpY3RlZEhlYWQ6IFZlYzMgfCBudWxsID0gbnVsbFxuXG4gIGdldCBoZWFkUmVwb3J0ICgpOiB7IGxpdmU6IG51bWJlcltdIHwgbnVsbCwgdmVsb2NpdHk6IG51bWJlciB8IG51bGwsIGNvbW1hbmRlZDogbnVtYmVyW10gfCBudWxsIH0ge1xuICAgIGNvbnN0IHByaW50ZXIgPSB0aGlzLiRzdG9yZS5zdGF0ZS5wcmludGVyLnByaW50ZXJcbiAgICAvLyBNaWQtcHJpbnQgdGhlIGNvbW1hbmRlZCBlbmQgaXMgdGhlIGZhciBlbmQgb2YgdGhlIGxvb2stYWhlYWQgcXVldWUsIG5vdFxuICAgIC8vIHdoZXJlIHRoZSBoZWFkIGlzIGhlYWRpbmcgbm93OiBjYXJyeSBvbiBhbG9uZyB0aGUgbGFzdCBkaXJlY3Rpb24gaW5zdGVhZC5cbiAgICBjb25zdCBwcmludGluZyA9IFsncHJpbnRpbmcnLCAncGF1c2VkJ10uaW5jbHVkZXMocHJpbnRlci5wcmludF9zdGF0cz8uc3RhdGUpXG4gICAgY29uc3QgbGl2ZSA9IHByaW50ZXIubW90aW9uX3JlcG9ydD8ubGl2ZV9wb3NpdGlvbiBhcyBudW1iZXJbXSB8IHVuZGVmaW5lZFxuICAgIGNvbnN0IGNvbW1hbmRlZCA9IHByaW50ZXIudG9vbGhlYWQ/LnBvc2l0aW9uIGFzIG51bWJlcltdIHwgdW5kZWZpbmVkXG4gICAgcmV0dXJuIHtcbiAgICAgIGxpdmU6IEFycmF5LmlzQXJyYXkobGl2ZSkgPyBsaXZlIDogbnVsbCxcbiAgICAgIHZlbG9jaXR5OiB0eXBlb2YgcHJpbnRlci5tb3Rpb25fcmVwb3J0Py5saXZlX3ZlbG9jaXR5ID09PSAnbnVtYmVyJyA/IHByaW50ZXIubW90aW9uX3JlcG9ydC5saXZlX3ZlbG9jaXR5IDogbnVsbCxcbiAgICAgIGNvbW1hbmRlZDogQXJyYXkuaXNBcnJheShjb21tYW5kZWQpICYmICFwcmludGluZyA/IGNvbW1hbmRlZCA6IG51bGxcbiAgICB9XG4gIH1cblxuICBjcmVhdGVkICgpIHtcbiAgICBlbmdpbmVzLnNldCh0aGlzLCB7IHByZWRpY3RvcjogbmV3IFBvc2l0aW9uUHJlZGljdG9yKCksIGxvb3A6IG5ldyBQcmVkaWN0aW9uTG9vcChub3cgPT4gdGhpcy5kcmF3SGVhZChub3cpKSB9KVxuICAgIHRoaXMub25IZWFkUmVwb3J0KClcbiAgfVxuXG4gIGJlZm9yZURlc3Ryb3kgKCkge1xuICAgIGVuZ2luZXMuZ2V0KHRoaXMpPy5sb29wLnN0b3AoKVxuICAgIGVuZ2luZXMuZGVsZXRlKHRoaXMpXG4gIH1cblxuICBAV2F0Y2goJ2hlYWRSZXBvcnQnKVxuICBvbkhlYWRSZXBvcnQgKCkge1xuICAgIGNvbnN0IGVuZ2luZSA9IGVuZ2luZXMuZ2V0KHRoaXMpXG4gICAgY29uc3QgciA9IHRoaXMuaGVhZFJlcG9ydFxuICAgIGNvbnN0IHBvc2l0aW9uID0gci5saXZlID8/IHIuY29tbWFuZGVkID8/ICh0aGlzLiRzdG9yZS5zdGF0ZS5wcmludGVyLnByaW50ZXIudG9vbGhlYWQ/LnBvc2l0aW9uIGFzIG51bWJlcltdIHwgdW5kZWZpbmVkKVxuICAgIGlmICghcG9zaXRpb24gfHwgIWVuZ2luZSkgcmV0dXJuXG4gICAgY29uc3Qgbm93ID0gcGVyZm9ybWFuY2Uubm93KClcbiAgICBlbmdpbmUucHJlZGljdG9yLnJlcG9ydCh7IHBvc2l0aW9uLCB2ZWxvY2l0eTogci5saXZlID8gci52ZWxvY2l0eSA6IDAsIHRhcmdldDogci5saXZlID8gci5jb21tYW5kZWQgOiBudWxsLCBhdDogbm93IH0pXG4gICAgdGhpcy5kcmF3SGVhZChub3cpXG4gICAgZW5naW5lLmxvb3Aud2FrZSgpXG4gIH1cblxuICAvKiogT25lIGZyYW1lLiBUcnVlIHdoaWxlIHRoZXJlIGlzIG1vcmUgdG8gZHJhdy4gKi9cbiAgZHJhd0hlYWQgKG5vdzogbnVtYmVyKTogYm9vbGVhbiB7XG4gICAgY29uc3QgcHJlZGljdG9yID0gZW5naW5lcy5nZXQodGhpcyk/LnByZWRpY3RvclxuICAgIGlmICghcHJlZGljdG9yKSByZXR1cm4gZmFsc2VcbiAgICBjb25zdCBwID0gcHJlZGljdG9yLmF0KG5vdylcbiAgICBpZiAocCkge1xuICAgICAgY29uc3Qgc2hvd24gPSB0aGlzLnByZWRpY3RlZEhlYWRcbiAgICAgIGlmICghc2hvd24gfHwgcC5zb21lKCh2LCBpKSA9PiBNYXRoLmFicyh2IC0gc2hvd25baV0pID49IDAuMDEpKSB0aGlzLnByZWRpY3RlZEhlYWQgPSBwXG4gICAgfVxuICAgIHJldHVybiAhcHJlZGljdG9yLnNldHRsZWQobm93KVxuICB9XG59XG4iXSwibWFwcGluZ3MiOiI7Ozs7Ozs7Ozs7QUFBQSxTQUFTLFdBQVcsS0FBSyxhQUFhO0FBQ3RDLFNBQVMsbUJBQW1CLHNCQUFpQztBQWM3RCxNQUFNLFVBQVUsb0JBQUksUUFBcUU7QUFHekYsSUFBcUIscUJBQXJCLGNBQWdELElBQUk7QUFBQTtBQUFBLEVBRWxELGdCQUE2QjtBQUFBLEVBRTdCLElBQUksYUFBOEY7QUFDaEcsVUFBTSxVQUFVLEtBQUssT0FBTyxNQUFNLFFBQVE7QUFHMUMsVUFBTSxXQUFXLENBQUMsWUFBWSxRQUFRLEVBQUUsU0FBUyxRQUFRLGFBQWEsS0FBSztBQUMzRSxVQUFNLE9BQU8sUUFBUSxlQUFlO0FBQ3BDLFVBQU0sWUFBWSxRQUFRLFVBQVU7QUFDcEMsV0FBTztBQUFBLE1BQ0wsTUFBTSxNQUFNLFFBQVEsSUFBSSxJQUFJLE9BQU87QUFBQSxNQUNuQyxVQUFVLE9BQU8sUUFBUSxlQUFlLGtCQUFrQixXQUFXLFFBQVEsY0FBYyxnQkFBZ0I7QUFBQSxNQUMzRyxXQUFXLE1BQU0sUUFBUSxTQUFTLEtBQUssQ0FBQyxXQUFXLFlBQVk7QUFBQSxJQUNqRTtBQUFBLEVBQ0Y7QUFBQSxFQUVBLFVBQVc7QUFDVCxZQUFRLElBQUksTUFBTSxFQUFFLFdBQVcsSUFBSSxrQkFBa0IsR0FBRyxNQUFNLElBQUksZUFBZSxTQUFPLEtBQUssU0FBUyxHQUFHLENBQUMsRUFBRSxDQUFDO0FBQzdHLFNBQUssYUFBYTtBQUFBLEVBQ3BCO0FBQUEsRUFFQSxnQkFBaUI7QUFDZixZQUFRLElBQUksSUFBSSxHQUFHLEtBQUssS0FBSztBQUM3QixZQUFRLE9BQU8sSUFBSTtBQUFBLEVBQ3JCO0FBQUEsRUFHQSxlQUFnQjtBQUNkLFVBQU0sU0FBUyxRQUFRLElBQUksSUFBSTtBQUMvQixVQUFNLElBQUksS0FBSztBQUNmLFVBQU0sV0FBVyxFQUFFLFFBQVEsRUFBRSxhQUFjLEtBQUssT0FBTyxNQUFNLFFBQVEsUUFBUSxVQUFVO0FBQ3ZGLFFBQUksQ0FBQyxZQUFZLENBQUMsT0FBUTtBQUMxQixVQUFNLE1BQU0sWUFBWSxJQUFJO0FBQzVCLFdBQU8sVUFBVSxPQUFPLEVBQUUsVUFBVSxVQUFVLEVBQUUsT0FBTyxFQUFFLFdBQVcsR0FBRyxRQUFRLEVBQUUsT0FBTyxFQUFFLFlBQVksTUFBTSxJQUFJLElBQUksQ0FBQztBQUNySCxTQUFLLFNBQVMsR0FBRztBQUNqQixXQUFPLEtBQUssS0FBSztBQUFBLEVBQ25CO0FBQUE7QUFBQSxFQUdBLFNBQVUsS0FBc0I7QUFDOUIsVUFBTSxZQUFZLFFBQVEsSUFBSSxJQUFJLEdBQUc7QUFDckMsUUFBSSxDQUFDLFVBQVcsUUFBTztBQUN2QixVQUFNLElBQUksVUFBVSxHQUFHLEdBQUc7QUFDMUIsUUFBSSxHQUFHO0FBQ0wsWUFBTSxRQUFRLEtBQUs7QUFDbkIsVUFBSSxDQUFDLFNBQVMsRUFBRSxLQUFLLENBQUMsR0FBRyxNQUFNLEtBQUssSUFBSSxJQUFJLE1BQU0sQ0FBQyxDQUFDLEtBQUssSUFBSSxFQUFHLE1BQUssZ0JBQWdCO0FBQUEsSUFDdkY7QUFDQSxXQUFPLENBQUMsVUFBVSxRQUFRLEdBQUc7QUFBQSxFQUMvQjtBQUNGO0FBdEJFO0FBQUEsRUFEQyxNQUFNLFlBQVk7QUFBQSxHQTVCQSxtQkE2Qm5CO0FBN0JtQixxQkFBckI7QUFBQSxFQURDO0FBQUEsR0FDb0I7QUFBckI7QUFBQSxFQUFPLHNCQWxCUDtBQUFBOyIsIm5hbWVzIjpbXX0=