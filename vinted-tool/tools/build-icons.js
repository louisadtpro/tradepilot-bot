/* Génère les icônes PNG (extension, userscript) à partir du logo vectoriel de src/lib/brand.js.
 * Usage : node tools/build-icons.js  (nécessite Playwright) */
const path = require("path");
const { chromium } = require("playwright");
require("../src/lib/brand.js");

const ROOT = path.join(__dirname, "..");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const size of [16, 32, 48, 64, 128]) {
    await page.setViewportSize({ width: size, height: size });
    // Aux petites tailles, coins moins arrondis pour garder du contraste
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${globalThis.VP.brand.logo(size)}`);
    await page.screenshot({ path: path.join(ROOT, `icons/icon${size}.png`), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    console.log(`icons/icon${size}.png`);
  }
  await browser.close();
})();
