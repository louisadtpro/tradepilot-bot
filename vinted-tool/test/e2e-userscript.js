/*
 * Test de la version iPad (userscript) : Chromium en émulation iPad tactile,
 * faux vinted.fr, script injecté comme le ferait l'app « Userscripts ».
 * Lancer : node tools/build-userscript.js && node test/e2e-userscript.js
 */
const { chromium, devices } = require("playwright");
const path = require("path");
const { api, calls, PNG, page404 } = require("./mock-vinted");

const SCRIPT = path.resolve(__dirname, "../dist/vintpilot.user.js");
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices["iPad Pro 11"], deviceScaleFactor: 2 });
  await ctx.route("https://images.example/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await ctx.route("https://www.vinted.fr/**", (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith("/api/")) return api(route);
    return route.fulfill({ status: 200, contentType: "text/html", body: page404 });
  });
  // délais courts pour le test
  await ctx.addInitScript(() => {
    if (!localStorage.getItem("vintpilot:settings")) {
      localStorage.setItem("vintpilot:settings", JSON.stringify({ minDelaySec: 1, maxDelaySec: 1, republish: { priceChangePct: -5 } }));
    }
  });

  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto("https://www.vinted.fr/");
  await page.addScriptTag({ path: SCRIPT });
  const sh = (sel, opts) => page.locator("#vintpilot-host").locator(sel, opts);

  await sh(".fab").tap();
  await sh(".item").first().waitFor();
  if (process.env.SHOT1) await page.screenshot({ path: process.env.SHOT1 });

  // Republication
  await sh("button", { hasText: "+ de 7 j" }).tap();
  await sh("button", { hasText: "Lancer la republication" }).tap();
  await sh(".log.ok", { hasText: "Republié" }).waitFor({ timeout: 15000 });

  // Tableau de bord plein écran
  await sh('button[title="Tableau de bord"]').tap();
  const pg = (sel, opts) => page.locator("#vintpilot-page").locator(sel, opts);
  await pg("#syncBtn").tap();
  await pg(".banner.ok").waitFor({ timeout: 15000 });
  assert(/120 ventes/.test(await pg("#banner").textContent()), "synchro des ventes");
  await pg("#period").selectOption("all");
  assert(/Ventes112/.test((await pg("#kpis").textContent()).replace(/\s/g, "")), "KPIs");
  await page.waitForTimeout(300);
  if (process.env.SHOT2) await page.screenshot({ path: process.env.SHOT2 });

  // Prix d'achat saisi → persisté dans localStorage
  await pg('nav button[data-view="sales"]').tap();
  const first = pg("#salesTable tr[data-id]").first();
  await first.locator('input[data-f="purchasePrice"]').fill("5");
  await first.locator('input[data-f="purchasePrice"]').press("Tab");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("vintpilot:sales"))[0].purchasePrice);
  assert(saved === 5, "prix d'achat enregistré : " + saved);

  // Fermeture puis options
  await pg(".vp-close").tap();
  assert((await page.locator("#vintpilot-page").count()) === 0, "page fermée");
  await sh('button[title="Options"]').tap();
  await pg("#templates .tpl").first().waitFor();
  if (process.env.SHOT3) await page.screenshot({ path: process.env.SHOT3 });
  await pg(".vp-close").tap();

  // Les données survivent à un rechargement
  await page.reload();
  await page.addScriptTag({ path: SCRIPT });
  await sh(".fab").tap();
  await sh(".tab", { hasText: "Journal" }).tap();
  await sh(".log.ok", { hasText: "Republié" }).waitFor();

  assert(!errors.length, "erreurs JS : " + errors.join(" | "));
  assert(calls.some((c) => c.startsWith("POST /api/v2/item_upload/items csrf=tok123")), "republication envoyée");
  console.log("✅ userscript iPad OK —", calls.length, "appels API simulés");
  await browser.close();
})().catch((e) => { console.error("❌", e); process.exit(1); });
