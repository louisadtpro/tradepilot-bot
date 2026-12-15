/*
 * Test de fumée : charge l'extension dans Chromium, simule vinted.fr et son API
 * (aucune requête réelle à Vinted), puis vérifie panneau, republication, favoris et offres.
 * Lancer : node test/e2e-smoke.js
 */
// les appels à l'API Claude partent du service worker de l'extension : il faut les intercepter aussi
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";
const { chromium } = require("playwright");
const path = require("path");
const os = require("os");
const fs = require("fs");

const EXT = path.resolve(__dirname, "..");
const { soldPage, apiHost, api, calls, PNG, page404, demoOrders, notifPage, notifSsrPage, notifDomPage, memberPage, wantItPage, mode } = require("./mock-vinted");
const { anthropic, aiCalls, solidPng, sellPage, labelPdf } = require("./mock-anthropic");

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vp-"));
  const ctx = await chromium.launchPersistentContext(dir, {
    headless: true,
    channel: "chromium",
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  await ctx.route("https://images.example/photo1.png", (r) => r.fulfill({ status: 200, contentType: "image/png", body: solidPng(300, 300) }));
  await ctx.route("https://images.example/a.jpg", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await ctx.route("https://api.anthropic.com/**", anthropic);
  await ctx.route("https://labels.example/**", async (r) => r.fulfill({ status: 200, contentType: "application/pdf", body: await labelPdf(r.request().url().split("/").pop()) }));
  await ctx.route("https://api.vinted.fr/**", apiHost);
  await ctx.route("https://www.vinted.fr/**", (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith("/api/")) return api(route);
    if (u.pathname === "/my_orders/sold") return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: soldPage() });
    if (u.pathname === "/inbox/want_it") return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: wantItPage });
    if (u.pathname === "/member/notifications") return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: notifDomPage });
    if (u.pathname === "/member/items/favourite_list") return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: page404.replace("</body>", `<div id="bell"></div><script>setTimeout(() => { document.getElementById("bell").innerHTML = '<a href="/items/2-jean"><img src="x.png"><span>zoe a ajouté ton article Jean slim à ses favoris.</span><span>il y a 4 minutes</span></a><a href="/items/9-x">autre</a>' }, 400)</script></body>`) });
    if (u.pathname === "/member/jules_b") return route.fulfill({ status: 200, contentType: "text/html", body: memberPage("jules_b") });
    return route.fulfill({ status: 200, contentType: "text/html", body: u.pathname === "/items/new" ? sellPage : u.pathname === "/notifications" ? (mode.notifSsrEmpty ? page404 : mode.notifApi404 ? notifSsrPage : notifPage) : page404 });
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
  const nav = async (tab, sub) => {
    await shadow(".tab", { hasText: tab }).click();
    if (sub) await shadow(".seg-btn", { hasText: sub }).click();
  };

  await shadow(".fab").click();
  await nav("Annonces");
  await shadow(".item").first().waitFor();
  const titles = await shadow(".it-title").allTextContents();
  assert(titles.join() === "Pull rayé,Jean slim", "dressing listé : " + titles);
  await page.screenshot({ path: process.env.SHOT || path.join(dir, "panel.png") });

  // Republication de l'article de plus de 7 jours
  await shadow("button", { hasText: "Plus de 7" }).click();
  page.once("dialog", (d) => d.accept());
  await shadow(".actionbar button", { hasText: "Republier 1 annonce" }).click();
  await shadow(".log.ok", { hasText: "Republié" }).waitFor({ timeout: 15000 });

  // Favoris (manuel) avec offre
  await sw.evaluate(() => chrome.storage.local.get("settings").then(({ settings }) =>
    chrome.storage.local.set({ settings: { ...settings, favorites: { sendOffer: true, offerDiscountPct: 10 } } })));
  await nav("Acheteurs", "Favoris");
  await shadow("button", { hasText: "Traiter les favoris" }).click();
  await shadow(".log.ok", { hasText: "Message envoyé" }).waitFor({ timeout: 15000 });

  // Offres (manuel) : 15 € sur 20 € → contre-offre 17 €
  await nav("Acheteurs", "Offres");
  await shadow("button", { hasText: "Traiter les offres" }).click();
  await shadow(".log.ok", { hasText: "Contre-offre 17" }).waitFor({ timeout: 15000 });

  // Réponse rapide insérée dans la zone de saisie
  await nav("Acheteurs", "Messages");
  await shadow(".tpl").first().click();
  assert((await page.inputValue('textarea[name="reply"]')).startsWith("Oui, toujours disponible"), "réponse insérée");

  // ───── Assistant IA (fausse API Claude) ─────
  await sw.evaluate(() => chrome.storage.local.set({ aiKey: "sk-ant-test" }));
  await page.goto("https://www.vinted.fr/inbox/700");
  await page.waitForSelector("#vintpilot-host", { state: "attached" });
  await shadow(".fab").click();
  await nav("Acheteurs", "Messages");
  await shadow("button", { hasText: "Suggérer une réponse" }).click();
  await shadow(".card-text").waitFor({ timeout: 15000 });
  assert((await page.inputValue('textarea[name="reply"]')).startsWith("Bonjour ! Oui il est toujours disponible"), "suggestion IA insérée");
  const sug = aiCalls[aiCalls.length - 1];
  assert(sug.body.model === "claude-opus-5-5" && sug.body.fallbacks === "default", "modèle + fallbacks : " + JSON.stringify(sug.body).slice(0, 200));
  assert(/server-side-fallback-2026-07-01/.test(sug.headers["anthropic-beta"] || ""), "en-tête beta fallbacks");
  assert(sug.body.output_config.format.type === "json_schema", "sortie structurée");
  assert(/encore dispo/.test(JSON.stringify(sug.body.messages)) && /Pull rayé/.test(JSON.stringify(sug.body.messages)), "contexte de la conversation transmis");

  // Rédaction d'annonce à partir des photos de la page
  await page.goto("https://www.vinted.fr/items/new");
  await page.waitForSelector("#vintpilot-host", { state: "attached" });
  await shadow(".fab").click();
  await nav("Annonces", "Rédiger");
  await shadow("textarea").first().fill("pull zara laine taille M porté 2 fois");
  await shadow("button", { hasText: "Générer avec l'IA" }).click();
  await shadow(".card-title").waitFor({ timeout: 15000 });
  const lst = aiCalls[aiCalls.length - 1].body;
  const imgs = lst.messages[0].content.filter((c) => c.type === "image");
  assert(imgs.length === 1 && imgs[0].source.media_type === "image/jpeg", "photo de la page envoyée : " + imgs.length);
  assert(lst.output_config.effort === "medium", "effort annonce");
  if (process.env.SHOT5) await page.screenshot({ path: process.env.SHOT5 });
  await shadow("button", { hasText: "Remplir le formulaire" }).click();
  assert((await page.inputValue('input[name="title"]')) === "Pull Zara laine mérinos bleu marine M", "titre rempli");
  assert((await page.inputValue('input[name="price"]')) === "18", "prix rempli");
  await shadow(".tpl", { hasText: "Fin d'annonce" }).click();
  const desc = await page.inputValue('textarea[name="description"]');
  assert(desc.startsWith("Pull Zara en laine") && desc.includes("Envoi rapide"), "description + bloc : " + desc);

  // Réponses automatiques aux messages non lus : 700 → réponse, 710 (litige) → laissé au vendeur
  await nav("Acheteurs", "Messages");
  await shadow("button", { hasText: "Traiter les messages non lus" }).click();
  await shadow(".log.ok", { hasText: "IA → lea" }).waitFor({ timeout: 15000 });
  await shadow(".log.warn", { hasText: "À toi de répondre à max" }).waitFor({ timeout: 15000 });
  assert(calls.includes("POST /api/v2/conversations/700/replies csrf=tok123"), "réponse IA envoyée");
  assert(!calls.some((c) => c.startsWith("POST /api/v2/conversations/710/")), "pas de réponse au litige");
  // Deuxième passage : rien de nouveau, aucun appel IA
  const before = aiCalls.length;
  await nav("Acheteurs", "Messages");
  await shadow("button", { hasText: "Traiter les messages non lus" }).click();
  await page.waitForTimeout(1500);
  assert(aiCalls.length === before, "messages déjà traités ignorés");

  // Apprentissage : la page Notifications de Vinted appelle une autre adresse → VintPilot la retient
  await page.goto("https://www.vinted.fr/notifications");
  await page.waitForSelector("#vintpilot-host", { state: "attached" });
  let learned;
  for (let i = 0; i < 20 && !learned; i++) {
    await page.waitForTimeout(250);
    learned = await sw.evaluate(() => chrome.storage.local.get("learnedEndpoints").then((r) => r.learnedEndpoints && r.learnedEndpoints.notifications));
  }
  assert(learned === "/api/v3/notifications/feed?page={page}&per_page=20", "adresse apprise : " + learned);
  await shadow(".fab").click();
  await nav("Acheteurs", "Favoris");
  await shadow("button", { hasText: "Traiter les favoris" }).click();
  for (let i = 0; i < 20 && !calls.includes("GET /api/v3/notifications/feed csrf=tok123"); i++) await page.waitForTimeout(250);
  assert(calls.includes("GET /api/v3/notifications/feed csrf=tok123"), "adresse apprise utilisée");
  await nav("Journal");
  await shadow(".diag summary").click();
  assert((await shadow(".diag pre").textContent()).includes("/api/v3/notifications/feed"), "diagnostic");

  // Plan B : l'API des notifications répond 404 → lecture de la page Notifications (rendue côté serveur)
  mode.notifApi404 = true;
  await sw.evaluate(() => chrome.storage.local.set({ learnedEndpoints: {} }));
  await page.goto("https://www.vinted.fr/");
  await page.waitForSelector("#vintpilot-host", { state: "attached" });
  await shadow(".fab").click();
  await nav("Acheteurs", "Favoris");
  const convBefore = calls.filter((c) => c.startsWith("POST /api/v2/conversations ")).length;
  await shadow("button", { hasText: "Traiter les favoris" }).click();
  const sentTo = () => sw.evaluate(() => chrome.storage.local.get("logs").then(({ logs }) => logs.some((l) => /Message envoyé à melmnrc/.test(l.text))));
  for (let i = 0; i < 80 && !(await sentTo()); i++) await page.waitForTimeout(250);
  assert(await sentTo(), "favori lu dans la page Notifications");
  assert(calls.filter((c) => c.startsWith("POST /api/v2/conversations ")).length === convBefore + 1, "message envoyé via la page");
  await nav("Journal");
  await shadow(".diag summary").click();
  await shadow("button", { hasText: "Analyser la page Notifications" }).click();
  await page.waitForFunction(() => /Objets de notification trouvés : 1/.test(document.getElementById("vintpilot-host").shadowRoot.querySelector(".diag pre")?.textContent));

  // Plan C : rien dans le HTML, mais la page Notifications ouverte affiche les favoris.
  // L'API des conversations répond 404 aussi : les messages partent par la page « Je le veux ».
  mode.notifSsrEmpty = true;
  mode.convApi404 = true;
  await page.goto("https://www.vinted.fr/member/notifications");
  await page.waitForSelector("#vintpilot-host", { state: "attached" });
  const recognized = () => sw.evaluate(() => chrome.storage.local.get("notifPagePath").then((r) => r.notifPagePath));
  for (let i = 0; i < 40 && !(await recognized()); i++) await page.waitForTimeout(250);
  assert((await recognized()) === "/member/notifications", "page des notifications reconnue");
  await shadow(".fab").click();
  await nav("Acheteurs", "Favoris");
  await shadow("button", { hasText: "Traiter les favoris" }).click();
  const sentJules = () => sw.evaluate(() => chrome.storage.local.get("logs").then(({ logs }) => logs.some((l) => /Message envoyé à jules_b \(Pull rayé\)/.test(l.text))));
  for (let i = 0; i < 80 && !(await sentJules()); i++) await page.waitForTimeout(250);
  if (!(await sentJules())) console.log(await sw.evaluate(() => chrome.storage.local.get("logs").then(({ logs }) => logs.slice(0, 6).map((l) => l.text).join("\n"))));
  assert(await sentJules(), "favori lu à l'écran (article retrouvé par son titre, membre par son pseudo)");
  const hasLog = (re) => sw.evaluate((src) => chrome.storage.local.get("logs").then(({ logs }) => logs.some((l) => new RegExp(src).test(l.text))), re.source);
  for (let i = 0; i < 40 && !(await hasLog(/Message envoyé à dambo79/)); i++) await page.waitForTimeout(250);
  const webSends = calls.filter((c) => c.startsWith("POST /api/v3/web_send")).length;
  assert(webSends === 2, "messages envoyés par la page « Je le veux » : " + webSends);
  mode.convApi404 = false;
  assert(await hasLog(/Message envoyé à dambo79 \(Jean slim\)/), "favori lu avec le lien want_it (receiver_id, item_id)");
  assert(await hasLog(/Favori de emma ignoré : article « Article inconnu » introuvable/), "favori ignoré expliqué");

  // La cloche 🔔 ouverte sur une autre page (ici « Articles favoris ») : lue aussi, sans changer la page apprise
  await page.goto("https://www.vinted.fr/member/items/favourite_list");
  await page.waitForSelector("#vintpilot-host", { state: "attached" });
  await page.waitForTimeout(2500);
  await shadow(".fab").click();
  await nav("Acheteurs", "Favoris");
  await shadow("button", { hasText: "Traiter les favoris" }).click();
  for (let i = 0; i < 80 && !(await hasLog(/Favori de zoe ignoré : membre zoe introuvable/)); i++) await page.waitForTimeout(250);
  assert(await hasLog(/Favori de zoe ignoré : membre zoe introuvable \(liens vus : \/items\/2-jean/), "favori de la cloche lu, membre introuvable expliqué");
  assert((await recognized()) === "/member/notifications", "page apprise inchangée");
  await nav("Journal");
  if (!(await shadow(".diag").getAttribute("open") !== null)) await shadow(".diag summary").click();
  await shadow("button", { hasText: "Analyser la page Notifications" }).click();
  await page.waitForFunction(() => /Favoris visibles à l'écran : 1/.test(document.getElementById("vintpilot-host").shadowRoot.querySelector(".diag pre")?.textContent));
  mode.notifSsrEmpty = false;
  mode.notifApi404 = false;

  // Messages après vente : activés depuis 5 jours → remerciement aux ventes récentes uniquement
  const since = Date.now() - 5 * 86400000;
  await sw.evaluate((since) => chrome.storage.local.get("settings").then(({ settings }) =>
    chrome.storage.local.set({ settings: { ...settings, postSale: { enabled: true, since } } })), since);
  const recent = demoOrders().filter((o) => Date.parse(o.date) >= since && !/annul/i.test(o.status));

  await nav("Journal");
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
  const thankCalls = () => calls.filter((c) => /^POST \/api\/v2\/conversations\/7\d{3}\/replies/.test(c)).length;
  for (let i = 0; i < 40 && thankCalls() < recent.length; i++) await page.waitForTimeout(250);
  assert(recent.length > 0 && thankCalls() === recent.length, `remerciements : ${thankCalls()} / ${recent.length}`);
  const thanked = await sw.evaluate(() => chrome.storage.local.get("sales").then(({ sales }) => sales.filter((x) => x.thanked).length));
  assert(thanked === recent.length, "ventes marquées remerciées : " + thanked);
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
  // ───── Bordereaux en un clic : 3 ventes à expédier, dont une sans bordereau ─────
  await page.bringToFront();
  await page.goto("https://www.vinted.fr/");
  await page.waitForSelector("#vintpilot-host", { state: "attached" });
  await shadow(".fab").click();
  await nav("Envois");
  assert((await shadow(".ship").count()) === 3, "3 ventes à expédier : " + (await shadow(".ship").count()));
  await shadow("select").first().selectOption("thermal");
  await shadow("button", { hasText: "Préparer" }).click();
  const pdfLink = shadow("a", { hasText: "Ouvrir le PDF" });
  await pdfLink.waitFor({ timeout: 20000 });
  assert(/2 bordereaux/.test(await pdfLink.textContent()), "2 bordereaux : " + (await pdfLink.textContent()));
  assert(/1 échec/.test(await shadow(".hint").first().textContent()), "échec signalé pour la vente sans bordereau");
  const order = await shadow(".order li").allTextContents();
  assert(order.length === 2 && order.every((t) => /EUR/.test(t)), "liste des bordereaux dans l'ordre : " + order);
  if (process.env.SHOT6) await page.screenshot({ path: process.env.SHOT6 });
  const pdfInfo = await page.evaluate(async () => {
    const a = document.getElementById("vintpilot-host").shadowRoot.querySelector("a.big");
    const bytes = new Uint8Array(await (await fetch(a.href)).arrayBuffer());
    return { head: String.fromCharCode(...bytes.slice(0, 5)), size: bytes.length };
  });
  assert(pdfInfo.head === "%PDF-" && pdfInfo.size > 1000, "PDF fusionné : " + JSON.stringify(pdfInfo));
  const printed = await sw.evaluate(() => chrome.storage.local.get("sales").then(({ sales }) => sales.filter((x) => x.labelPrintedAt).length));
  assert(printed === 2, "ventes marquées imprimées : " + printed);

  if (process.env.SHOT3) await dash.screenshot({ path: process.env.SHOT3 });
  await dash.click('nav button[data-view="overview"]');
  await dash.selectOption("#period", "year");
  await dash.hover("#chart .hit >> nth=11");
  await dash.waitForSelector("#tooltip:not(.hidden)");
  if (process.env.SHOT4) await dash.screenshot({ path: process.env.SHOT4 });

  // Ventes : l'API my_orders répond 404 → VintPilot lit la page « Vendus » dans un cadre caché
  mode.ordersApi404 = true;
  await sw.evaluate(() => chrome.storage.local.set({ sales: [], learnedEndpoints: {} }));
  const syncNow = () => sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ url: "https://www.vinted.fr/*" });
    return chrome.tabs.sendMessage(t.id, { type: "vp:syncSales" });
  });
  let sync = await syncNow();
  assert(sync.ok && sync.total === 2, "ventes lues dans la page Vendus : " + JSON.stringify(sync));
  const pageSales = await sw.evaluate(() => chrome.storage.local.get("sales").then(({ sales }) => sales));
  const robe = pageSales.find((x) => x.title === "Robe fleurie"), sac = pageSales.find((x) => x.title === "Sac en cuir");
  assert(robe && robe.price === 18.5 && robe.conversationId === "4321" && robe.status === "completed" && new Date(robe.date).getDate() === 12, "vente lue : " + JSON.stringify(robe));
  assert(sac && sac.price === 1234 && sac.status === "pending" && sac.dateGuessed, "vente lue : " + JSON.stringify(sac));
  // La page appelle l'API des ventes sur api.vinted.fr : adresse apprise puis réutilisée
  mode.soldPageCallsApi = true;
  sync = await syncNow();
  const learnedSold = await sw.evaluate(() => chrome.storage.local.get("learnedEndpoints").then((r) => r.learnedEndpoints.soldOrders));
  assert(learnedSold === "https://api.vinted.fr/orders/v1/sold?page={page}", "adresse des ventes apprise : " + learnedSold);
  const veste = await sw.evaluate(() => chrome.storage.local.get("sales").then(({ sales }) => sales.find((x) => x.title === "Veste en jean")));
  assert(sync.ok && veste && veste.price === 32 && veste.id === "7001", "ventes lues par l'API apprise : " + JSON.stringify(sync));
  mode.ordersApi404 = false;
  mode.soldPageCallsApi = false;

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
