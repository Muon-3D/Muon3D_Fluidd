import {
  require_main
} from "./chunk-RHXUIXCP.js";
import "./chunk-6T3EP5BU.js";
import {
  __commonJS,
  __publicField
} from "./chunk-LK32TJAX.js";

// ../fluidd-account/node_modules/monaco-editor-textmate/dist/tm-to-monaco-token.js
var require_tm_to_monaco_token = __commonJS({
  "../fluidd-account/node_modules/monaco-editor-textmate/dist/tm-to-monaco-token.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.TMToMonacoToken = void 0;
    var TMToMonacoToken = (editor, scopes) => {
      let scopeName = "";
      for (let i = scopes[0].length - 1; i >= 0; i -= 1) {
        const char = scopes[0][i];
        if (char === ".") {
          break;
        }
        scopeName = char + scopeName;
      }
      for (let i = scopes.length - 1; i >= 0; i -= 1) {
        const scope = scopes[i];
        for (let i2 = scope.length - 1; i2 >= 0; i2 -= 1) {
          const char = scope[i2];
          if (char === ".") {
            const token = scope.slice(0, i2);
            if (editor["_themeService"]._theme._tokenTheme._match(token + "." + scopeName)._foreground > 1) {
              return token + "." + scopeName;
            }
            if (editor["_themeService"]._theme._tokenTheme._match(token)._foreground > 1) {
              return token;
            }
          }
        }
      }
      return "";
    };
    exports.TMToMonacoToken = TMToMonacoToken;
  }
});

// ../fluidd-account/node_modules/monaco-editor-textmate/dist/index.js
var require_dist = __commonJS({
  "../fluidd-account/node_modules/monaco-editor-textmate/dist/index.js"(exports) {
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.wireTmGrammars = void 0;
    var monaco_textmate_1 = require_main();
    var tm_to_monaco_token_1 = require_tm_to_monaco_token();
    var TokenizerState = class _TokenizerState {
      constructor(_ruleStack) {
        __publicField(this, "_ruleStack");
        this._ruleStack = _ruleStack;
      }
      get ruleStack() {
        return this._ruleStack;
      }
      clone() {
        return new _TokenizerState(this._ruleStack);
      }
      equals(other) {
        if (!other || !(other instanceof _TokenizerState) || other !== this || other._ruleStack !== this._ruleStack) {
          return false;
        }
        return true;
      }
    };
    function wireTmGrammars(monaco, registry, languages, editor) {
      return Promise.all(Array.from(languages.keys()).map(async (languageId) => {
        const grammar = await registry.loadGrammar(languages.get(languageId));
        monaco.languages.setTokensProvider(languageId, {
          getInitialState: () => new TokenizerState(monaco_textmate_1.INITIAL),
          tokenize: (line, state) => {
            const res = grammar.tokenizeLine(line, state.ruleStack);
            return {
              endState: new TokenizerState(res.ruleStack),
              tokens: res.tokens.map((token) => ({
                ...token,
                // TODO: At the moment, monaco-editor doesn't seem to accept array of scopes
                scopes: editor ? (0, tm_to_monaco_token_1.TMToMonacoToken)(editor, token.scopes) : token.scopes[token.scopes.length - 1]
              }))
            };
          }
        });
      }));
    }
    exports.wireTmGrammars = wireTmGrammars;
  }
});
export default require_dist();
//# sourceMappingURL=monaco-editor-textmate.js.map
