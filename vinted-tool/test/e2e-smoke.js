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
const calls = [];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

const page404 = `<!doctype html><html><head><meta name="csrf-token" content="tok123"></head>
<body><a href="/member/42-me">profil</a><textarea name="reply"></textarea>
<script>window.__x = {"current_user":{"id":42}}</script></body></html>`;

function api(route) {
  const req = route.request();
  const url = new URL(req.url());
  const p = url.pathname;
  calls.push(`${req.method()} ${p} csrf=${req.headers()["x-csrf-token"] || "-"}`);
  const json = (b) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
  if (p === "/api/v2/wardrobe/42/items") return json({
    items: [
      { id: 1, title: "Pull rayé", price: { amount: "20.0", currency_code: "EUR" }, favourite_count: 3, view_count: 40, created_at_ts: Date.now() / 1000 - 86400 * 30, photos: [{ url: "https://images.example/a.jpg" }] },
      { id: 2, title: "Jean slim", price: { amount: "15.0", currency_code: "EUR" }, created_at_ts: Date.now() / 1000 - 86400, photos: [] },
    ],
    pagination: { total_pages: 1 },
  });
  if (p === "/api/v2/item_upload/items/1") return json({ item: { id: 1, title: "Pull rayé", description: "d", catalog_id: 5, status_id: 2, price: { amount: "20.0", currency_code: "EUR" }, package_size_id: 1, color1_id: 3, photos: [{ full_size_url: "https://images.example/a.jpg", orientation: 0 }] } });
  if (p === "/api/v2/photos") return json({ id: 999 });
  if (p === "/api/v2/item_upload/items" && req.method() === "POST") {
    const b = JSON.parse(req.postData());
    if (b.item.assigned_photos[0].id !== 999 || b.item.price !== 19) return route.fulfill({ status: 422, body: "{}" });
    return json({ item: { id: 101 } });
  }
  if (p === "/api/v2/items/1/delete") return json({ code: 0 });
  if (p === "/api/v2/notifications") return json({ notifications: [{ id: 7, entry_type: 20, body: "marie a ajouté ton article en favori", link: "https://www.vinted.fr/items/1-pull", user_id: 77, subject_id: 1 }] });
  if (p === "/api/v2/conversations" && req.method() === "POST") return json({ conversation: { id: 555, transaction: { id: 888 } } });
  if (p === "/api/v2/conversations/555/replies") return json({ ok: 1 });
  if (p === "/api/v2/transactions/888/offers") return json({ ok: 1 });
  if (p === "/api/v2/inbox") return json({ conversations: [{ id: 600, unread: true }] });
  if (p === "/api/v2/conversations/600") return json({ conversation: { id: 600, opposite_user: { login: "paul" }, transaction: { id: 900, item_title: "Jean slim", item_price: { amount: "20.0" } }, messages: [{ entity_type: "offer_request_message", entity: { offer_request_id: 31, price: { amount: "15.0", currency_code: "EUR" }, status: "pending" } }] } });
  if (p === "/api/v2/transactions/900/offer_requests/31/reject") return json({ ok: 1 });
  if (p === "/api/v2/transactions/900/offers") return json({ ok: 1 });
  if (p === "/api/v2/my_orders") {
    const page = Number(url.searchParams.get("page"));
    const all = demoOrders();
    return json({ my_orders: all.slice((page - 1) * 50, page * 50), pagination: { total_pages: Math.ceil(all.length / 50) } });
  }
  return route.fulfill({ status: 404, body: "{}" });
}

// Historique de ventes fictif sur 12 mois (déterministe)
function demoOrders() {
  const titles = ["Veste en jean Levi's", "Robe fleurie", "Baskets blanches", "Pull col roulé", "Sac cabas cuir", "Jean slim noir", "Manteau laine", "T-shirt vintage", "Chemise lin", "Bottines"];
  const out = [];
  const now = new Date();
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 120; i++) {
    const daysAgo = Math.floor(rnd() * 360);
    const d = new Date(now.getTime() - daysAgo * 86400000);
    out.push({
      transaction_id: 5000 + i,
      title: titles[i % titles.length],
      price: { amount: String((8 + Math.round(rnd() * 50))) + ".0", currency_code: "EUR" },
      status: i % 17 === 0 ? "Commande annulée" : "Commande terminée",
      date: d.toISOString(),
    });
  }
  return out.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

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
