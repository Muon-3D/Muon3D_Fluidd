import {
  registerLanguage
} from "./chunk-JDFTFEIO.js";
import "./chunk-SQPPGFLV.js";
import "./chunk-XYIXQIB3.js";
import "./chunk-COBASYKE.js";
import "./chunk-6XJXHYLN.js";
import "./chunk-X6VGALYT.js";
import "./chunk-HIVZNEBF.js";
import "./chunk-KQBN6Y6J.js";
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
