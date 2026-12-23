/* Faux vinted.fr pour les tests (pages + API) */
const calls = [];
const studio = { on: false, created: [] };
const mode = { notifApi404: false, convApi404: false, ordersApi404: false, soldPageCallsApi: false };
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
  // Studio : listes de Vinted
  if (p === "/api/v2/catalogs") return json({ catalogs: [
    { id: 1, title: "Femmes", catalogs: [{ id: 10, title: "Vêtements", catalogs: [{ id: 196, title: "Pulls" }, { id: 197, title: "Robes" }] }] },
    { id: 2, title: "Hommes", catalogs: [{ id: 20, title: "Vêtements", catalogs: [{ id: 257, title: "Jeans", catalogs: [{ id: 1816, title: "Jeans droits" }, { id: 1817, title: "Jeans slim" }] }] }] },
  ] });
  if (p === "/api/v2/brands") return json({ brands: /levi/i.test(url.searchParams.get("keyword")) ? [{ id: 10, title: "Levi's" }] : [] });
  if (p === "/api/v2/size_groups") return json({ size_groups: [{ sizes: [{ id: 1201, title: "W31" }, { id: 1202, title: "W32" }, { id: 206, title: "M" }] }] });
  if (p === "/api/v2/colors") return json({ colors: [{ id: 9, title: "Bleu" }, { id: 27, title: "Marine" }, { id: 1, title: "Noir" }] });
  if (p === "/api/v2/catalog/items") return json({ items: /levi/i.test(url.searchParams.get("search_text")) ? [20, 22, 24, 26, 28, 30, 35].map((x, i) => ({ id: 900 + i, price: { amount: String(x) } })) : [] });
  if (p === "/api/v2/item_upload/items" && req.method() === "POST" && studio.on) {
    const b = JSON.parse(req.postData());
    studio.created.push(b.item);
    return json({ item: { id: 3000 + studio.created.length } });
  }
  if (p === "/api/v2/item_upload/items" && req.method() === "POST") {
    const b = JSON.parse(req.postData());
    if (b.item.assigned_photos[0].id !== 999 || b.item.price !== 19) return route.fulfill({ status: 422, body: "{}" });
    return json({ item: { id: 101 } });
  }
  if (p === "/api/v2/items/1/delete") return json({ code: 0 });
  if (mode.notifApi404 && /notifications/.test(p)) return route.fulfill({ status: 404, body: "{}" });
  if (p === "/api/v2/notifications" || p === "/api/v3/notifications/feed") return json({ notifications: [{ id: 7, entry_type: 20, body: "marie a ajouté ton article en favori", link: "https://www.vinted.fr/items/1-pull", user_id: 77, subject_id: 1 }] });
  if (p === "/api/v3/web_send") return json({ ok: 1 });
  if (mode.convApi404 && p === "/api/v2/conversations") return route.fulfill({ status: 404, body: "{}" });
  if (p === "/api/v2/conversations" && req.method() === "POST") return json({ conversation: { id: 555, transaction: { id: 888 } } });
  if (p === "/api/v2/conversations/555/replies") return json({ ok: 1 });
  if (p === "/api/v2/transactions/888/offers") return json({ ok: 1 });
  if (p === "/api/v2/inbox") return json({ conversations: [{ id: 600, unread: true }, { id: 700, unread: true }, { id: 710, unread: true }] });
  // Conversations sans offre : une question simple (l'IA répond) et un litige (l'IA laisse la main)
  if (p === "/api/v2/conversations/700" || p === "/api/v2/conversations/710") {
    const id = Number(p.split("/").pop());
    const text = id === 700 ? "Bonjour, il est encore dispo ? C'est quelle taille ?" : "Le colis est arrivé cassé, je veux un remboursement";
    return json({ conversation: { id, opposite_user: { id: 88, login: id === 700 ? "lea" : "max" }, transaction: { id: id + 1, item_id: 1, item_title: "Pull rayé", item_price: { amount: "20.0" } },
      messages: [{ entity_type: "message", id: id * 10, entity: { user_id: 88, body: text } }] } });
  }
  if (/^\/api\/v2\/conversations\/(700|7\d\d\d)\/replies$/.test(p)) return json({ ok: 1 });
  if (p === "/api/v2/conversations/600") return json({ conversation: { id: 600, opposite_user: { login: "paul" }, transaction: { id: 900, item_title: "Jean slim", item_price: { amount: "20.0" } }, messages: [{ entity_type: "offer_request_message", entity: { offer_request_id: 31, price: { amount: "15.0", currency_code: "EUR" }, status: "pending" } }] } });
  if (p === "/api/v2/transactions/900/offer_requests/31/reject") return json({ ok: 1 });
  if (p === "/api/v2/transactions/900/offers") return json({ ok: 1 });
  // Bordereaux : transaction → envoi → lien du PDF (la vente 5003 n'a pas encore de bordereau)
  let m;
  if ((m = p.match(/^\/api\/v2\/transactions\/(50\d\d)$/))) return json({ transaction: { id: Number(m[1]), shipment: { id: 4000 + Number(m[1]) } } });
  if ((m = p.match(/^\/api\/v2\/shipments\/(\d+)\/label_url$/))) {
    if (m[1] === "9003") return route.fulfill({ status: 404, body: "{}" });
    return json({ label_url: `https://labels.example/${m[1]}.pdf` });
  }
  if (mode.ordersApi404 && p === "/api/v2/my_orders") return route.fulfill({ status: 404, body: "{}" });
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
      status: i % 17 === 0 ? "Commande annulée" : [1, 2, 3].includes(i) ? "En attente d'envoi" : "Commande terminée",
      date: d.toISOString(),
      conversation_id: 7000 + i,
    });
  }
  return out.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}


// Page « Notifications » dont le propre code appelle une adresse différente de celle prévue
const notifPage = page404.replace("</body>", `<script>fetch("/api/v3/notifications/feed?page=1&per_page=20")</script></body>`);

// Page Notifications rendue côté serveur (Next.js) : les données sont dans self.__next_f.push
const rsc = '2:["$","div",null,{"notifications":[{"id":81,"entry_type":20,"body":"melmnrc a ajouté ton article Écharpe à ses favoris.","link":"https://www.vinted.fr/items/1-echarpe","user_id":91,"subject_id":1}]}]';
const notifSsrPage = page404.replace("</body>", `<script>self.__next_f.push([1,${JSON.stringify(rsc)}])</script></body>`);

// Vraie page Notifications : la liste est dessinée par le navigateur (rien dans le HTML)
const notifDomPage = page404.replace("</body>", `<ul id="n"></ul><script>setTimeout(() => {
  document.getElementById("n").innerHTML = '<li><a href="/items/1-pull"><img src="x.png"></a><div><span><a href="/items/1-pull">jules_b a ajouté ton article Pull rayé à ses favoris.</a></span><span>il y a 1 heure</span></div></li>'
    + '<li><a href="/inbox/want_it?receiver_id=3222335098&item_id=2"><img src="x.png"><div>dambo79 a ajouté ton article Écharpe noire à ses favoris.</div><div>il y a 3 heures</div></a></li>'
    + '<li><div>emma a ajouté ton article Article inconnu à ses favoris.</div></li>';
}, 300)</script></body>`);
const memberPage = (name) => page404.replace("</body>", `<a href="/member/93-${name}">${name}</a></body>`);

// Page « Je le veux » : zone de message gérée par le site (vide après l'envoi)
const wantItPage = page404.replace("</body>", `<div id="c"></div><script>setTimeout(() => {
  const c = document.getElementById("c");
  c.innerHTML = '<form><textarea placeholder="Écris ton message"></textarea><button type="button" disabled aria-label="Envoyer le message">➤</button></form><div id="msgs"></div>';
  const ta = c.querySelector("textarea"); ta.addEventListener("input", () => { c.querySelector("button").disabled = !ta.value; });
  c.querySelector("button").onclick = () => {
    fetch("/api/v3/web_send", { method: "POST", body: JSON.stringify({ body: ta.value, q: location.search }) });
    const d = document.createElement("p"); d.textContent = ta.value; document.getElementById("msgs").append(d); ta.value = "";
  };
}, 500)</script></body>`);

// Page « Vendus » : la liste est dessinée par le navigateur ; selon le mode, la page appelle
// aussi l'API des ventes sur api.vinted.fr (autre domaine)
const soldPage = () => page404.replace("</body>", `<main id="o"></main><script>setTimeout(() => {
  document.getElementById("o").innerHTML = '<a href="/inbox/4321"><img alt="Robe fleurie" src="x.png"><div><p>Robe fleurie</p><p>18,50 €</p><p>Commande terminée</p><p>12/12/2026</p></div></a>'
    + '<a href="/inbox/4322"><img src="x.png" alt=""><div><p>Sac en cuir</p><p>1 234,00 €</p><p>Bordereau d&#39;envoi envoyé</p></div></a>';
  ${mode.soldPageCallsApi ? 'fetch("https://api.vinted.fr/orders/v1/sold?page=1", { credentials: "include" });' : ""}
}, 300)</script></body>`);
function apiHost(route) {
  const req = route.request();
  const url = new URL(req.url());
  calls.push(`${req.method()} api.vinted.fr${url.pathname}`);
  const headers = { "Access-Control-Allow-Origin": "https://www.vinted.fr", "Access-Control-Allow-Credentials": "true", "Access-Control-Allow-Headers": "accept, authorization" };
  if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
  if (url.pathname === "/orders/v1/sold") return route.fulfill({ status: 200, headers, contentType: "application/json", body: JSON.stringify({
    orders: [{ transaction_id: 7001, title: "Veste en jean", price: { amount: "32.0", currency_code: "EUR" }, status: "Commande terminée", date: "2026-12-10T10:00:00Z", conversation_id: 4400 }],
    pagination: { total_pages: 1 },
  }) });
  return route.fulfill({ status: 404, headers, body: "{}" });
}

module.exports = { studio, soldPage, apiHost, wantItPage, api, calls, PNG, page404, demoOrders, notifPage, notifSsrPage, notifDomPage, memberPage, mode };
