import {
  registerLanguage
} from "./chunk-X5ISYLKE.js";
import "./chunk-GGKUNZSY.js";
import "./chunk-FPR6MCD3.js";
import "./chunk-SYM4ZJ2H.js";
import "./chunk-FL4NINLO.js";
import "./chunk-M7W5L4C5.js";
import "./chunk-2FIVRBLA.js";
import "./chunk-7N2KPHF7.js";
import "./chunk-LK32TJAX.js";

// ../fluidd-account/node_modules/monaco-editor/esm/vs/basic-languages/markdown/markdown.contribution.js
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
      return import("./markdown-XH46VHIP.js");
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
