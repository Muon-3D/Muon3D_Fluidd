/* unplugin-vue-components disabled */import __unplugin_components_1 from "/src/components/ui/FrameIcon.vue";
import __unplugin_components_0 from "/src/components/ui/FrameIcon.vue";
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
import { Component, Prop, Vue } from "/.vite-e2e/4291/deps/vue-property-decorator.js?v=9b9fafc7";
let PlateCheck = class extends Vue {
  value;
  disabled;
  onChange(event) {
    this.$emit("input", event.target.checked);
  }
};
__decorateClass([
  Prop({ type: Boolean })
], PlateCheck.prototype, "value", 2);
__decorateClass([
  Prop({ type: Boolean })
], PlateCheck.prototype, "disabled", 2);
PlateCheck = __decorateClass([
  Component({ inheritAttrs: false })
], PlateCheck);
const _sfc_main = PlateCheck;
var _sfc_render = function render() {
  var _vm = this, _c = _vm._self._c, _setup = _vm._self._setupProxy;
  return _c("div", { staticClass: "plate-check", class: { "plate-check--done": _vm.value } }, [_c("div", { staticClass: "plate-check__about" }, [_c("span", { staticClass: "plate-check__icon" }, [_c(__unplugin_components_0, { attrs: { "name": "plate" } })], 1), _c("div", { staticClass: "plate-check__text" }, [_c("b", [_vm._v(_vm._s(_vm.$t("app.plate_check.title")))]), _c("span", [_vm._v(_vm._s(_vm.$t("app.plate_check.why")))])])]), _c("label", _vm._b({ staticClass: "plate-check__tick" }, "label", _vm.$attrs, false), [_c("input", { attrs: { "type": "checkbox", "disabled": _vm.disabled }, domProps: { "checked": _vm.value }, on: { "change": _vm.onChange } }), _c("span", { staticClass: "plate-check__box", attrs: { "aria-hidden": "true" } }, [_c(__unplugin_components_1, { attrs: { "name": "check", "small": "" } })], 1), _vm._v(" " + _vm._s(_vm.$t("app.plate_check.clear")) + " ")])]);
};
var _sfc_staticRenderFns = [];
_sfc_render._withStripped = true;
import "/src/components/ui/PlateCheck.vue?vue&type=style&index=0&scoped=9a069515&lang.scss";
import __normalizer from "/@id/__x00__plugin-vue2:normalizer";
var __component__ = /* @__PURE__ */ __normalizer(
  _sfc_main,
  _sfc_render,
  _sfc_staticRenderFns,
  false,
  null,
  "9a069515",
  null,
  null
);
__component__.options.__file = "C:/Users/jack/wt-5929-g1/src/components/ui/PlateCheck.vue";
export default __component__.exports;

//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJtYXBwaW5ncyI6Ijs7Ozs7Ozs7Ozs7O0FBdUNBO0FBU0E7QUFBQSxFQUVBO0FBQUEsRUFHQTtBQUFBLEVBRUE7QUFDQTtBQUFBLEVBQ0E7QUFDQTtBQVJBO0FBQUEsRUFEQTtBQUFBLEdBREEsV0FFQTtBQUdBO0FBQUEsRUFEQTtBQUFBLEdBSkEsV0FLQTtBQUxBO0FBQUEsRUFEQTtBQUFBLEdBQ0EiLCJuYW1lcyI6W10sImlnbm9yZUxpc3QiOltdLCJzb3VyY2VzIjpbIlBsYXRlQ2hlY2sudnVlIl0sInNvdXJjZXNDb250ZW50IjpbIjx0ZW1wbGF0ZT5cbiAgPGRpdlxuICAgIGNsYXNzPVwicGxhdGUtY2hlY2tcIlxuICAgIDpjbGFzcz1cInsgJ3BsYXRlLWNoZWNrLS1kb25lJzogdmFsdWUgfVwiXG4gID5cbiAgICA8ZGl2IGNsYXNzPVwicGxhdGUtY2hlY2tfX2Fib3V0XCI+XG4gICAgICA8c3BhbiBjbGFzcz1cInBsYXRlLWNoZWNrX19pY29uXCI+XG4gICAgICAgIDxmcmFtZS1pY29uIG5hbWU9XCJwbGF0ZVwiIC8+XG4gICAgICA8L3NwYW4+XG4gICAgICA8ZGl2IGNsYXNzPVwicGxhdGUtY2hlY2tfX3RleHRcIj5cbiAgICAgICAgPGI+e3sgJHQoJ2FwcC5wbGF0ZV9jaGVjay50aXRsZScpIH19PC9iPlxuICAgICAgICA8c3Bhbj57eyAkdCgnYXBwLnBsYXRlX2NoZWNrLndoeScpIH19PC9zcGFuPlxuICAgICAgPC9kaXY+XG4gICAgPC9kaXY+XG4gICAgPGxhYmVsXG4gICAgICBjbGFzcz1cInBsYXRlLWNoZWNrX190aWNrXCJcbiAgICAgIHYtYmluZD1cIiRhdHRyc1wiXG4gICAgPlxuICAgICAgPGlucHV0XG4gICAgICAgIHR5cGU9XCJjaGVja2JveFwiXG4gICAgICAgIDpjaGVja2VkPVwidmFsdWVcIlxuICAgICAgICA6ZGlzYWJsZWQ9XCJkaXNhYmxlZFwiXG4gICAgICAgIEBjaGFuZ2U9XCJvbkNoYW5nZVwiXG4gICAgICA+XG4gICAgICA8c3BhblxuICAgICAgICBjbGFzcz1cInBsYXRlLWNoZWNrX19ib3hcIlxuICAgICAgICBhcmlhLWhpZGRlbj1cInRydWVcIlxuICAgICAgPlxuICAgICAgICA8ZnJhbWUtaWNvblxuICAgICAgICAgIG5hbWU9XCJjaGVja1wiXG4gICAgICAgICAgc21hbGxcbiAgICAgICAgLz5cbiAgICAgIDwvc3Bhbj5cbiAgICAgIHt7ICR0KCdhcHAucGxhdGVfY2hlY2suY2xlYXInKSB9fVxuICAgIDwvbGFiZWw+XG4gIDwvZGl2PlxuPC90ZW1wbGF0ZT5cblxuPHNjcmlwdCBsYW5nPVwidHNcIj5cbmltcG9ydCB7IENvbXBvbmVudCwgUHJvcCwgVnVlIH0gZnJvbSAndnVlLXByb3BlcnR5LWRlY29yYXRvcidcblxuLyoqXG4gKiBUaGUgcGxhdGUgY2hlY2ssIGJlZm9yZSBhIHByaW50IHN0YXJ0czogdGhlIE0xIHByaW50cyB1cHNpZGUgZG93biBvbnRvIGl0c1xuICogcGxhdGUsIHNvIGEgcGFydCBsZWZ0IHRoZXJlIGlzIGluIHRoZSBub3p6bGUncyB3YXkuIEEgdGljayB0aGUgcGVyc29uXG4gKiBnaXZlcywgbmV2ZXIgb25lIGdpdmVuIGZvciB0aGVtOyB3aG9ldmVyIHNob3dzIGl0IGtlZXBzIFByaW50IG9mZiB1bnRpbCBpdFxuICogaXMgdGlja2VkLlxuICovXG5AQ29tcG9uZW50KHsgaW5oZXJpdEF0dHJzOiBmYWxzZSB9KVxuZXhwb3J0IGRlZmF1bHQgY2xhc3MgUGxhdGVDaGVjayBleHRlbmRzIFZ1ZSB7XG4gIEBQcm9wKHsgdHlwZTogQm9vbGVhbiB9KVxuICByZWFkb25seSB2YWx1ZSE6IGJvb2xlYW5cblxuICBAUHJvcCh7IHR5cGU6IEJvb2xlYW4gfSlcbiAgcmVhZG9ubHkgZGlzYWJsZWQhOiBib29sZWFuXG5cbiAgb25DaGFuZ2UgKGV2ZW50OiBFdmVudCkge1xuICAgIHRoaXMuJGVtaXQoJ2lucHV0JywgKGV2ZW50LnRhcmdldCBhcyBIVE1MSW5wdXRFbGVtZW50KS5jaGVja2VkKVxuICB9XG59XG48L3NjcmlwdD5cblxuPHN0eWxlIGxhbmc9XCJzY3NzXCIgc2NvcGVkPlxuICAucGxhdGUtY2hlY2sge1xuICAgIGRpc3BsYXk6IGZsZXg7XG4gICAgZmxleC1kaXJlY3Rpb246IGNvbHVtbjtcbiAgICBnYXA6IDEycHg7XG4gICAgcGFkZGluZzogMTRweDtcbiAgICBib3JkZXItcmFkaXVzOiAxNnB4O1xuICAgIGJhY2tncm91bmQ6IGNvbG9yLW1peChpbiBzcmdiLCB2YXIoLS1tM2Qtd2FybmluZykgMTAlLCB2YXIoLS1tM2Qtc3VyZmFjZS0yKSk7XG4gICAgYm94LXNoYWRvdzogaW5zZXQgMCAwIDAgMXB4IGNvbG9yLW1peChpbiBzcmdiLCB2YXIoLS1tM2Qtd2FybmluZykgMzUlLCB0cmFuc3BhcmVudCk7XG4gICAgdHJhbnNpdGlvbjogYmFja2dyb3VuZCB2YXIoLS1tM2QtZHVyYXRpb24tYmFzZSkgdmFyKC0tbTNkLWVhc2UpLCBib3gtc2hhZG93IHZhcigtLW0zZC1kdXJhdGlvbi1iYXNlKSB2YXIoLS1tM2QtZWFzZSk7XG4gIH1cblxuICAucGxhdGUtY2hlY2stLWRvbmUge1xuICAgIGJhY2tncm91bmQ6IHZhcigtLW0zZC1zdXJmYWNlLTIpO1xuICAgIGJveC1zaGFkb3c6IGluc2V0IDAgMCAwIDFweCBjb2xvci1taXgoaW4gc3JnYiwgdmFyKC0tbTNkLXN1Y2Nlc3MpIDQwJSwgdHJhbnNwYXJlbnQpO1xuICB9XG5cbiAgLnBsYXRlLWNoZWNrX19hYm91dCB7XG4gICAgZGlzcGxheTogZmxleDtcbiAgICBhbGlnbi1pdGVtczogZmxleC1zdGFydDtcbiAgICBnYXA6IDEycHg7XG4gIH1cblxuICAucGxhdGUtY2hlY2tfX2ljb24ge1xuICAgIGRpc3BsYXk6IGlubGluZS1mbGV4O1xuICAgIGZsZXg6IG5vbmU7XG4gICAgYWxpZ24taXRlbXM6IGNlbnRlcjtcbiAgICBqdXN0aWZ5LWNvbnRlbnQ6IGNlbnRlcjtcbiAgICB3aWR0aDogNDBweDtcbiAgICBoZWlnaHQ6IDQwcHg7XG4gICAgYm9yZGVyLXJhZGl1czogMTJweDtcbiAgICBiYWNrZ3JvdW5kOiBjb2xvci1taXgoaW4gc3JnYiwgdmFyKC0tbTNkLXdhcm5pbmcpIDE4JSwgdHJhbnNwYXJlbnQpO1xuICAgIGNvbG9yOiB2YXIoLS1tM2Qtd2FybmluZyk7XG5cbiAgICAuZnJhbWUtaWNvbiB7XG4gICAgICB3aWR0aDogMjJweDtcbiAgICAgIGhlaWdodDogMjJweDtcbiAgICB9XG4gIH1cblxuICAucGxhdGUtY2hlY2stLWRvbmUgLnBsYXRlLWNoZWNrX19pY29uIHtcbiAgICBiYWNrZ3JvdW5kOiBjb2xvci1taXgoaW4gc3JnYiwgdmFyKC0tbTNkLXN1Y2Nlc3MpIDE2JSwgdHJhbnNwYXJlbnQpO1xuICAgIGNvbG9yOiB2YXIoLS1tM2Qtc3VjY2Vzcyk7XG4gIH1cblxuICAucGxhdGUtY2hlY2tfX3RleHQge1xuICAgIGRpc3BsYXk6IGZsZXg7XG4gICAgZmxleC1kaXJlY3Rpb246IGNvbHVtbjtcbiAgICBnYXA6IDJweDtcbiAgICBtaW4td2lkdGg6IDA7XG5cbiAgICBiIHtcbiAgICAgIGZvbnQtc2l6ZTogMTVweDtcbiAgICAgIGZvbnQtd2VpZ2h0OiA2MDA7XG4gICAgfVxuXG4gICAgc3BhbiB7XG4gICAgICBjb2xvcjogdmFyKC0tbTNkLXRleHQtbXV0ZWQpO1xuICAgICAgZm9udC1zaXplOiAxM3B4O1xuICAgICAgbGluZS1oZWlnaHQ6IDEuNDU7XG4gICAgfVxuICB9XG5cbiAgLnBsYXRlLWNoZWNrX190aWNrIHtcbiAgICBwb3NpdGlvbjogcmVsYXRpdmU7XG4gICAgZGlzcGxheTogZmxleDtcbiAgICBhbGlnbi1pdGVtczogY2VudGVyO1xuICAgIGdhcDogMTJweDtcbiAgICBtaW4taGVpZ2h0OiA0OHB4O1xuICAgIHBhZGRpbmc6IDAgMTRweDtcbiAgICBib3JkZXItcmFkaXVzOiAxMnB4O1xuICAgIGJhY2tncm91bmQ6IHZhcigtLW0zZC1zdXJmYWNlKTtcbiAgICBmb250LXNpemU6IDE1cHg7XG4gICAgZm9udC13ZWlnaHQ6IDYwMDtcbiAgICBjdXJzb3I6IHBvaW50ZXI7XG4gICAgdXNlci1zZWxlY3Q6IG5vbmU7XG5cbiAgICBpbnB1dCB7XG4gICAgICBwb3NpdGlvbjogYWJzb2x1dGU7XG4gICAgICBvcGFjaXR5OiAwO1xuICAgICAgd2lkdGg6IDFweDtcbiAgICAgIGhlaWdodDogMXB4O1xuICAgIH1cblxuICAgICY6aGFzKGlucHV0OmZvY3VzLXZpc2libGUpIHtcbiAgICAgIG91dGxpbmU6IDJweCBzb2xpZCB2YXIoLS1tM2QtYWNjZW50KTtcbiAgICAgIG91dGxpbmUtb2Zmc2V0OiAycHg7XG4gICAgfVxuXG4gICAgJjpoYXMoaW5wdXQ6ZGlzYWJsZWQpIHtcbiAgICAgIG9wYWNpdHk6IDAuNjtcbiAgICAgIGN1cnNvcjogZGVmYXVsdDtcbiAgICB9XG4gIH1cblxuICAucGxhdGUtY2hlY2tfX2JveCB7XG4gICAgZGlzcGxheTogaW5saW5lLWZsZXg7XG4gICAgZmxleDogbm9uZTtcbiAgICBhbGlnbi1pdGVtczogY2VudGVyO1xuICAgIGp1c3RpZnktY29udGVudDogY2VudGVyO1xuICAgIHdpZHRoOiAyNHB4O1xuICAgIGhlaWdodDogMjRweDtcbiAgICBib3JkZXItcmFkaXVzOiA3cHg7XG4gICAgYm94LXNoYWRvdzogaW5zZXQgMCAwIDAgMnB4IHZhcigtLW0zZC1ib3JkZXItc3Ryb25nKTtcbiAgICBjb2xvcjogdHJhbnNwYXJlbnQ7XG4gICAgdHJhbnNpdGlvbjogYmFja2dyb3VuZCB2YXIoLS1tM2QtZHVyYXRpb24tZmFzdCkgdmFyKC0tbTNkLWVhc2UpO1xuICB9XG5cbiAgLnBsYXRlLWNoZWNrLS1kb25lIC5wbGF0ZS1jaGVja19fYm94IHtcbiAgICBiYWNrZ3JvdW5kOiB2YXIoLS1tM2Qtc3VjY2Vzcyk7XG4gICAgYm94LXNoYWRvdzogbm9uZTtcbiAgICBjb2xvcjogdmFyKC0tbTNkLXN1cmZhY2UpO1xuICB9XG48L3N0eWxlPlxuIl0sImZpbGUiOiJDOi9Vc2Vycy9qYWNrL3d0LTU5MjktZzEvc3JjL2NvbXBvbmVudHMvdWkvUGxhdGVDaGVjay52dWUifQ==