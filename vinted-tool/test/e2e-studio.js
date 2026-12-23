/*
 * Test du Studio sur iPhone (version userscript) : photos → tri par l'IA → rédaction → vérification → publication.
 * Faux vinted.fr et fausse API Claude : aucune vraie requête.
 * Lancer : node tools/build-userscript.js && node test/e2e-studio.js
 * Captures : SHOTS=/dossier node test/e2e-studio.js
 */
const { chromium, devices } = require("playwright");
const path = require("path");
const { api, calls, page404, studio } = require("./mock-vinted");
const { anthropic, aiCalls, solidPng } = require("./mock-anthropic");

const SCRIPT = path.resolve(__dirname, "../dist/vintpilot.user.js");
const SHOTS = process.env.SHOTS;
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  studio.on = true;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices["iPhone 15"] });
  await ctx.route("https://api.anthropic.com/**", anthropic);
  await ctx.route("https://www.vinted.fr/**", (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith("/api/")) return api(route);
    return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: page404.replace("<head>", '<head><meta name="viewport" content="width=device-width, initial-scale=1">') });
  });
  await ctx.addInitScript(() => {
    window.GM = {
      getValue: async (k) => { const v = sessionStorage.getItem("gm:" + k); return v === null ? undefined : JSON.parse(v); },
      setValue: async (k, v) => sessionStorage.setItem("gm:" + k, JSON.stringify(v)),
      xmlHttpRequest(o) {
        fetch(o.url, { method: o.method, headers: o.headers, body: o.data }).then(async (r) => {
          const responseHeaders = [...r.headers].map(([k, v]) => `${k}: ${v}`).join("\r\n");
          o.onload({ status: r.status, statusText: r.statusText, responseText: await r.text(), responseHeaders });
        }, () => o.onerror());
        return { abort() {} };
      },
    };
    sessionStorage.setItem("gm:aiKey", JSON.stringify("sk-ant-test"));
    if (!localStorage.getItem("vintpilot:settings")) localStorage.setItem("vintpilot:settings", JSON.stringify({ minDelaySec: 1, maxDelaySec: 1 }));
  });

  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto("https://www.vinted.fr/");
  await page.addScriptTag({ path: SCRIPT });
  await page.waitForFunction(() => globalThis.VP && globalThis.VP.studio);
  const S = (sel) => page.locator("#vintpilot-studio " + sel);
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + ".png") }); };

  // 1. Photos
  await page.evaluate(() => globalThis.VP.studio.open());
  await S("h1").getByText("Photos").waitFor();
  await shot("1-photos-vide");
  const colors = [[40, 70, 140], [35, 60, 130], [20, 30, 70], [25, 35, 80]];
  await S('input[type="file"]').setInputFiles(colors.map((c, i) => ({ name: `IMG_00${i + 1}.png`, mimeType: "image/png", buffer: solidPng(600, 750, c) })));
  await S(".group-head h3").getByText("4 photos à ranger").waitFor({ timeout: 15000 });
  await shot("2-photos");

  // 2. Rangement par l'IA → 2 articles
  await S("button").getByText("Ranger par article avec l'IA").click();
  await S(".card").nth(1).waitFor({ timeout: 15000 });
  assert(await S(".card").count() === 2, "2 articles attendus");
  assert(await S(".card").nth(0).locator(".chip-photo").count() === 2, "2 photos dans le 1er article");
  // Sélection puis déplacement d'une photo, puis retour
  await S(".card").nth(1).locator(".chip-photo").nth(1).click();
  await S(".selbar").waitFor();
  await shot("3-tri-selection");
  await S(".card").nth(0).locator(".move-here").click();
  await page.waitForFunction(() => document.querySelector("#vintpilot-studio").shadowRoot.querySelectorAll(".card")[0].querySelectorAll(".chip-photo").length === 3);
  await S(".card").nth(0).locator(".chip-photo").nth(2).click();
  await S(".card").nth(1).locator(".move-here").click();
  await page.waitForFunction(() => document.querySelector("#vintpilot-studio").shadowRoot.querySelectorAll(".card")[1].querySelectorAll(".chip-photo").length === 2);
  await S(".card").nth(0).locator(".notes").fill("jean porté 3 fois");

  // 3. Rédaction
  await S("button").getByText("Rédiger 2 annonces").click();
  await S("h1").getByText("Vérifier").waitFor();
  await page.waitForFunction(() => {
    const r = document.querySelector("#vintpilot-studio").shadowRoot;
    return r.querySelectorAll(".rail-item .chip.warn").length === 2 && !r.querySelector(".jobbar");
  }, null, { timeout: 20000 });
  await page.waitForTimeout(400);
  const title = await S(".form input.input").first().inputValue();
  assert(/Levi's 501/.test(title), "titre du jean : " + title);
  assert(/Jeans droits/.test(await S(".picker").first().innerText()), "catégorie trouvée dans la liste Vinted");
  assert(await S('input[type="number"]').first().inputValue() === "26", "prix = médiane des annonces semblables");
  const desc = await S(".form textarea").first().inputValue();
  assert(/Réf\. A001/.test(desc), "référence automatique dans la description");
  assert(await S(".field.unsure").count() >= 1, "taille signalée « à vérifier »");
  assert(aiCalls.some((c) => JSON.stringify(c.body.messages).includes("jean porté 3 fois")), "notes envoyées à l'IA");
  await shot("4-verifier");
  // Grand écran : la même étape en deux colonnes
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.waitForTimeout(300);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "4b-verifier-ipad.png") });
  await page.setViewportSize(devices["iPhone 15"].viewport);
  await S("summary").getByText("Référence, rangement").click();
  await S('input[placeholder^="ex. Bac"]').fill("Bac B");
  await page.waitForTimeout(600);
  await S(".editor-actions button").getByText("Valider").click();
  // Second article : la référence écrite sur la photo est reprise
  await page.waitForFunction(() => /Pull marine/.test(document.querySelector("#vintpilot-studio").shadowRoot.querySelector(".form input.input").value));
  assert(/Réf\. B7/.test(await S(".form textarea").first().inputValue()), "référence lue sur la photo");
  assert(await S(".notice").getByText("Défauts repérés").count() === 1, "défaut signalé");
  await S(".editor-actions button").getByText("Valider").click();

  // 4. Publication
  await S("h1").getByText("Publier").waitFor();
  await shot("5-publier");
  await S("button").getByText("Publier 2 annonces").click();
  await page.waitForFunction(() => /2\u00a0annonces publiées/.test(document.querySelector("#vintpilot-studio").shadowRoot.textContent), null, { timeout: 20000 });
  await shot("6-publie");
  assert(studio.created.length === 2, "2 annonces créées");
  const [jean, pull] = studio.created;
  assert(jean.catalog_id === 1816 && jean.brand_id === 10 && jean.size_id === 1202 && jean.price === 26, "champs Vinted du jean : " + JSON.stringify(jean));
  assert(jean.color_ids[0] === 9 && jean.package_size_id === 2 && jean.status_id === 2, "couleur, colis, état");
  assert(jean.assigned_photos.length === 2 && pull.assigned_photos.length === 2, "photos envoyées");
  assert(pull.catalog_id === 196 && pull.price === 12 && pull.brand_id === null, "pull : " + JSON.stringify(pull));
  assert(calls.filter((c) => c.startsWith("POST /api/v2/photos")).length === 4, "4 photos envoyées");
  const reg = await page.evaluate(() => JSON.parse(localStorage.getItem("vintpilot:skuRegistry")));
  assert(reg.A001 && reg.A001.location === "Bac B" && reg.A001.vintedId === 3001, "rangement retenu pour le bordereau");

  // Rechargement : tout est encore là (IndexedDB)
  await page.reload();
  await page.addScriptTag({ path: SCRIPT });
  await page.waitForFunction(() => globalThis.VP && globalThis.VP.studio);
  await page.evaluate(() => globalThis.VP.studio.open("publish"));
  await S(".row").nth(1).waitFor();
  assert(errors.length === 0, "erreurs JS : " + errors.join(" | "));
  await browser.close();
  console.log(`✅ Studio iPhone OK — ${aiCalls.length} appels IA simulés, ${calls.length} appels Vinted simulés`);
})().catch((e) => { console.error("❌", e.message); process.exit(1); });
