import {
  registerLanguage
} from "./chunk-C7KYQZNP.js";
import "./chunk-VVGKOZOV.js";
import "./chunk-ZNQEVT5V.js";
import "./chunk-Q7GV3BWL.js";
import "./chunk-BT3EO7SS.js";
import "./chunk-WDHK6H37.js";
import "./chunk-JPW56PMC.js";
import "./chunk-6XLSBA4N.js";
import "./chunk-LK32TJAX.js";

// ../fluidd-e2e/node_modules/monaco-editor/esm/vs/basic-languages/markdown/markdown.contribution.js
registerLanguage({
  id: "markdown",
  extensions: [".md", ".markdown", ".mdown", ".mkdn", ".mkd", ".mdwn", ".mdtxt", ".mdtext"],
  aliases: ["Markdown", "markdown"],
  loader: () => {
    if (false) {
      return new Promise((resolve, reject) => {
        __require(["vs/basic-languages/markdown/markdown"], resolve, reject);
      });
    } else {
      return import("./markdown-KRPASIN7.js");
    }
  }
});
/*! Bundled license information:

monaco-editor/esm/vs/basic-languages/markdown/markdown.contribution.js:
  (*!-----------------------------------------------------------------------------
   * Copyright (c) Microsoft Corporation. All rights reserved.
   * Version: 0.52.0(f6dc0eb8fce67e57f6036f4769d92c1666cdf546)
   * Released under the MIT license
   * https://github.com/microsoft/monaco-editor/blob/main/LICENSE.txt
   *-----------------------------------------------------------------------------*)
*/
//# sourceMappingURL=monaco-editor_esm_vs_basic-languages_markdown_markdown__contribution.js.map
