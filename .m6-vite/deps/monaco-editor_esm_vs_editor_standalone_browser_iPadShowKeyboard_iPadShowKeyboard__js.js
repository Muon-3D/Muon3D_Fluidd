import {
  Disposable,
  addDisposableListener,
  init_dom,
  init_editorExtensions,
  init_lifecycle,
  init_platform,
  isIOS,
  registerEditorContribution
} from "./chunk-7N2KPHF7.js";
import "./chunk-LK32TJAX.js";

// ../fluidd-account/node_modules/monaco-editor/esm/vs/editor/standalone/browser/iPadShowKeyboard/iPadShowKeyboard.js
init_dom();
init_lifecycle();
init_editorExtensions();
init_platform();
import "C:/Users/jack/fluidd-account/node_modules/monaco-editor/esm/vs/editor/standalone/browser/iPadShowKeyboard/iPadShowKeyboard.css";
var _IPadShowKeyboard = class _IPadShowKeyboard extends Disposable {
  constructor(editor) {
    super();
    this.editor = editor;
    this.widget = null;
    if (isIOS) {
      this._register(editor.onDidChangeConfiguration(() => this.update()));
      this.update();
    }
  }
  update() {
    const shouldHaveWidget = !this.editor.getOption(
      92
      /* EditorOption.readOnly */
    );
    if (!this.widget && shouldHaveWidget) {
      this.widget = new ShowKeyboardWidget(this.editor);
    } else if (this.widget && !shouldHaveWidget) {
      this.widget.dispose();
      this.widget = null;
    }
  }
  dispose() {
    super.dispose();
    if (this.widget) {
      this.widget.dispose();
      this.widget = null;
    }
  }
};
_IPadShowKeyboard.ID = "editor.contrib.iPadShowKeyboard";
var IPadShowKeyboard = _IPadShowKeyboard;
var _ShowKeyboardWidget = class _ShowKeyboardWidget extends Disposable {
  constructor(editor) {
    super();
    this.editor = editor;
    this._domNode = document.createElement("textarea");
    this._domNode.className = "iPadShowKeyboard";
    this._register(addDisposableListener(this._domNode, "touchstart", (e) => {
      this.editor.focus();
    }));
    this._register(addDisposableListener(this._domNode, "focus", (e) => {
      this.editor.focus();
    }));
    this.editor.addOverlayWidget(this);
  }
  dispose() {
    this.editor.removeOverlayWidget(this);
    super.dispose();
  }
  // ----- IOverlayWidget API
  getId() {
    return _ShowKeyboardWidget.ID;
  }
  getDomNode() {
    return this._domNode;
  }
  getPosition() {
    return {
      preference: 1
      /* OverlayWidgetPositionPreference.BOTTOM_RIGHT_CORNER */
    };
  }
};
_ShowKeyboardWidget.ID = "editor.contrib.ShowKeyboardWidget";
var ShowKeyboardWidget = _ShowKeyboardWidget;
registerEditorContribution(
  IPadShowKeyboard.ID,
  IPadShowKeyboard,
  3
  /* EditorContributionInstantiation.Eventually */
);
export {
  IPadShowKeyboard
};
//# sourceMappingURL=monaco-editor_esm_vs_editor_standalone_browser_iPadShowKeyboard_iPadShowKeyboard__js.js.map
