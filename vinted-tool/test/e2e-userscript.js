/*
 * Test de la version iPad (userscript) : Chromium en émulation iPad tactile,
 * faux vinted.fr, script injecté comme le ferait l'app « Userscripts ».
 * Lancer : node tools/build-userscript.js && node test/e2e-userscript.js
 */
const { chromium, devices } = require("playwright");
const path = require("path");
const { api, calls, PNG, page404 } = require("./mock-vinted");
const { anthropic, aiCalls, solidPng, sellPage, labelPdf } = require("./mock-anthropic");

const SCRIPT = path.resolve(__dirname, "../dist/vintpilot.user.js");
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices["iPad Pro 11"], deviceScaleFactor: 2 });
  await ctx.route("https://images.example/photo1.png", (r) => r.fulfill({ status: 200, contentType: "image/png", body: solidPng(300, 300), headers: { "access-control-allow-origin": "*" } }));
  await ctx.route("https://images.example/a.jpg", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await ctx.route("https://api.anthropic.com/**", anthropic);
  await ctx.route("https://labels.example/**", async (r) => r.fulfill({ status: 200, contentType: "application/pdf", body: await labelPdf("X"), headers: { "access-control-allow-origin": "*" } }));
  await ctx.route("https://www.vinted.fr/**", (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith("/api/")) return api(route);
    return route.fulfill({ status: 200, contentType: "text/html", body: u.pathname === "/items/new" ? sellPage : page404 });
  });
  // Imitation des fonctions GM.* de l'app Userscripts (stockage privé + requêtes hors page)
  let gmRequests = 0;
  await ctx.exposeFunction("__gmCount", () => gmRequests++);
  await ctx.addInitScript(() => {
    window.GM = {
      getValue: async (k) => { const v = sessionStorage.getItem("gm:" + k); return v === null ? undefined : JSON.parse(v); },
      setValue: async (k, v) => sessionStorage.setItem("gm:" + k, JSON.stringify(v)),
      xmlHttpRequest(o) {
        window.__gmCount();
        fetch(o.url, { method: o.method, headers: o.headers, body: o.data }).then(async (r) => {
          const responseHeaders = [...r.headers].map(([k, v]) => `${k}: ${v}`).join("\r\n");
          o.onload({ status: r.status, statusText: r.statusText, responseText: await r.text(), responseHeaders });
        }, () => o.onerror());
        return { abort() {} };
      },
    };
  });
  // Menu Partager d'iOS simulé (envoi du PDF vers Labelnize)
  await ctx.addInitScript(() => {
    navigator.canShare = (d) => !!(d && d.files && d.files.length);
    navigator.share = async (d) => { window.__shared = d.files.map((f) => ({ name: f.name, type: f.type, size: f.size })); };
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
  const nav = async (tab, sub) => {
    await sh(".tab", { hasText: tab }).tap();
    if (sub) await sh(".seg-btn", { hasText: sub }).tap();
  };

  await sh(".fab").tap();
  await nav("Annonces");
  await sh(".item").first().waitFor();
  if (process.env.SHOT1) await page.screenshot({ path: process.env.SHOT1 });

  // Republication
  await sh("button", { hasText: "Plus de 7" }).tap();
  await sh(".actionbar button", { hasText: "Republier 1 annonce" }).tap();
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
  await sh('button[title="Réglages"]').tap();
  await pg("#templates .tpl").first().waitFor();
  if (process.env.SHOT3) await page.screenshot({ path: process.env.SHOT3 });
  // Clé API : stockée par GM.setValue, jamais dans le localStorage de vinted.fr
  await pg("#aiKey").fill("sk-ant-test");
  await pg("#save").tap();
  await page.waitForFunction(() => sessionStorage.getItem("gm:aiKey") === '"sk-ant-test"');
  assert(await page.evaluate(() => !Object.keys(localStorage).some((k) => k.includes("aiKey"))), "clé hors du localStorage");
  await pg(".vp-close").tap();

  // Rédaction d'annonce par l'IA (requête via GM.xmlHttpRequest)
  await page.goto("https://www.vinted.fr/items/new");
  await page.addScriptTag({ path: SCRIPT });
  await sh(".fab").tap();
  await nav("Annonces", "Rédiger");
  await sh("textarea").first().fill("pull zara taille M");
  await sh("button", { hasText: "Générer avec l'IA" }).tap();
  await sh(".card-title").waitFor({ timeout: 15000 });
  if (process.env.SHOT4) await page.screenshot({ path: process.env.SHOT4 });
  await sh("button", { hasText: "Remplir le formulaire" }).tap();
  assert((await page.inputValue('input[name="title"]')) === "Pull Zara laine mérinos bleu marine M", "titre rempli");
  assert(gmRequests >= 1 && aiCalls.length === 1, `appel IA via GM (${gmRequests}, ${aiCalls.length})`);
  assert(aiCalls[0].body.messages[0].content.some((c) => c.type === "image"), "photo envoyée");

  // Bordereaux 10×15 envoyés à l'app de l'imprimante via le menu Partager
  await page.goto("https://www.vinted.fr/");
  await page.addScriptTag({ path: SCRIPT });
  await sh(".fab").tap();
  await nav("Envois");
  await sh("button", { hasText: "Préparer" }).tap();
  await sh("button", { hasText: "Envoyer vers Labelnize" }).waitFor({ timeout: 20000 });
  if (process.env.SHOT5) await page.screenshot({ path: process.env.SHOT5 });
  await sh("button", { hasText: "Envoyer vers Labelnize" }).tap();
  const shared = await page.evaluate(() => window.__shared);
  assert(shared && shared[0].type === "application/pdf" && shared[0].size > 1000, "PDF partagé : " + JSON.stringify(shared));

  // Les données survivent à un rechargement
  await page.reload();
  await page.addScriptTag({ path: SCRIPT });
  await sh(".fab").tap();
  await nav("Journal");
  await sh(".log.ok", { hasText: "Republié" }).waitFor();

  assert(!errors.length, "erreurs JS : " + errors.join(" | "));
  assert(calls.some((c) => c.startsWith("POST /api/v2/item_upload/items csrf=tok123")), "republication envoyée");
  console.log("✅ userscript iPad OK —", calls.length, "appels API simulés");
  await browser.close();
})().catch((e) => { console.error("❌", e); process.exit(1); });
