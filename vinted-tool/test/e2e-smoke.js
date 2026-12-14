/*
 * Test de fumée : charge l'extension dans Chromium, simule vinted.fr et son API
 * (aucune requête réelle à Vinted), puis vérifie panneau, republication, favoris et offres.
 * Lancer : node test/e2e-smoke.js
 */
const { chromium } = require("playwright");
const path = require("path");
const os = require("os");
const fs = require("fs");

const EXT = path.resolve(__dirname, "..");
const { api, calls, PNG, page404 } = require("./mock-vinted");

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vp-"));
  const ctx = await chromium.launchPersistentContext(dir, {
    headless: true,
    channel: "chromium",
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  await ctx.route("https://images.example/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await ctx.route("https://www.vinted.fr/**", (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith("/api/")) return api(route);
    return route.fulfill({ status: 200, contentType: "text/html", body: page404 });
  });

  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker");
  // délais courts pour le test
  await sw.evaluate(() => chrome.storage.local.set({ settings: { minDelaySec: 1, maxDelaySec: 1, republish: { priceChangePct: -5 } } }));

  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error("pageerror", e));
  await page.goto("https://www.vinted.fr/");
  await page.waitForSelector("#vintpilot-host", { state: "attached" });
  const shadow = (sel, opts) => page.locator("#vintpilot-host").locator(sel, opts);

  await shadow(".fab").click();
  await shadow(".item").first().waitFor();
  const titles = await shadow(".it-title").allTextContents();
  assert(titles.join() === "Pull rayé,Jean slim", "dressing listé : " + titles);
  await page.screenshot({ path: process.env.SHOT || path.join(dir, "panel.png") });

  // Republication de l'article de plus de 7 jours
  await shadow("button", { hasText: "+ de 7 j" }).click();
  page.once("dialog", (d) => d.accept());
  await shadow("button", { hasText: "Lancer la republication" }).click();
  await shadow(".log.ok", { hasText: "Republié" }).waitFor({ timeout: 15000 });

  // Favoris (manuel) avec offre
  await sw.evaluate(() => chrome.storage.local.get("settings").then(({ settings }) =>
    chrome.storage.local.set({ settings: { ...settings, favorites: { sendOffer: true, offerDiscountPct: 10 } } })));
  await shadow(".tab", { hasText: "Favoris" }).click();
  await shadow("button", { hasText: "Traiter les favoris" }).click();
  await shadow(".log.ok", { hasText: "Message envoyé" }).waitFor({ timeout: 15000 });

  // Offres (manuel) : 15 € sur 20 € → contre-offre 17 €
  await shadow(".tab", { hasText: "Offres" }).click();
  await shadow("button", { hasText: "Traiter les offres" }).click();
  await shadow(".log.ok", { hasText: "Contre-offre 17" }).waitFor({ timeout: 15000 });

  // Réponse rapide insérée dans la zone de saisie
  await shadow(".tab", { hasText: "Réponses" }).click();
  await shadow(".tpl").first().click();
  assert((await page.inputValue('textarea[name="reply"]')).startsWith("Oui, toujours disponible"), "réponse insérée");

  await shadow(".tab", { hasText: "Journal" }).click();
  await page.waitForTimeout(400);
  if (process.env.SHOT2) await page.screenshot({ path: process.env.SHOT2 });

  // ───── Tableau de bord ─────
  const extId = new URL(sw.url()).host;
  const dash = await ctx.newPage();
  dash.on("pageerror", (e) => console.error("dash pageerror", e));
  await dash.setViewportSize({ width: 1280, height: 900 });
  await dash.goto(`chrome-extension://${extId}/src/dashboard/dashboard.html`);
  await dash.click("#syncBtn");
  await dash.waitForSelector(".banner.ok", { timeout: 15000 });
  const bannerText = await dash.textContent("#banner");
  assert(/120 ventes \(120 nouvelle/.test(bannerText), "synchro : " + bannerText);
  await dash.selectOption("#period", "all");
  const kpi = await dash.textContent("#kpis");
  assert(/Ventes112/.test(kpi.replace(/\s/g, "")), "112 ventes non annulées attendues : " + kpi);
  // Prix d'achat saisi sur le stock → marge potentielle
  await dash.click('nav button[data-view="stock"]');
  await dash.fill('#stockTable tr[data-id="1"] input[data-cost]', "6");
  await dash.press('#stockTable tr[data-id="1"] input[data-cost]', "Tab");
  await dash.waitForFunction(() => document.querySelector('#stockTable tr[data-id="1"] td:nth-child(5)').textContent.includes("14,00"));
  // Prix d'achat sur une vente → marge
  await dash.click('nav button[data-view="sales"]');
  const first = dash.locator("#salesTable tr[data-id]").first();
  await first.locator('input[data-f="purchasePrice"]').fill("5");
  await first.locator('input[data-f="purchasePrice"]').press("Tab");
  await dash.waitForFunction(() => /€/.test(document.querySelector("#salesTable tr[data-id] td:nth-child(8)").textContent));
  if (process.env.SHOT3) await dash.screenshot({ path: process.env.SHOT3 });
  await dash.click('nav button[data-view="overview"]');
  await dash.selectOption("#period", "year");
  await dash.hover("#chart .hit >> nth=11");
  await dash.waitForSelector("#tooltip:not(.hidden)");
  if (process.env.SHOT4) await dash.screenshot({ path: process.env.SHOT4 });

  const expect = [
    "POST /api/v2/photos csrf=tok123",
    "POST /api/v2/item_upload/items csrf=tok123",
    "POST /api/v2/items/1/delete csrf=tok123",
    "POST /api/v2/conversations/555/replies csrf=tok123",
    "POST /api/v2/transactions/888/offers csrf=tok123",
    "POST /api/v2/transactions/900/offers csrf=tok123",
  ];
  for (const e of expect) assert(calls.includes(e), "appel manquant : " + e);
  console.log("✅ e2e OK (panneau + tableau de bord) —", calls.length, "appels API simulés");
  await ctx.close();
})().catch((e) => { console.error("❌", e); console.error(calls.join("\n")); process.exit(1); });

function assert(c, m) { if (!c) throw new Error(m); }
