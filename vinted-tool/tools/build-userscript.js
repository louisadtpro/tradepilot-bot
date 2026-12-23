#!/usr/bin/env node
/*
 * Génère dist/vintpilot.user.js : la version iPad (Safari + app « Userscripts »)
 * à partir des mêmes sources que l'extension Chrome.
 *   node tools/build-userscript.js
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const RAW_URL = "https://raw.githubusercontent.com/louisadtpro/tradepilot-bot/claude/loving-hopper-gsespc/vinted-tool/dist/vintpilot.user.js";

function bodyOf(html) {
  const m = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  return m[1].replace(/<script[\s\S]*?<\/script>/gi, "").trim();
}
function inlineStyles(html) {
  return [...html.matchAll(/<style>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
}
/** Adapte une feuille de style de page pour un shadow root */
function scopeCss(css) {
  return css.replace(/:root\b/g, ":host").replace(/(^|\n)(\s*)body\s*\{/g, "$1$2.page-root {");
}
function page(htmlFile, cssText, jsFile) {
  const html = read(htmlFile);
  return `{
    html: ${JSON.stringify(bodyOf(html))},
    css: ${JSON.stringify(scopeCss(cssText + "\n" + inlineStyles(html)))},
    init: function (document, window, chrome) {
${read(jsFile)}
    },
  }`;
}

const matches = manifest.content_scripts[0].matches;
const header = `// ==UserScript==
// @name         VintPilot — Automatisation Vinted
// @namespace    vintpilot
// @version      ${manifest.version}
// @description  ${manifest.description}
${matches.map((m) => `// @match        ${m}`).join("\n")}
// @run-at       document-idle
// @noframes
// @icon         data:image/png;base64,${fs.readFileSync(path.join(ROOT, "icons/icon64.png")).toString("base64")}
// @grant        GM.xmlHttpRequest
// @grant        GM.getValue
// @grant        GM.setValue
// @connect      api.anthropic.com
// @inject-into  content
// @updateURL    ${RAW_URL}
// @downloadURL  ${RAW_URL}
// ==/UserScript==
// Fichier généré par tools/build-userscript.js — ne pas modifier à la main.
`;

const out = `${header}
(function () {
"use strict";
if (window.top !== window || window.__vintpilotLoaded) return;
window.__vintpilotLoaded = true;

${read("src/userscript/runtime-pre.js")}

globalThis.VP.panelCss = ${JSON.stringify(read("src/content/panel.css"))};
globalThis.VP.studioCss = ${JSON.stringify(read("src/content/studio.css"))};

${read("src/lib/core.js")}
${read("src/lib/brand.js")}
${read("src/lib/store.js")}
${read("src/lib/vinted-api.js")}
${read("src/lib/photos.js")}
${read("src/lib/pdf-lib.bundle.js")}
${read("src/lib/labels.js")}
${read("src/lib/anthropic.bundle.js")}
${read("src/lib/ai-core.js")}
${read("src/lib/ai.js")}
${read("src/lib/catalog.js")}
${read("src/content/jobs.js")}
${read("src/content/panel.js")}
${read("src/content/studio.js")}

const VP_PAGES = {
  dashboard: ${page("src/dashboard/dashboard.html", read("src/dashboard/dashboard.css"), "src/dashboard/dashboard.js")},
  options: ${page("src/options/options.html", "", "src/options/options.js")},
};

${read("src/userscript/runtime-post.js")}
})();
`;

fs.mkdirSync(path.join(ROOT, "dist"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "dist/vintpilot.user.js"), out);
console.log(`dist/vintpilot.user.js — ${(out.length / 1024).toFixed(1)} Ko`);
