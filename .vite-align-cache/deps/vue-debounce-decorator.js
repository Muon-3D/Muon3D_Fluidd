import {
  init_vue_runtime_esm,
  vue_runtime_esm_exports
} from "./chunk-FQCQT4U5.js";
import {
  __commonJS,
  __toCommonJS,
  __toESM
} from "./chunk-LK32TJAX.js";

// ../fluidd-e2e/node_modules/vue-debounce-decorator/node_modules/vue-class-component/dist/vue-class-component.common.js
var require_vue_class_component_common = __commonJS({
  "../fluidd-e2e/node_modules/vue-debounce-decorator/node_modules/vue-class-component/dist/vue-class-component.common.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    function _interopDefault(ex) {
      return ex && typeof ex === "object" && "default" in ex ? ex["default"] : ex;
    }
    var Vue = _interopDefault((init_vue_runtime_esm(), __toCommonJS(vue_runtime_esm_exports)));
    var reflectionIsSupported = typeof Reflect !== "undefined" && Reflect.defineMetadata;
    function copyReflectionMetadata(to, from) {
      forwardMetadata(to, from);
      Object.getOwnPropertyNames(from.prototype).forEach(function(key) {
        forwardMetadata(to.prototype, from.prototype, key);
      });
      Object.getOwnPropertyNames(from).forEach(function(key) {
        forwardMetadata(to, from, key);
      });
    }
    function forwardMetadata(to, from, propertyKey) {
      var metaKeys = propertyKey ? Reflect.getOwnMetadataKeys(from, propertyKey) : Reflect.getOwnMetadataKeys(from);
      metaKeys.forEach(function(metaKey) {
        var metadata = propertyKey ? Reflect.getOwnMetadata(metaKey, from, propertyKey) : Reflect.getOwnMetadata(metaKey, from);
        if (propertyKey) {
          Reflect.defineMetadata(metaKey, metadata, to, propertyKey);
        } else {
          Reflect.defineMetadata(metaKey, metadata, to);
        }
      });
    }
    var fakeArray = { __proto__: [] };
    var hasProto = fakeArray instanceof Array;
    function createDecorator2(factory) {
      return function(target, key, index) {
        var Ctor = typeof target === "function" ? target : target.constructor;
        if (!Ctor.__decorators__) {
          Ctor.__decorators__ = [];
        }
        if (typeof index !== "number") {
          index = void 0;
        }
        Ctor.__decorators__.push(function(options) {
          return factory(options, key, index);
        });
      };
    }
    function mixins() {
      var Ctors = [];
      for (var _i = 0; _i < arguments.length; _i++) {
        Ctors[_i] = arguments[_i];
      }
      return Vue.extend({ mixins: Ctors });
    }
    function isPrimitive(value) {
      var type = typeof value;
      return value == null || type !== "object" && type !== "function";
    }
    function warn(message) {
      if (typeof console !== "undefined") {
        console.warn("[vue-class-component] " + message);
      }
    }
    function collectDataFromConstructor(vm, Component2) {
      var originalInit = Component2.prototype._init;
      Component2.prototype._init = function() {
        var _this = this;
        var keys = Object.getOwnPropertyNames(vm);
        if (vm.$options.props) {
          for (var key in vm.$options.props) {
            if (!vm.hasOwnProperty(key)) {
              keys.push(key);
            }
          }
        }
        keys.forEach(function(key2) {
          if (key2.charAt(0) !== "_") {
            Object.defineProperty(_this, key2, {
              get: function() {
                return vm[key2];
              },
              set: function(value) {
                vm[key2] = value;
              },
              configurable: true
            });
          }
        });
      };
      var data = new Component2();
      Component2.prototype._init = originalInit;
      var plainData = {};
      Object.keys(data).forEach(function(key) {
        if (data[key] !== void 0) {
          plainData[key] = data[key];
        }
      });
      if (true) {
        if (!(Component2.prototype instanceof Vue) && Object.keys(plainData).length > 0) {
          warn("Component class must inherit Vue or its descendant class when class property is used.");
        }
      }
      return plainData;
    }
    var $internalHooks = [
      "data",
      "beforeCreate",
      "created",
      "beforeMount",
      "mounted",
      "beforeDestroy",
      "destroyed",
      "beforeUpdate",
      "updated",
      "activated",
      "deactivated",
      "render",
      "errorCaptured"
      // 2.5
    ];
    function componentFactory(Component2, options) {
      if (options === void 0) {
        options = {};
      }
      options.name = options.name || Component2._componentTag || Component2.name;
      var proto = Component2.prototype;
      Object.getOwnPropertyNames(proto).forEach(function(key) {
        if (key === "constructor") {
          return;
        }
        if ($internalHooks.indexOf(key) > -1) {
          options[key] = proto[key];
          return;
        }
        var descriptor = Object.getOwnPropertyDescriptor(proto, key);
        if (descriptor.value !== void 0) {
          if (typeof descriptor.value === "function") {
            (options.methods || (options.methods = {}))[key] = descriptor.value;
          } else {
            (options.mixins || (options.mixins = [])).push({
              data: function() {
                var _a;
                return _a = {}, _a[key] = descriptor.value, _a;
              }
            });
          }
        } else if (descriptor.get || descriptor.set) {
          (options.computed || (options.computed = {}))[key] = {
            get: descriptor.get,
            set: descriptor.set
          };
        }
      });
      (options.mixins || (options.mixins = [])).push({
        data: function() {
          return collectDataFromConstructor(this, Component2);
        }
      });
      var decorators = Component2.__decorators__;
      if (decorators) {
        decorators.forEach(function(fn) {
          return fn(options);
        });
        delete Component2.__decorators__;
      }
      var superProto = Object.getPrototypeOf(Component2.prototype);
      var Super = superProto instanceof Vue ? superProto.constructor : Vue;
      var Extended = Super.extend(options);
      forwardStaticMembers(Extended, Component2, Super);
      if (reflectionIsSupported) {
        copyReflectionMetadata(Extended, Component2);
      }
      return Extended;
    }
    var reservedPropertyNames = [
      // Unique id
      "cid",
      // Super Vue constructor
      "super",
      // Component options that will be used by the component
      "options",
      "superOptions",
      "extendOptions",
      "sealedOptions",
      // Private assets
      "component",
      "directive",
      "filter"
    ];
    function forwardStaticMembers(Extended, Original, Super) {
      Object.getOwnPropertyNames(Original).forEach(function(key) {
        if (key === "prototype") {
          return;
        }
        var extendedDescriptor = Object.getOwnPropertyDescriptor(Extended, key);
        if (extendedDescriptor && !extendedDescriptor.configurable) {
          return;
        }
        var descriptor = Object.getOwnPropertyDescriptor(Original, key);
        if (!hasProto) {
          if (key === "cid") {
            return;
          }
          var superDescriptor = Object.getOwnPropertyDescriptor(Super, key);
          if (!isPrimitive(descriptor.value) && superDescriptor && superDescriptor.value === descriptor.value) {
            return;
          }
        }
        if (reservedPropertyNames.indexOf(key) >= 0) {
          warn("Static property name '" + key + "' declared on class '" + Original.name + "' conflicts with reserved property name of Vue internal. It may cause unexpected behavior of the component. Consider renaming the property.");
        }
        Object.defineProperty(Extended, key, descriptor);
      });
    }
    function Component(options) {
      if (typeof options === "function") {
        return componentFactory(options);
      }
      return function(Component2) {
        return componentFactory(Component2, options);
      };
    }
    Component.registerHooks = function registerHooks(keys) {
      $internalHooks.push.apply($internalHooks, keys);
    };
    exports.default = Component;
    exports.createDecorator = createDecorator2;
    exports.mixins = mixins;
  }
});

// ../fluidd-e2e/node_modules/vue-debounce-decorator/lib/vue-debounce-decorator.js
var import_vue_class_component = __toESM(require_vue_class_component_common());
function Debounce(options) {
  return (0, import_vue_class_component.createDecorator)(function(opts, handler) {
    if (!opts.methods)
      throw new Error("This decorator must be used on a vue component method.");
    var time = typeof options === "number" ? options : options.time;
    var originalFn = opts.methods[handler];
    var timeoutId = 0;
    var clear = function() {
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = 0;
      }
    };
    opts.methods[handler] = function() {
      var _this = this;
      var args = [];
      for (var _i = 0; _i < arguments.length; _i++) {
        args[_i] = arguments[_i];
      }
      clear();
      timeoutId = setTimeout(function() {
        timeoutId = 0;
        originalFn.apply(_this, args);
      }, time);
    };
  });
}
export {
  Debounce
};
/*! Bundled license information:

vue-class-component/dist/vue-class-component.common.js:
  (**
    * vue-class-component v6.3.2
    * (c) 2015-present Evan You
    * @license MIT
    *)
*/
//# sourceMappingURL=vue-debounce-decorator.js.map
