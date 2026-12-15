/* VintPilot — tableau de bord perso : ventes, marge, stock, activité */
const { core, store } = globalThis.VP;
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v === null || v === undefined ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const euro = (v) => Number(v || 0).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const euroShort = (v) => (Math.abs(v) >= 1000 ? (v / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + " k€" : Math.round(v) + " €");
const dateFr = (t) => new Date(t).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
const numOrNull = (v) => (v === "" || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));

let data = { sales: [], stock: [], stats: {}, logs: [], lastSync: null, stockCosts: {} };
let view = "overview";
const sortState = { sales: { key: "date", dir: -1 }, stock: { key: "age", dir: -1 } };

async function load() {
  const r = await chrome.storage.local.get(["sales", "stock", "stats", "logs", "lastSync", "stockCosts"]);
  data = { sales: r.sales || [], stock: r.stock || [], stats: r.stats || {}, logs: r.logs || [], lastSync: r.lastSync || null, stockCosts: r.stockCosts || {} };
  render();
}

/* ───────── Période ───────── */
function periodRange() {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  switch ($("period").value) {
    case "month": return [new Date(y, m, 1).getTime(), Infinity, "ce mois-ci"];
    case "lastMonth": return [new Date(y, m - 1, 1).getTime(), new Date(y, m, 1).getTime(), "le mois dernier"];
    case "30d": return [Date.now() - 30 * 86400000, Infinity, "sur 30 jours"];
    case "year": return [new Date(y, 0, 1).getTime(), Infinity, "cette année"];
    case "lastYear": return [new Date(y - 1, 0, 1).getTime(), new Date(y, 0, 1).getTime(), "l'année dernière"];
    default: return [-Infinity, Infinity, "depuis le début"];
  }
}

function tile(label, value, sub = "") {
  return `<div class="tile"><div class="label">${esc(label)}</div><div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div>`;
}

/* ───────── Rendu ───────── */
function render() {
  $("lastSync").textContent = data.lastSync ? "Synchro : " + new Date(data.lastSync).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "Jamais synchronisé";
  document.querySelectorAll("#nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("hidden", v.id !== "view-" + view));
  $("filters").classList.toggle("hidden", !(view === "overview" || view === "sales"));
  ({ overview: renderOverview, sales: renderSales, stock: renderStock, activity: renderActivity })[view]();
}

function renderOverview() {
  const [from, to, label] = periodRange();
  const k = core.computeKpis(data.sales, from, to);
  const stockValue = data.stock.reduce((a, i) => a + Number(i.price || 0), 0);
  $("kpis").innerHTML = [
    tile("Chiffre d'affaires", euro(k.revenue), label),
    tile("Marge", k.count - k.missingCost ? `<span class="${k.margin >= 0 ? "" : "neg"}">${euro(k.margin)}</span>` : "—",
      k.count - k.missingCost ? `${k.marginRate} % · sur ${k.count - k.missingCost}/${k.count} ventes` + (k.missingCost ? ` (${k.missingCost} sans prix d'achat)` : "") : k.count ? "saisis tes prix d'achat dans Ventes ou Stock" : "—"),
    tile("Ventes", String(k.count), `panier moyen ${euro(k.avgBasket)}`),
    tile("Stock en ligne", String(data.stock.length), `valeur affichée ${euro(stockValue)}`),
  ].join("");

  drawChart(core.monthlySeries(data.sales, 12));

  const recent = data.sales.slice(0, 6);
  $("recentSales").innerHTML = recent.length
    ? `<div class="list">${recent.map((s) => `<div class="li">${s.thumb ? `<img src="${esc(s.thumb)}" alt="" width="34" height="34" style="border-radius:6px;object-fit:cover">` : ""}<span class="t">${esc(s.title)}</span><span class="muted">${dateFr(s.date)}</span><b>${euro(s.price)}</b></div>`).join("")}</div>`
    : `<div class="empty">Aucune vente. Clique sur « Synchroniser » avec un onglet Vinted ouvert.</div>`;

  const stale = data.stock
    .map((i) => ({ ...i, age: core.daysSince(i.createdAt) }))
    .filter((i) => isFinite(i.age))
    .sort((a, b) => b.age - a.age || a.favourites - b.favourites)
    .slice(0, 6);
  $("stale").innerHTML = stale.length
    ? `<div class="list">${stale.map((i) => `<div class="li"><span class="t">${esc(i.title)}</span><span class="muted">${Math.floor(i.age)} j · ❤ ${i.favourites || 0}</span><b>${euro(i.price)}</b></div>`).join("")}</div><p class="muted small" style="margin-top:8px">Republie-les depuis le panneau ⚡ sur Vinted.</p>`
    : `<div class="empty">Pas encore de stock synchronisé.</div>`;
}

/* Barres groupées CA / marge — un seul axe (€), info-bulle au survol de chaque mois */
function drawChart(series) {
  const el = $("chart");
  const W = el.clientWidth || 900, H = el.clientHeight || 280;
  const m = { t: 12, r: 8, b: 26, l: 52 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const maxV = Math.max(10, ...series.map((d) => Math.max(d.revenue, d.margin)));
  const minV = Math.min(0, ...series.map((d) => d.margin));
  const step = niceStep((maxV - minV) / 4);
  const top = Math.ceil(maxV / step) * step, bottom = Math.floor(minV / step) * step;
  const y = (v) => m.t + ih - ((v - bottom) / (top - bottom)) * ih;
  const band = iw / series.length;
  const bw = Math.max(4, Math.min(22, band * 0.3));
  const gap = 2;

  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Chiffre d'affaires et marge par mois sur 12 mois">`;
  for (let v = bottom; v <= top + 1e-9; v += step) {
    svg += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`;
    svg += `<text class="axis" x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${euroShort(v)}</text>`;
  }
  svg += `<line class="baseline" x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}"/>`;
  series.forEach((d, i) => {
    const cx = m.l + band * i + band / 2;
    svg += bar(cx - bw - gap / 2, bw, y(0), y(d.revenue), "bar-1");
    svg += bar(cx + gap / 2, bw, y(0), y(d.margin), "bar-2");
    svg += `<text class="axis" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(d.label)}</text>`;
    svg += `<rect class="hit" data-i="${i}" x="${m.l + band * i}" y="${m.t}" width="${band}" height="${ih}"/>`;
  });
  svg += "</svg>";
  el.innerHTML = svg;

  const tip = $("tooltip");
  el.querySelectorAll(".hit").forEach((r) => {
    r.addEventListener("mousemove", (e) => {
      const d = series[Number(r.dataset.i)];
      tip.innerHTML = `<b>${esc(d.label)} ${d.key.slice(0, 4)}</b>
        <div class="tr"><span><i class="sw s1" style="margin:0"></i>CA</span><span>${euro(d.revenue)}</span></div>
        <div class="tr"><span><i class="sw s2" style="margin:0"></i>Marge</span><span>${euro(d.margin)}</span></div>
        <div class="tr"><span>Ventes</span><span>${d.count}</span></div>`;
      tip.classList.remove("hidden");
      const x = Math.min(window.innerWidth - tip.offsetWidth - 10, e.clientX + 14);
      tip.style.left = x + "px";
      tip.style.top = e.clientY - tip.offsetHeight - 10 + "px";
    });
    r.addEventListener("mouseleave", () => tip.classList.add("hidden"));
  });

  $("chartTable").innerHTML = `<table><tr><th>Mois</th><th class="num">CA</th><th class="num">Marge</th><th class="num">Ventes</th></tr>${series
    .map((d) => `<tr><td>${esc(d.label)} ${d.key.slice(0, 4)}</td><td class="num">${euro(d.revenue)}</td><td class="num">${euro(d.margin)}</td><td class="num">${d.count}</td></tr>`).join("")}</table>`;
}

/* Barre avec coins arrondis (4px) côté valeur, base droite sur la ligne zéro */
function bar(x, w, y0, y1, cls) {
  const h = Math.abs(y1 - y0);
  if (h < 0.5) return "";
  const r = Math.min(4, h, w / 2);
  if (y1 < y0) {
    return `<path class="${cls}" d="M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z"/>`;
  }
  return `<path class="${cls}" d="M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 - r} V${y0} Z"/>`;
}

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1))));
  for (const f of [1, 2, 2.5, 5, 10]) if (f * p >= raw) return f * p;
  return 10 * p;
}

/* ───────── Ventes ───────── */
function sortRows(rows, st, getters) {
  const g = getters[st.key];
  return rows.sort((a, b) => {
    const va = g(a), vb = g(b);
    return (va > vb ? 1 : va < vb ? -1 : 0) * st.dir;
  });
}

function header(table, cols, st) {
  return `<tr>${cols.map((c) => `<th ${c.sort ? `data-sort="${c.sort}"` : ""} class="${c.num ? "num" : ""}">${c.label}${st.key === c.sort ? (st.dir > 0 ? " ▲" : " ▼") : ""}</th>`).join("")}</tr>`;
}

function renderSales() {
  const [from, to] = periodRange();
  const q = $("salesSearch").value.trim().toLowerCase();
  const rows = data.sales.filter((s) => s.date >= from && s.date < to && (!q || s.title.toLowerCase().includes(q)));
  const k = core.computeKpis(rows);
  $("salesCount").textContent = `· ${rows.length} · CA ${euro(k.revenue)} · marge ${euro(k.margin)}`;
  const st = sortState.sales;
  sortRows(rows, st, {
    date: (s) => s.date, title: (s) => s.title.toLowerCase(), price: (s) => s.price,
    margin: (s) => core.saleMargin(s), status: (s) => s.status,
  });
  const cols = [
    { label: "", sort: null }, { label: "Date", sort: "date" }, { label: "Article", sort: "title" },
    { label: "Statut", sort: "status" }, { label: "Vente", sort: "price", num: true },
    { label: "Achat", num: true }, { label: "Frais", num: true }, { label: "Marge", sort: "margin", num: true },
    { label: "Note" }, { label: "" },
  ];
  const statusLabel = { completed: "terminée", cancelled: "annulée", pending: "en cours" };
  $("salesTable").innerHTML = header("sales", cols, st) + (rows.length ? rows.map((s) => {
    const mg = core.saleMargin(s);
    return `<tr data-id="${esc(s.id)}">
      <td>${s.thumb ? `<img src="${esc(s.thumb)}" alt="">` : ""}</td>
      <td>${dateFr(s.date)}</td>
      <td>${esc(s.title)}${s.manual ? ' <span class="pill">manuel</span>' : ""}</td>
      <td><span class="pill ${esc(s.status)}">${esc(statusLabel[s.status] || s.statusText || s.status)}</span></td>
      <td class="num">${euro(s.price)}</td>
      <td class="num"><input type="number" step="0.01" min="0" data-f="purchasePrice" value="${s.purchasePrice ?? ""}" placeholder="—"></td>
      <td class="num"><input type="number" step="0.01" min="0" data-f="extraCosts" value="${s.extraCosts ?? ""}" placeholder="0"></td>
      <td class="num ${s.purchasePrice == null ? "muted" : mg >= 0 ? "pos" : "neg"}">${s.purchasePrice == null ? "?" : euro(mg)}</td>
      <td><input class="note" data-f="note" value="${esc(s.note || "")}" placeholder="…"></td>
      <td>${s.manual ? `<button class="link" data-del="${esc(s.id)}" title="Supprimer">✕</button>` : ""}</td>
    </tr>`;
  }).join("") : `<tr><td colspan="10" class="empty">Aucune vente sur cette période.</td></tr>`);
}

$("salesTable").addEventListener("change", async (e) => {
  const input = e.target.closest("input[data-f]");
  if (!input) return;
  const id = input.closest("tr").dataset.id;
  const sale = data.sales.find((s) => String(s.id) === id);
  if (!sale) return;
  sale[input.dataset.f] = input.dataset.f === "note" ? input.value : numOrNull(input.value);
  await store.set("sales", data.sales);
  renderSales();
});
$("salesTable").addEventListener("click", async (e) => {
  const th = e.target.closest("th[data-sort]");
  if (th) return toggleSort("sales", th.dataset.sort);
  const del = e.target.closest("[data-del]");
  if (del && confirm("Supprimer cette vente manuelle ?")) {
    data.sales = data.sales.filter((s) => String(s.id) !== del.dataset.del);
    await store.set("sales", data.sales);
    renderSales();
  }
});

function toggleSort(table, key) {
  const st = sortState[table];
  st.dir = st.key === key ? -st.dir : -1;
  st.key = key;
  render();
}

$("addSaleBtn").onclick = () => {
  const f = $("addSaleForm");
  f.classList.toggle("hidden");
  f.date.value = new Date().toISOString().slice(0, 10);
};
$("addSaleForm").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target;
  data.sales.unshift({
    id: "m-" + Date.now(), manual: true, status: "completed",
    date: new Date(f.date.value + "T12:00:00").getTime(),
    title: f.title.value.trim(), price: Number(f.price.value), currency: "EUR",
    purchasePrice: numOrNull(f.purchasePrice.value), extraCosts: numOrNull(f.extraCosts.value),
  });
  data.sales.sort((a, b) => b.date - a.date);
  await store.set("sales", data.sales);
  f.reset();
  f.classList.add("hidden");
  renderSales();
};

$("exportSales").onclick = () => {
  const [from, to] = periodRange();
  const rows = data.sales.filter((s) => s.date >= from && s.date < to);
  download("ventes.csv", core.toCsv(rows, [
    { label: "Date", get: (s) => new Date(s.date).toISOString().slice(0, 10) },
    { label: "Article", get: (s) => s.title },
    { label: "Statut", get: (s) => s.status },
    { label: "Prix de vente", get: (s) => fr(s.price) },
    { label: "Prix d'achat", get: (s) => fr(s.purchasePrice) },
    { label: "Frais", get: (s) => fr(s.extraCosts) },
    { label: "Marge", get: (s) => fr(core.saleMargin(s)) },
    { label: "Note", get: (s) => s.note || "" },
  ]));
};
const fr = (v) => (v === null || v === undefined || v === "" ? "" : String(v).replace(".", ","));

/* ───────── Stock ───────── */
function renderStock() {
  const q = $("stockSearch").value.trim().toLowerCase();
  const rows = data.stock
    .map((i) => ({ ...i, age: core.daysSince(i.createdAt), cost: data.stockCosts[i.id] ? data.stockCosts[i.id].cost : null }))
    .filter((i) => !q || i.title.toLowerCase().includes(q));
  const value = data.stock.reduce((a, i) => a + Number(i.price || 0), 0);
  const costs = Object.values(data.stockCosts).filter((c) => data.stock.some((i) => String(i.id) === String(c.id)));
  const invested = costs.reduce((a, c) => a + Number(c.cost || 0), 0);
  const ages = rows.map((i) => i.age).filter(isFinite);
  $("stockKpis").innerHTML = [
    tile("Articles en ligne", String(data.stock.length)),
    tile("Valeur affichée", euro(value)),
    tile("Investi (prix d'achat saisis)", euro(invested), `${costs.length}/${data.stock.length} renseignés`),
    tile("Âge moyen", ages.length ? Math.round(ages.reduce((a, b) => a + b, 0) / ages.length) + " j" : "—"),
  ].join("");
  const st = sortState.stock;
  sortRows(rows, st, {
    title: (i) => i.title.toLowerCase(), price: (i) => i.price, age: (i) => (isFinite(i.age) ? i.age : -1),
    fav: (i) => i.favourites || 0, views: (i) => i.views || 0,
    potential: (i) => (i.cost == null ? -Infinity : i.price - i.cost),
  });
  const cols = [
    { label: "" }, { label: "Article", sort: "title" }, { label: "Prix", sort: "price", num: true },
    { label: "Prix d'achat", num: true }, { label: "Marge potentielle", sort: "potential", num: true },
    { label: "En ligne", sort: "age", num: true }, { label: "Favoris", sort: "fav", num: true }, { label: "Vues", sort: "views", num: true },
  ];
  $("stockTable").innerHTML = header("stock", cols, st) + (rows.length ? rows.map((i) => `<tr data-id="${esc(i.id)}">
      <td>${i.thumb ? `<img src="${esc(i.thumb)}" alt="">` : ""}</td>
      <td>${esc(i.title)}</td>
      <td class="num">${euro(i.price)}</td>
      <td class="num"><input type="number" step="0.01" min="0" data-cost value="${i.cost ?? ""}" placeholder="—"></td>
      <td class="num ${i.cost == null ? "muted" : i.price - i.cost >= 0 ? "pos" : "neg"}">${i.cost == null ? "?" : euro(i.price - i.cost)}</td>
      <td class="num">${isFinite(i.age) ? Math.floor(i.age) + " j" : "—"}</td>
      <td class="num">${i.favourites || 0}</td>
      <td class="num">${i.views || 0}</td>
    </tr>`).join("") : `<tr><td colspan="8" class="empty">Pas encore de stock : synchronise avec un onglet Vinted ouvert.</td></tr>`);
}

$("stockTable").addEventListener("change", async (e) => {
  const input = e.target.closest("input[data-cost]");
  if (!input) return;
  const id = input.closest("tr").dataset.id;
  const item = data.stock.find((i) => String(i.id) === id);
  const cost = numOrNull(input.value);
  if (cost === null) delete data.stockCosts[id];
  else data.stockCosts[id] = { id, cost, title: item ? item.title : "" };
  await store.set("stockCosts", data.stockCosts);
  renderStock();
});
$("stockTable").addEventListener("click", (e) => {
  const th = e.target.closest("th[data-sort]");
  if (th) toggleSort("stock", th.dataset.sort);
});

$("exportStock").onclick = () => download("stock.csv", core.toCsv(data.stock, [
  { label: "Article", get: (i) => i.title },
  { label: "Prix", get: (i) => fr(i.price) },
  { label: "Prix d'achat", get: (i) => fr(data.stockCosts[i.id] ? data.stockCosts[i.id].cost : "") },
  { label: "Jours en ligne", get: (i) => (isFinite(core.daysSince(i.createdAt)) ? Math.floor(core.daysSince(i.createdAt)) : "") },
  { label: "Favoris", get: (i) => i.favourites || 0 },
  { label: "Vues", get: (i) => i.views || 0 },
]));

/* ───────── Activité ───────── */
function renderActivity() {
  const days = [];
  for (let i = 0; i < 30; i++) {
    const d = new Date(Date.now() - i * 86400000);
    const key = core.todayKey(d);
    days.push({ key, d, ...{ republish: 0, favMessage: 0, offer: 0, aiReply: 0, postSale: 0 }, ...(data.stats[key] || {}) });
  }
  const sum = (arr, k) => arr.reduce((a, d) => a + (d[k] || 0), 0);
  const w = days.slice(0, 7);
  $("activityKpis").innerHTML = [
    tile("Republications", String(sum(days, "republish")), `${sum(w, "republish")} cette semaine`),
    tile("Messages aux favoris", String(sum(days, "favMessage")), `${sum(w, "favMessage")} cette semaine`),
    tile("Offres envoyées", String(sum(days, "offer")), `${sum(w, "offer")} cette semaine`),
    tile("Réponses IA", String(sum(days, "aiReply")), `${sum(w, "aiReply")} cette semaine`),
    tile("Messages après vente", String(sum(days, "postSale")), `${sum(w, "postSale")} cette semaine`),
  ].join("");
  const active = days.filter((d) => d.republish || d.favMessage || d.offer || d.aiReply || d.postSale);
  $("activityTable").innerHTML = `<tr><th>Jour</th><th class="num">Republications</th><th class="num">Messages</th><th class="num">Offres</th><th class="num">Réponses IA</th><th class="num">Après-vente</th></tr>` +
    (active.length ? active.map((d) => `<tr><td>${d.d.toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "short" })}</td><td class="num">${d.republish}</td><td class="num">${d.favMessage}</td><td class="num">${d.offer}</td><td class="num">${d.aiReply}</td><td class="num">${d.postSale}</td></tr>`).join("")
      : `<tr><td colspan="6" class="empty">Aucune activité sur 30 jours.</td></tr>`);
  $("logs").innerHTML = data.logs.length
    ? data.logs.map((l) => `<div class="log ${esc(l.level)}"><time>${new Date(l.t).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</time>${esc(l.text)}</div>`).join("")
    : `<div class="empty">Journal vide.</div>`;
}

/* ───────── Divers ───────── */
function download(name, csv) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" })), download: name });
  a.click();
}

function banner(text, ok) {
  const b = $("banner");
  b.textContent = text;
  b.className = "banner" + (ok ? " ok" : "");
  clearTimeout(banner.t);
  banner.t = setTimeout(() => b.classList.add("hidden"), 6000);
}

$("syncBtn").onclick = async () => {
  const btn = $("syncBtn");
  btn.disabled = true;
  btn.textContent = "Synchro…";
  try {
    const r = await chrome.runtime.sendMessage({ type: "vp:syncSales" });
    if (r && r.ok) banner(`Synchronisé : ${r.total} ventes (${r.added} nouvelle(s)), ${r.stock} articles en ligne.`, true);
    else banner((r && r.error) || "Synchro impossible.");
  } finally {
    btn.disabled = false;
    btn.textContent = "Synchroniser";
  }
};

document.querySelectorAll("#nav button").forEach((b) => (b.onclick = () => { view = b.dataset.view; render(); }));
$("period").onchange = render;
$("salesSearch").oninput = renderSales;
$("stockSearch").oninput = renderStock;
window.addEventListener("resize", () => view === "overview" && renderOverview());
chrome.storage.onChanged.addListener((changes) => {
  // Recharge si la synchro (ou une automatisation) a modifié les données, sans écraser une saisie en cours
  if (["sales", "stock", "stats", "logs", "lastSync"].some((k) => k in changes) && !document.activeElement.matches("input")) load();
});

load();
