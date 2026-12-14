// ==UserScript==
// @name         VintPilot — Automatisation Vinted
// @namespace    vintpilot
// @version      0.2.0
// @description  Republication en masse, messages aux favoris, contre-offres automatiques et modèles de réponse, depuis un panneau intégré à Vinted.
// @match        https://www.vinted.fr/*
// @match        https://www.vinted.be/*
// @match        https://www.vinted.es/*
// @match        https://www.vinted.it/*
// @match        https://www.vinted.de/*
// @match        https://www.vinted.nl/*
// @match        https://www.vinted.co.uk/*
// @run-at       document-idle
// @noframes
// @grant        none
// @inject-into  content
// @updateURL    https://raw.githubusercontent.com/louisadtpro/tradepilot-bot/claude/loving-hopper-gsespc/vinted-tool/dist/vintpilot.user.js
// @downloadURL  https://raw.githubusercontent.com/louisadtpro/tradepilot-bot/claude/loving-hopper-gsespc/vinted-tool/dist/vintpilot.user.js
// ==/UserScript==
// Fichier généré par tools/build-userscript.js — ne pas modifier à la main.

(function () {
"use strict";
if (window.top !== window || window.__vintpilotLoaded) return;
window.__vintpilotLoaded = true;

/*
 * VintPilot — version userscript (iPad / Safari via l'app « Userscripts »).
 * Remplace les API d'extension Chrome par des équivalents de page :
 *   chrome.storage.local → localStorage de vinted.fr
 *   chrome.runtime messages → bus d'événements interne
 * Ce fichier est inséré en tête du script généré (tools/build-userscript.js).
 */
const VP_PREFIX = "vintpilot:";
const vpStorageListeners = new Set();
const vpBus = new Set();

function vpRead(k) {
  const raw = localStorage.getItem(VP_PREFIX + k);
  if (raw === null) return undefined;
  try { return JSON.parse(raw); } catch (_) { return undefined; }
}

function vpNotify(changes) {
  vpStorageListeners.forEach((f) => { try { f(changes, "local"); } catch (e) { console.error(e); } });
}

// Les autres onglets Vinted voient aussi les changements
window.addEventListener("storage", (e) => {
  if (!e.key || !e.key.startsWith(VP_PREFIX)) return;
  const k = e.key.slice(VP_PREFIX.length);
  const parse = (v) => { try { return v === null ? undefined : JSON.parse(v); } catch (_) { return undefined; } };
  vpNotify({ [k]: { oldValue: parse(e.oldValue), newValue: parse(e.newValue) } });
});

const chrome = {
  storage: {
    local: {
      async get(keys) {
        const list = typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys || {});
        const out = {};
        for (const k of list) {
          const v = vpRead(k);
          if (v !== undefined) out[k] = v;
        }
        return out;
      },
      async set(obj) {
        const changes = {};
        for (const [k, v] of Object.entries(obj)) {
          const old = vpRead(k);
          try {
            localStorage.setItem(VP_PREFIX + k, JSON.stringify(v));
          } catch (e) {
            console.error("VintPilot : stockage plein", e);
            throw e;
          }
          changes[k] = { oldValue: old, newValue: v };
        }
        vpNotify(changes);
      },
    },
    onChanged: {
      addListener: (f) => vpStorageListeners.add(f),
      removeListener: (f) => vpStorageListeners.delete(f),
    },
  },
  runtime: {
    getURL: (p) => p,
    onMessage: { addListener: (f) => vpBus.add(f) },
    /** Même contrat que chrome.runtime.sendMessage : renvoie une promesse avec la réponse */
    sendMessage(msg) {
      return new Promise((resolve) => {
        let async = false, done = false;
        const reply = (r) => { if (!done) { done = true; resolve(r); } };
        for (const f of vpBus) {
          try { if (f(msg, {}, reply) === true) async = true; } catch (e) { console.error(e); }
        }
        if (!async && !done) resolve(undefined);
      });
    },
    openOptionsPage: () => chrome.runtime.sendMessage({ type: "vp:openOptions" }),
  },
};

globalThis.VP = globalThis.VP || {};
/** Applique une feuille de style dans un shadow root (constructable stylesheet si possible, pour passer la CSP) */
globalThis.VP.adoptCss = function (shadow, cssText) {
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(cssText);
    shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
  } catch (_) {
    const st = document.createElement("style");
    st.textContent = cssText;
    shadow.appendChild(st);
  }
};


globalThis.VP.panelCss = ":host { all: initial; }\n* { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif; }\n\n.fab, .btn, .tab, .icon, .tpl, .item { -webkit-tap-highlight-color: transparent; }\n.fab {\n  position: fixed; right: 20px; bottom: 20px; z-index: 2147483646;\n  width: 52px; height: 52px; border-radius: 50%; border: none; cursor: pointer;\n  background: #0b7a75; color: #fff; font-size: 24px; box-shadow: 0 6px 20px rgba(0,0,0,.25);\n}\n.fab:hover { background: #09625e; }\n\n.panel {\n  position: fixed; right: 20px; bottom: 84px; z-index: 2147483647;\n  width: min(400px, calc(100vw - 24px)); max-height: calc(100vh - 110px); display: flex; flex-direction: column;\n  background: #fff; color: #1d2329; border-radius: 14px; overflow: hidden;\n  box-shadow: 0 12px 40px rgba(0,0,0,.22); font-size: 13px;\n}\n.panel.hidden { display: none; }\n.head { display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; background: #0b7a75; color: #fff; font-size: 15px; }\n.icon { background: none; border: none; color: inherit; cursor: pointer; font-size: 15px; padding: 4px 6px; }\n.head-actions { display: flex; gap: 2px; }\n.tabs { display: flex; border-bottom: 1px solid #e6e9ec; overflow-x: auto; }\n.tab { flex: 1; padding: 9px 4px; background: none; border: none; border-bottom: 2px solid transparent; cursor: pointer; font-size: 12px; white-space: nowrap; color: #4b5560; }\n.tab.active { border-bottom-color: #0b7a75; color: #0b7a75; font-weight: 600; }\n.status { display: flex; justify-content: space-between; align-items: center; padding: 6px 14px; background: #f3f6f7; font-size: 12px; color: #4b5560; }\n.status.running { background: #fff6e0; color: #7a5300; }\n.body { padding: 12px 14px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }\n\n.muted { color: #6b7680; margin: 0; }\n.hint { background: #eef7f6; padding: 8px; border-radius: 8px; margin: 0; }\n.err { color: #b42318; }\n.row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }\n\n.btn { border: 1px solid #cfd6db; background: #fff; border-radius: 8px; padding: 8px 12px; cursor: pointer; font-size: 13px; }\n.btn.small { padding: 4px 9px; font-size: 12px; }\n.btn.primary { background: #0b7a75; color: #fff; border-color: #0b7a75; font-weight: 600; }\n.btn.danger { background: #b42318; color: #fff; border-color: #b42318; }\n.btn:disabled { opacity: .5; cursor: not-allowed; }\n\n.items { max-height: 280px; overflow-y: auto; border: 1px solid #e6e9ec; border-radius: 8px; }\n.item { display: grid; grid-template-columns: 18px 40px 1fr; grid-template-rows: auto auto; column-gap: 8px; padding: 6px 8px; border-bottom: 1px solid #f0f2f4; cursor: pointer; align-items: center; }\n.item:last-child { border-bottom: none; }\n.item.fresh { opacity: .6; }\n.item input { grid-row: span 2; }\n.item img, .item .noimg { grid-row: span 2; width: 40px; height: 40px; object-fit: cover; border-radius: 6px; background: #eef0f2; }\n.it-title { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.it-meta { font-size: 11px; color: #6b7680; }\n\n.settings { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; align-items: end; }\n.field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #4b5560; }\n.field input, .field textarea { border: 1px solid #cfd6db; border-radius: 6px; padding: 6px; font-size: 13px; width: 100%; }\n.field textarea { resize: vertical; }\n.check { display: flex; gap: 6px; align-items: center; font-size: 12px; }\n\n.tpl { display: flex; flex-direction: column; gap: 2px; text-align: left; border: 1px solid #e6e9ec; background: #fafbfc; border-radius: 8px; padding: 8px; cursor: pointer; }\n.tpl:hover { border-color: #0b7a75; }\n.tpl span { color: #4b5560; font-size: 12px; }\n\n.quotas { display: flex; gap: 8px; }\n.quota { flex: 1; background: #f3f6f7; border-radius: 8px; padding: 8px; text-align: center; display: flex; flex-direction: column; }\n.quota b { font-size: 16px; color: #0b7a75; }\n.quota small { color: #6b7680; }\n.logs { max-height: 260px; overflow-y: auto; font-size: 12px; display: flex; flex-direction: column; gap: 3px; }\n.log { padding: 4px 6px; border-radius: 5px; background: #f6f8f9; }\n.log time { color: #8a949c; margin-right: 6px; }\n.log.ok { background: #ecf8f1; }\n.log.error { background: #fdecea; color: #8a1c12; }\n.log.warn { background: #fff6e0; }\n\n.toast { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); z-index: 2147483647; background: #1d2329; color: #fff; padding: 8px 14px; border-radius: 8px; font-size: 13px; }\n";

/*
 * VintPilot — logique pure (sans navigateur), testable sous Node.
 * Chargé comme script classique : expose globalThis.VP.core
 */
(function (root) {
  const DEFAULT_SETTINGS = {
    // Délais aléatoires entre deux actions (secondes) — imite un humain
    minDelaySec: 25,
    maxDelaySec: 75,
    // Republication
    republish: {
      deleteOld: true,          // supprimer l'ancienne annonce après republication
      priceChangePct: 0,        // ex. -5 pour baisser le prix de 5 % à chaque repub
      minDaysOnline: 7,         // ne propose que les articles en ligne depuis au moins N jours
    },
    // Messages automatiques aux favoris
    favorites: {
      enabled: false,
      pollMinutes: 10,
      sendOffer: false,
      offerDiscountPct: 10,     // remise proposée aux personnes qui ont mis en favori
      template: "Bonjour {username} 👋 Merci pour le ❤️ sur « {title} » ! Si tu as une question, n'hésite pas. Je peux te faire un petit prix si tu prends plusieurs articles 😊",
    },
    // Offres reçues
    offers: {
      enabled: false,
      autoAcceptPct: 90,        // accepte si offre >= 90 % du prix
      counterPct: 85,           // sinon contre-offre à 85 % du prix…
      minAcceptPct: 60,         // …et refuse sous ce seuil (pas de contre-offre)
    },
    templates: [
      { name: "Toujours dispo", body: "Oui, toujours disponible ! Envoi rapide sous 24-48h 📦" },
      { name: "Lot", body: "Avec plaisir ! Ajoute les articles à un lot et je t'applique la réduction automatiquement 😊" },
      { name: "Mesures", body: "Je te prends les mesures et je reviens vers toi rapidement 📏" },
      { name: "Merci", body: "Merci pour ton achat {username} ! Le colis part dès que possible 🙏" },
    ],
  };

  function deepMerge(base, extra) {
    if (Array.isArray(base)) return Array.isArray(extra) ? extra : base;
    if (typeof base !== "object" || base === null) return extra === undefined ? base : extra;
    const out = { ...base };
    for (const k of Object.keys(extra || {})) {
      out[k] = k in base ? deepMerge(base[k], extra[k]) : extra[k];
    }
    return out;
  }

  /** Remplace {username}, {title}, {price}… dans un modèle. Les variables inconnues restent telles quelles. */
  function renderTemplate(tpl, vars) {
    return String(tpl).replace(/\{(\w+)\}/g, (m, k) =>
      vars && vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m
    );
  }

  function randomDelayMs(settings, rand = Math.random) {
    const min = Math.max(1, Number(settings.minDelaySec) || 1);
    const max = Math.max(min, Number(settings.maxDelaySec) || min);
    return Math.round((min + rand() * (max - min)) * 1000);
  }

  function roundPrice(v) {
    // Vinted accepte 2 décimales ; on arrondit à 0,10 € pour des prix « propres »
    return Math.max(1, Math.round(v * 10) / 10);
  }

  function applyPriceChange(price, pct) {
    const p = Number(price);
    if (!pct) return roundPrice(p);
    return roundPrice(p * (1 + Number(pct) / 100));
  }

  /**
   * Décide quoi faire d'une offre reçue.
   * @returns {{action:'accept'|'counter'|'decline'|'ignore', price?:number}}
   */
  function decideOffer(listPrice, offerPrice, rules) {
    const list = Number(listPrice), offer = Number(offerPrice);
    if (!(list > 0) || !(offer > 0)) return { action: "ignore" };
    const ratio = (offer / list) * 100;
    if (ratio >= rules.autoAcceptPct) return { action: "accept", price: offer };
    if (ratio < rules.minAcceptPct) return { action: "decline" };
    const counter = roundPrice((list * rules.counterPct) / 100);
    if (counter <= offer) return { action: "accept", price: offer };
    return { action: "counter", price: counter };
  }

  function todayKey(d = new Date()) {
    return d.toISOString().slice(0, 10);
  }

  /** Compteurs d'activité par jour (statistiques, aucune limite) : { "2026-12-14": { republish: 3 } } */
  function bumpStats(stats, kind, now = new Date(), n = 1) {
    const day = todayKey(now);
    const out = { ...(stats || {}) };
    out[day] = { ...(out[day] || {}), [kind]: ((out[day] || {})[kind] || 0) + n };
    const days = Object.keys(out).sort();
    for (const d of days.slice(0, Math.max(0, days.length - 400))) delete out[d];
    return out;
  }

  /* ───────── Comptabilité ───────── */

  function saleMargin(s) {
    return round2(Number(s.price || 0) - Number(s.purchasePrice || 0) - Number(s.extraCosts || 0));
  }
  function round2(v) {
    return Math.round(v * 100) / 100;
  }

  const hasCost = (s) => s.purchasePrice !== null && s.purchasePrice !== undefined && s.purchasePrice !== "";

  /**
   * Indicateurs sur une liste de ventes, filtrée sur [from, to[ (ms) si fournis.
   * La marge n'est calculée que sur les ventes dont le prix d'achat est connu
   * (sinon elle serait égale au CA et donc trompeuse) ; missingCost compte les autres.
   */
  function computeKpis(sales, from = -Infinity, to = Infinity) {
    const list = (sales || []).filter((s) => s.date >= from && s.date < to && s.status !== "cancelled");
    const known = list.filter(hasCost);
    const revenue = round2(list.reduce((a, s) => a + Number(s.price || 0), 0));
    const knownRevenue = known.reduce((a, s) => a + Number(s.price || 0), 0);
    const costs = round2(known.reduce((a, s) => a + Number(s.purchasePrice || 0) + Number(s.extraCosts || 0), 0));
    const margin = round2(knownRevenue - costs);
    return {
      count: list.length,
      revenue,
      costs,
      margin,
      avgBasket: list.length ? round2(revenue / list.length) : 0,
      marginRate: knownRevenue ? Math.round((margin / knownRevenue) * 100) : 0,
      missingCost: list.length - known.length,
    };
  }

  /** CA et marge par mois sur les `months` derniers mois : [{key:"2026-12", label, revenue, margin, count}] */
  function monthlySeries(sales, months = 12, now = new Date()) {
    const out = [];
    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const from = d.getTime();
      const to = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
      const k = computeKpis(sales, from, to);
      out.push({
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
        label: d.toLocaleDateString("fr-FR", { month: "short" }),
        revenue: k.revenue, margin: k.margin, count: k.count,
      });
    }
    return out;
  }

  /** Fusionne des ventes synchronisées avec les existantes sans écraser prix d'achat / frais / notes saisis */
  function mergeSales(existing, incoming) {
    const byId = new Map((existing || []).map((s) => [String(s.id), s]));
    let added = 0;
    for (const s of incoming || []) {
      const prev = byId.get(String(s.id));
      if (prev) {
        byId.set(String(s.id), { ...s, purchasePrice: prev.purchasePrice, extraCosts: prev.extraCosts, note: prev.note, manual: prev.manual });
      } else {
        byId.set(String(s.id), s);
        added++;
      }
    }
    return { sales: [...byId.values()].sort((a, b) => b.date - a.date), added };
  }

  function toCsv(rows, columns) {
    const esc = (v) => `"${String(v === null || v === undefined ? "" : v).replace(/"/g, '""')}"`;
    return [columns.map((c) => esc(c.label)).join(";"), ...rows.map((r) => columns.map((c) => esc(c.get(r))).join(";"))].join("\n");
  }

  function daysSince(ts, now = Date.now()) {
    if (!ts) return Infinity;
    const ms = typeof ts === "number" ? (ts < 1e12 ? ts * 1000 : ts) : Date.parse(ts);
    return (now - ms) / 86400000;
  }

  const api = { DEFAULT_SETTINGS, deepMerge, renderTemplate, randomDelayMs, applyPriceChange, roundPrice, decideOffer, todayKey, bumpStats, daysSince, saleMargin, computeKpis, monthlySeries, mergeSales, toCsv };
  root.VP = root.VP || {};
  root.VP.core = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

/* VintPilot — stockage chrome.storage.local (réglages, statistiques, journal, ventes, déjà-traités) */
(function (root) {
  const { DEFAULT_SETTINGS, deepMerge, bumpStats, todayKey } = root.VP.core;
  const area = chrome.storage.local;

  async function get(key, fallback) {
    const r = await area.get(key);
    return r[key] === undefined ? fallback : r[key];
  }
  const set = (key, value) => area.set({ [key]: value });

  async function getSettings() {
    return deepMerge(DEFAULT_SETTINGS, await get("settings", {}));
  }
  async function saveSettings(patch) {
    const merged = deepMerge(await getSettings(), patch);
    await set("settings", merged);
    return merged;
  }

  /** Compte une action dans les statistiques (aucune limite) */
  async function count(kind, n = 1) {
    await set("stats", bumpStats(await get("stats", {}), kind, new Date(), n));
  }
  async function today() {
    const stats = await get("stats", {});
    return { republish: 0, favMessage: 0, offer: 0, ...(stats[todayKey()] || {}) };
  }

  async function log(level, text) {
    const logs = await get("logs", []);
    logs.unshift({ t: Date.now(), level, text });
    await set("logs", logs.slice(0, 200));
  }

  /** Ensembles d'identifiants déjà traités (favoris notifiés, offres répondues) — bornés à 5000 */
  async function seen(name, id) {
    return (await get("seen_" + name, [])).includes(String(id));
  }
  async function markSeen(name, id) {
    const list = await get("seen_" + name, []);
    list.push(String(id));
    await set("seen_" + name, list.slice(-5000));
  }

  root.VP.store = { get, set, getSettings, saveSettings, count, today, log, seen, markSeen };
})(globalThis);

/*
 * VintPilot — client de l'API web interne de Vinted.
 *
 * Les requêtes partent du content script, sur le domaine Vinted ouvert :
 * elles utilisent donc la session (cookies) de l'utilisateur connecté.
 *
 * ⚠️ Cette API n'est pas publique et Vinted la modifie régulièrement.
 * Tous les chemins sont regroupés dans ENDPOINTS : si une action casse,
 * ouvre l'onglet Réseau (F12) sur vinted.fr, refais l'action à la main
 * et corrige le chemin ou le corps de requête ici.
 */
(function (root) {
  const ENDPOINTS = {
    wardrobe: (uid, page) => `/api/v2/wardrobe/${uid}/items?page=${page}&per_page=96&order=newest_first`,
    wardrobeLegacy: (uid, page) => `/api/v2/users/${uid}/items?page=${page}&per_page=96&order=newest_first`,
    itemUpload: (id) => `/api/v2/item_upload/items/${id}`,
    createItem: () => `/api/v2/item_upload/items`,
    deleteItem: (id) => `/api/v2/items/${id}/delete`,
    uploadPhoto: () => `/api/v2/photos`,
    notifications: (page) => `/api/v2/notifications?page=${page}&per_page=30`,
    createConversation: () => `/api/v2/conversations`,
    conversation: (id) => `/api/v2/conversations/${id}`,
    reply: (id) => `/api/v2/conversations/${id}/replies`,
    inbox: (page) => `/api/v2/inbox?page=${page}&per_page=20`,
    sendOffer: (tid) => `/api/v2/transactions/${tid}/offers`,
    acceptOfferRequest: (tid, oid) => `/api/v2/transactions/${tid}/offer_requests/${oid}/accept`,
    rejectOfferRequest: (tid, oid) => `/api/v2/transactions/${tid}/offer_requests/${oid}/reject`,
    soldOrders: (page) => `/api/v2/my_orders?type=sold&status=all&per_page=50&page=${page}`,
  };
  // Types de notification « article ajouté en favori » (à ajuster si Vinted change)
  const FAVORITE_ENTRY_TYPES = [20];
  const FAVORITE_TEXT = /favori|favourite|favorite|❤|gefällt|preferit|favoriet/i;

  function readCookie(name) {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : null;
  }

  function pageText() {
    return Array.from(document.scripts).map((s) => s.textContent || "").join("\n");
  }

  function csrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    if (meta && meta.content) return meta.content;
    const m = pageText().match(/CSRF_TOKEN\\?"\s*:\s*\\?"([\w-]+)/);
    return m ? m[1] : null;
  }

  let cachedUserId = null;
  async function currentUserId() {
    if (cachedUserId) return cachedUserId;
    const manual = await root.VP.store.get("manualUserId", null);
    if (manual) return (cachedUserId = String(manual));
    const txt = pageText();
    const patterns = [
      /current_?[uU]ser\\?"\s*:\s*\{\s*\\?"id\\?"\s*:\s*(\d+)/,
      /\\?"userId\\?"\s*:\s*\\?"?(\d+)/,
      /\\?"user_id\\?"\s*:\s*(\d+)/,
    ];
    for (const p of patterns) {
      const m = txt.match(p);
      if (m) return (cachedUserId = m[1]);
    }
    // Dernier recours : lien « Mon profil » dans l'en-tête
    const a = document.querySelector('a[href*="/member/"]');
    const m = a && a.getAttribute("href").match(/\/member\/(\d+)/);
    if (m) return (cachedUserId = m[1]);
    throw new Error("Impossible de détecter ton identifiant Vinted. Renseigne-le dans les options (le nombre dans l'URL de ton profil).");
  }

  async function call(method, path, body, isForm) {
    const headers = { Accept: "application/json, text/plain, */*" };
    const csrf = csrfToken();
    if (csrf) headers["X-CSRF-Token"] = csrf;
    const anon = readCookie("anon_id");
    if (anon) headers["X-Anon-Id"] = anon;
    if (body && !isForm) headers["Content-Type"] = "application/json";
    const res = await fetch(path, {
      method,
      headers,
      credentials: "include",
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (_) { data = { raw: text.slice(0, 300) }; }
    if (!res.ok) {
      const msg = (data && (data.message || data.error || (data.errors && JSON.stringify(data.errors)))) || res.statusText;
      const err = new Error(`${method} ${path} → ${res.status} ${msg}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /* ───────── Dressing ───────── */

  async function listMyItems() {
    const uid = await currentUserId();
    const out = [];
    let useLegacy = false;
    for (let page = 1; page <= 30; page++) {
      let data;
      try {
        data = await call("GET", (useLegacy ? ENDPOINTS.wardrobeLegacy : ENDPOINTS.wardrobe)(uid, page));
      } catch (e) {
        if (page === 1 && !useLegacy && e.status === 404) { useLegacy = true; page--; continue; }
        throw e;
      }
      const items = (data && data.items) || [];
      out.push(...items);
      const pag = data && data.pagination;
      if (!items.length || (pag && page >= pag.total_pages)) break;
    }
    return out.map(normalizeItem).filter((i) => !i.isSold && !i.isDraft);
  }

  function normalizeItem(it) {
    const priceObj = it.price && typeof it.price === "object" ? it.price : null;
    const photo = (it.photos && it.photos[0]) || it.photo || {};
    return {
      id: it.id,
      title: it.title,
      price: priceObj ? Number(priceObj.amount) : Number(it.price || it.price_numeric),
      currency: (priceObj && priceObj.currency_code) || it.currency || "EUR",
      thumb: photo.url || (photo.thumbnails && photo.thumbnails[0] && photo.thumbnails[0].url) || "",
      favourites: it.favourite_count || 0,
      views: it.view_count || 0,
      createdAt: it.created_at_ts || it.created_at || (photo.high_resolution && photo.high_resolution.timestamp) || null,
      isSold: !!(it.is_closed || it.is_sold || it.status === "sold"),
      isDraft: !!it.is_draft,
      isHidden: !!it.is_hidden,
    };
  }

  /* ───────── Republication ───────── */

  function uuid() {
    return crypto.randomUUID();
  }

  async function reuploadPhoto(url, tempUuid) {
    const blob = await (await fetch(url, { credentials: "omit" })).blob();
    const fd = new FormData();
    fd.append("photo[type]", "item");
    fd.append("photo[temp_uuid]", tempUuid);
    fd.append("photo[file]", blob, "photo.jpg");
    const data = await call("POST", ENDPOINTS.uploadPhoto(), fd, true);
    return data.id || (data.photo && data.photo.id);
  }

  /**
   * Republie une annonce : copie ses données, réimporte les photos (nouvelles empreintes),
   * crée une nouvelle annonce puis supprime l'ancienne si demandé.
   */
  async function republishItem(itemId, { priceChangePct = 0, deleteOld = true } = {}) {
    const { core } = root.VP;
    const src = (await call("GET", ENDPOINTS.itemUpload(itemId))).item;
    if (!src) throw new Error("Annonce introuvable");

    const tempUuid = uuid();
    const photos = (src.photos || []).slice(0, 20);
    const assigned = [];
    for (const p of photos) {
      const url = p.full_size_url || p.url;
      const id = await reuploadPhoto(url, tempUuid);
      assigned.push({ id, orientation: p.orientation || 0 });
    }

    const basePrice = src.price && typeof src.price === "object" ? src.price.amount : src.price;
    const price = core.applyPriceChange(basePrice, priceChangePct);

    const item = {
      id: null,
      currency: src.currency || (src.price && src.price.currency_code) || "EUR",
      temp_uuid: tempUuid,
      title: src.title,
      description: src.description,
      brand_id: src.brand_id || (src.brand_dto && src.brand_dto.id) || null,
      brand: src.brand || (src.brand_dto && src.brand_dto.title) || null,
      size_id: src.size_id || null,
      catalog_id: src.catalog_id,
      isbn: src.isbn || null,
      is_unisex: src.is_unisex || false,
      status_id: src.status_id,
      video_game_rating_id: src.video_game_rating_id || null,
      price,
      package_size_id: src.package_size_id,
      shipment_prices: src.shipment_prices || { domestic: null, international: null },
      color_ids: [src.color1_id, src.color2_id].filter(Boolean),
      assigned_photos: assigned,
      measurement_length: src.measurement_length || null,
      measurement_width: src.measurement_width || null,
      item_attributes: src.item_attributes || [],
      manufacturer: src.manufacturer || null,
      manufacturer_labelling: src.manufacturer_labelling || null,
    };

    const created = await call("POST", ENDPOINTS.createItem(), {
      item,
      feedback_id: null,
      push_up: false,
      parcel: null,
      upload_session_id: tempUuid,
    });
    const newId = (created.item && created.item.id) || created.id;
    if (!newId) throw new Error("Création refusée par Vinted (aucun id renvoyé)");

    if (deleteOld) await call("POST", ENDPOINTS.deleteItem(itemId));
    return { newId, price };
  }

  /* ───────── Favoris ───────── */

  async function recentFavorites() {
    const data = await call("GET", ENDPOINTS.notifications(1));
    const list = (data && data.notifications) || [];
    return list
      .filter((n) => FAVORITE_ENTRY_TYPES.includes(n.entry_type) || FAVORITE_TEXT.test(n.body || ""))
      .map((n) => {
        const itemMatch = (n.link || "").match(/items\/(\d+)/);
        const userMatch = (n.link || "").match(/(?:member|user)[s]?\/(\d+)/) || null;
        return {
          id: n.id,
          userId: n.user_id || (userMatch && userMatch[1]),
          itemId: n.subject_id || (itemMatch && itemMatch[1]),
          username: (n.body || "").split(/\s/)[0].replace(/[^\w.\-]/g, "") || "",
          body: n.body,
        };
      })
      .filter((f) => f.userId && f.itemId);
  }

  async function openConversation(itemId, userId) {
    const data = await call("POST", ENDPOINTS.createConversation(), {
      initiator: "seller_enters_notification",
      item_id: String(itemId),
      opposite_user_id: String(userId),
    });
    return data.conversation;
  }

  async function sendMessage(conversationId, body) {
    return call("POST", ENDPOINTS.reply(conversationId), {
      reply: { body, photo_temp_uuids: null, is_personal_data_sharing_check_skipped: false },
    });
  }

  async function sendOffer(transactionId, price, currency = "EUR") {
    return call("POST", ENDPOINTS.sendOffer(transactionId), {
      offer: { price: String(price), currency },
    });
  }

  /* ───────── Offres reçues ───────── */

  /** Renvoie les demandes d'offre en attente : [{conversationId, transactionId, offerId, offerPrice, listPrice, title, username}] */
  async function pendingOffers() {
    const inbox = await call("GET", ENDPOINTS.inbox(1));
    const convs = (inbox && inbox.conversations) || [];
    const out = [];
    for (const c of convs.slice(0, 20)) {
      if (!c.unread) continue;
      const full = (await call("GET", ENDPOINTS.conversation(c.id))).conversation;
      if (!full || !full.transaction) continue;
      const msgs = full.messages || [];
      for (const m of msgs) {
        if (m.entity_type !== "offer_request_message" || !m.entity) continue;
        const e = m.entity;
        const status = String(e.status || e.status_title || "").toLowerCase();
        if (e.offer_request_id === undefined && e.id === undefined) continue;
        if (status && !/pending|attente|0/.test(status)) continue;
        out.push({
          conversationId: full.id,
          transactionId: full.transaction.id,
          offerId: e.offer_request_id || e.id,
          offerPrice: Number((e.price && e.price.amount) || e.price),
          listPrice: Number((e.original_price && e.original_price.amount) || (full.transaction.item_price && full.transaction.item_price.amount) || (full.transaction.offer && full.transaction.offer.price)),
          currency: (e.price && e.price.currency_code) || "EUR",
          title: full.transaction.item_title || "",
          username: (full.opposite_user && full.opposite_user.login) || "",
        });
      }
    }
    return out;
  }

  /* ───────── Ventes (pour la compta) ───────── */

  function parseDate(v) {
    if (!v) return Date.now();
    if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
    const t = Date.parse(v);
    return isNaN(t) ? Date.now() : t;
  }

  /** Toutes les ventes du compte : [{id, date, title, price, currency, status, thumb, itemId}] */
  async function listSoldOrders(maxPages = 40) {
    const out = [];
    for (let page = 1; page <= maxPages; page++) {
      const data = await call("GET", ENDPOINTS.soldOrders(page));
      const orders = (data && (data.my_orders || data.orders)) || [];
      for (const o of orders) {
        const priceObj = o.price && typeof o.price === "object" ? o.price : null;
        const statusText = String(o.status || o.transaction_user_status || "").toLowerCase();
        out.push({
          id: String(o.transaction_id || o.id),
          date: parseDate(o.date || o.created_at || o.updated_at),
          title: o.title || (o.item && o.item.title) || "Article",
          price: Number(priceObj ? priceObj.amount : o.price) || 0,
          currency: (priceObj && priceObj.currency_code) || "EUR",
          status: /annul|cancel|rembours|refund/.test(statusText) ? "cancelled" : /termin|complet|finali/.test(statusText) ? "completed" : "pending",
          statusText: o.status || "",
          thumb: (o.photo && (o.photo.url || (o.photo.thumbnails && o.photo.thumbnails[0] && o.photo.thumbnails[0].url))) || "",
          itemId: o.item_id || (o.item && o.item.id) || null,
          conversationId: o.conversation_id || null,
        });
      }
      const pag = data && data.pagination;
      if (!orders.length || (pag && page >= pag.total_pages)) break;
    }
    return out;
  }

  const acceptOffer = (tid, oid) => call("PUT", ENDPOINTS.acceptOfferRequest(tid, oid));
  const rejectOffer = (tid, oid) => call("PUT", ENDPOINTS.rejectOfferRequest(tid, oid));

  root.VP.api = {
    ENDPOINTS, call, currentUserId, listMyItems, republishItem,
    recentFavorites, openConversation, sendMessage, sendOffer,
    pendingOffers, acceptOffer, rejectOffer, listSoldOrders,
  };
})(globalThis);

/*
 * VintPilot — moteur d'automatisation (dans l'onglet Vinted).
 * Une seule tâche à la fois, délais aléatoires entre actions (protège le compte).
 */
(function (root) {
  const { core, store, api } = root.VP;
  const listeners = new Set();
  const state = { running: null, progress: { done: 0, total: 0 }, stopRequested: false };

  const emit = () => listeners.forEach((fn) => { try { fn({ ...state }); } catch (_) {} });
  const onChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));

  async function log(level, text) {
    await store.log(level, text);
    emit();
  }

  async function sleepInterruptible(ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (state.stopRequested) return false;
      await new Promise((r) => setTimeout(r, Math.min(500, end - Date.now())));
    }
    return true;
  }

  async function runExclusive(name, total, fn) {
    if (state.running) throw new Error(`Une tâche est déjà en cours : ${state.running}`);
    state.running = name;
    state.stopRequested = false;
    state.progress = { done: 0, total };
    emit();
    try {
      return await fn();
    } finally {
      state.running = null;
      state.stopRequested = false;
      emit();
    }
  }

  function stop() {
    if (state.running) {
      state.stopRequested = true;
      log("warn", "Arrêt demandé — la tâche s'arrête après l'action en cours.");
    }
  }

  /* ───────── Republication en masse ───────── */

  async function republish(items) {
    return runExclusive("Republication", items.length, async () => {
      const s = await store.getSettings();
      let ok = 0;
      for (let i = 0; i < items.length; i++) {
        if (state.stopRequested) break;
        const it = items[i];
        try {
          const r = await api.republishItem(it.id, s.republish);
          await store.count("republish");
          ok++;
          await log("ok", `Republié « ${it.title} » (${r.price} €) → #${r.newId}`);
        } catch (e) {
          await log("error", `Échec repub « ${it.title} » : ${e.message}`);
          if (e.status === 429 || e.status === 403) {
            await log("warn", "Vinted limite les requêtes : pause de la tâche.");
            break;
          }
        }
        state.progress.done = i + 1;
        emit();
        if (i < items.length - 1 && !(await sleepInterruptible(core.randomDelayMs(s)))) break;
      }
      return ok;
    });
  }

  /* ───────── Messages automatiques aux favoris ───────── */

  async function processFavorites({ manual = false } = {}) {
    const s = await store.getSettings();
    if (!s.favorites.enabled && !manual) return 0;
    if (state.running) return 0;
    let favs;
    try {
      favs = await api.recentFavorites();
    } catch (e) {
      await log("error", `Lecture des favoris impossible : ${e.message}`);
      return 0;
    }
    const fresh = [];
    for (const f of favs) if (!(await store.seen("fav", `${f.itemId}:${f.userId}`))) fresh.push(f);
    if (!fresh.length) {
      if (manual) await log("info", "Aucun nouveau favori à traiter.");
      return 0;
    }
    const titles = new Map((await safeItems()).map((i) => [String(i.id), i]));

    return runExclusive("Messages aux favoris", fresh.length, async () => {
      let sent = 0;
      for (let i = 0; i < fresh.length; i++) {
        if (state.stopRequested) break;
        const f = fresh[i];
        const item = titles.get(String(f.itemId));
        try {
          const conv = await api.openConversation(f.itemId, f.userId);
          const body = core.renderTemplate(s.favorites.template, {
            username: f.username || "",
            title: item ? item.title : "ton article",
            price: item ? item.price : "",
          });
          await api.sendMessage(conv.id, body);
          if (s.favorites.sendOffer && item && conv.transaction) {
            const price = core.applyPriceChange(item.price, -Math.abs(s.favorites.offerDiscountPct));
            await api.sendOffer(conv.transaction.id, price, item.currency);
            await store.count("offer");
            await log("ok", `Offre ${price} € envoyée à ${f.username || f.userId}`);
          }
          await store.count("favMessage");
          await store.markSeen("fav", `${f.itemId}:${f.userId}`);
          sent++;
          await log("ok", `Message envoyé à ${f.username || f.userId} (${item ? item.title : f.itemId})`);
        } catch (e) {
          await log("error", `Échec message favori : ${e.message}`);
          if (e.status === 429 || e.status === 403) break;
        }
        state.progress.done = i + 1;
        emit();
        if (i < fresh.length - 1 && !(await sleepInterruptible(core.randomDelayMs(s)))) break;
      }
      return sent;
    });
  }

  /* ───────── Offres reçues (accepter / contre-offre / refuser) ───────── */

  async function processOffers({ manual = false } = {}) {
    const s = await store.getSettings();
    if (!s.offers.enabled && !manual) return 0;
    if (state.running) return 0;
    let offers;
    try {
      offers = await api.pendingOffers();
    } catch (e) {
      await log("error", `Lecture des offres impossible : ${e.message}`);
      return 0;
    }
    const fresh = [];
    for (const o of offers) if (!(await store.seen("offer", o.offerId))) fresh.push(o);
    if (!fresh.length) {
      if (manual) await log("info", "Aucune offre en attente.");
      return 0;
    }
    return runExclusive("Offres reçues", fresh.length, async () => {
      let n = 0;
      for (let i = 0; i < fresh.length; i++) {
        if (state.stopRequested) break;
        const o = fresh[i];
        const d = core.decideOffer(o.listPrice, o.offerPrice, s.offers);
        try {
          if (d.action === "accept") {
            await api.acceptOffer(o.transactionId, o.offerId);
            await log("ok", `Offre acceptée : ${o.offerPrice} € de ${o.username} (${o.title})`);
          } else if (d.action === "counter") {
            await api.rejectOffer(o.transactionId, o.offerId).catch(() => {});
            await api.sendOffer(o.transactionId, d.price, o.currency);
            await store.count("offer");
            await log("ok", `Contre-offre ${d.price} € à ${o.username} (offre reçue ${o.offerPrice} €)`);
          } else if (d.action === "decline") {
            await api.rejectOffer(o.transactionId, o.offerId);
            await log("info", `Offre refusée : ${o.offerPrice} € de ${o.username} (trop basse)`);
          } else {
            await log("warn", `Offre ignorée (prix illisible) — conversation ${o.conversationId}`);
          }
          await store.markSeen("offer", o.offerId);
          n++;
        } catch (e) {
          await log("error", `Échec traitement offre : ${e.message}`);
          if (e.status === 429 || e.status === 403) break;
        }
        state.progress.done = i + 1;
        emit();
        if (i < fresh.length - 1 && !(await sleepInterruptible(core.randomDelayMs(s)))) break;
      }
      return n;
    });
  }

  let itemsCache = { t: 0, items: [] };
  async function safeItems(force = false) {
    if (!force && Date.now() - itemsCache.t < 5 * 60 * 1000) return itemsCache.items;
    try {
      itemsCache = { t: Date.now(), items: await api.listMyItems() };
    } catch (e) {
      await log("error", `Lecture du dressing impossible : ${e.message}`);
    }
    return itemsCache.items;
  }

  /* ───────── Synchronisation des ventes et du stock (tableau de bord) ───────── */

  async function syncSales() {
    const [incoming, items] = [await api.listSoldOrders(), await safeItems(true)];
    const [existing, stockCosts, syncedOnce] = await Promise.all([
      store.get("sales", []), store.get("stockCosts", {}), store.get("salesSyncedOnce", false),
    ]);
    // Reporte le prix d'achat saisi sur l'article en stock vers sa vente
    const byTitle = new Map(Object.entries(stockCosts).map(([id, c]) => [String(c.title || "").toLowerCase(), c]));
    for (const sale of incoming) {
      const c = (sale.itemId && stockCosts[sale.itemId]) || byTitle.get(sale.title.toLowerCase());
      if (c && c.cost !== undefined) sale.purchasePrice = c.cost;
    }
    const { sales, added } = core.mergeSales(existing, incoming);
    await store.set("sales", sales);
    await store.set("stock", items.map((i) => ({ ...i, cost: stockCosts[i.id] ? stockCosts[i.id].cost : null })));
    await store.set("lastSync", Date.now());
    await store.set("salesSyncedOnce", true);

    if (syncedOnce && added) {
      const known = new Set(existing.map((s) => String(s.id)));
      const fresh = sales.filter((s) => !known.has(String(s.id)));
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
      const monthCount = sales.filter((s) => s.date >= monthStart && s.status !== "cancelled").length;
      chrome.runtime.sendMessage({ type: "vp:newSales", sales: fresh.slice(0, 5), monthCount }).catch(() => {});
    }
    await log("info", `Synchro : ${sales.length} ventes (${added} nouvelle(s)), ${items.length} articles en ligne.`);
    return { total: sales.length, added, stock: items.length };
  }

  // Le service worker réveille l'onglet périodiquement (chrome.alarms)
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg && msg.type === "vp:tick") {
      (async () => {
        await processFavorites();
        await processOffers();
      })().finally(() => reply({ ok: true }));
      return true;
    }
    if (msg && msg.type === "vp:syncSales") {
      syncSales().then((r) => reply({ ok: true, ...r }), (e) => {
        log("error", "Synchro des ventes impossible : " + e.message);
        reply({ ok: false, error: e.message });
      });
      return true;
    }
    if (msg && msg.type === "vp:stop") { stop(); reply({ ok: true }); }
    if (msg && msg.type === "vp:status") reply({ running: state.running, progress: state.progress });
    return false;
  });

  root.VP.jobs = { state, onChange, stop, republish, processFavorites, processOffers, syncSales, items: safeItems };
})(globalThis);

/* VintPilot — panneau intégré à Vinted (Shadow DOM, isolé du CSS du site) */
(function (root) {
  if (window.top !== window || document.getElementById("vintpilot-host")) return;
  const { core, store, jobs } = root.VP;

  const host = document.createElement("div");
  host.id = "vintpilot-host";
  document.documentElement.appendChild(host);
  const shadow = host.attachShadow({ mode: "open" });
  if (root.VP.panelCss) {
    // Version userscript (iPad) : CSS embarqué
    root.VP.adoptCss(shadow, root.VP.panelCss);
  } else {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = chrome.runtime.getURL("src/content/panel.css");
    shadow.appendChild(css);
  }

  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (k === "class") n.className = v;
      else if (v === true) n.setAttribute(k, "");
      else if (v !== false && v != null) n.setAttribute(k, v);
    }
    for (const k of kids.flat()) if (k != null) n.append(k.nodeType ? k : document.createTextNode(String(k)));
    return n;
  };

  const fab = el("button", { class: "fab", title: "VintPilot", onclick: () => toggle() }, "⚡");
  const panel = el("div", { class: "panel hidden" });
  shadow.append(fab, panel);

  const TABS = [
    ["republish", "🔄 Republier"],
    ["favorites", "💙 Favoris"],
    ["offers", "💸 Offres"],
    ["replies", "💬 Réponses"],
    ["journal", "📋 Journal"],
  ];
  let tab = "republish";

  function toggle(force) {
    const show = force !== undefined ? force : panel.classList.contains("hidden");
    panel.classList.toggle("hidden", !show);
    if (show) render();
  }

  async function render() {
    const status = jobs.state.running
      ? el("div", { class: "status running" },
          `⏳ ${jobs.state.running} — ${jobs.state.progress.done}/${jobs.state.progress.total}`,
          el("button", { class: "btn small danger", onclick: () => jobs.stop() }, "Arrêter"))
      : el("div", { class: "status" }, "✅ Prêt");

    const body = el("div", { class: "body" });
    panel.replaceChildren(
      el("div", { class: "head" },
        el("strong", {}, "⚡ VintPilot"),
        el("span", { class: "head-actions" },
          el("button", { class: "icon", title: "Tableau de bord", onclick: () => chrome.runtime.sendMessage({ type: "vp:openDashboard" }) }, "📊"),
          el("button", { class: "icon", title: "Options", onclick: () => chrome.runtime.sendMessage({ type: "vp:openOptions" }) }, "⚙"),
          el("button", { class: "icon", title: "Fermer", onclick: () => toggle(false) }, "✕"))),
      el("nav", { class: "tabs" }, TABS.map(([id, label]) =>
        el("button", { class: id === tab ? "tab active" : "tab", onclick: () => { tab = id; render(); } }, label))),
      status,
      body,
    );
    const views = { republish: viewRepublish, favorites: viewFavorites, offers: viewOffers, replies: viewReplies, journal: viewJournal };
    try {
      await views[tab](body);
    } catch (e) {
      body.replaceChildren(el("p", { class: "err" }, e.message));
    }
  }

  /* ───────── Republier ───────── */
  let selected = new Set();
  async function viewRepublish(body) {
    const s = await store.getSettings();
    body.append(el("p", { class: "muted" }, "Chargement du dressing…"));
    const items = await jobs.items();
    const minDays = s.republish.minDaysOnline;
    const list = el("div", { class: "items" });
    const counter = el("span", { class: "muted" });
    const refreshCounter = () => (counter.textContent = `${selected.size} sélectionné(s)`);

    for (const it of items) {
      const age = core.daysSince(it.createdAt);
      const cb = el("input", { type: "checkbox", checked: selected.has(it.id), onchange: (e) => {
        e.target.checked ? selected.add(it.id) : selected.delete(it.id);
        refreshCounter();
      } });
      list.append(el("label", { class: "item" + (age < minDays ? " fresh" : "") }, cb,
        it.thumb ? el("img", { src: it.thumb, alt: "" }) : el("span", { class: "noimg" }),
        el("span", { class: "it-title" }, it.title),
        el("span", { class: "it-meta" }, `${it.price} € · ❤ ${it.favourites} · 👁 ${it.views}` + (isFinite(age) ? ` · ${Math.floor(age)} j` : ""))));
    }
    refreshCounter();

    const selectOld = () => {
      selected = new Set(items.filter((i) => core.daysSince(i.createdAt) >= minDays).map((i) => i.id));
      render();
    };
    body.replaceChildren(
      el("p", { class: "muted" }, `${items.length} annonces en ligne`),
      el("div", { class: "row" },
        el("button", { class: "btn small", onclick: () => { selected = new Set(items.map((i) => i.id)); render(); } }, "Tout"),
        el("button", { class: "btn small", onclick: selectOld }, `+ de ${minDays} j`),
        el("button", { class: "btn small", onclick: () => { selected.clear(); render(); } }, "Aucun"),
        el("button", { class: "btn small", onclick: async () => { await jobs.items(true); render(); } }, "↻"),
        counter),
      list,
      settingsRow([
        numberField("Variation de prix (%)", s.republish.priceChangePct, (v) => store.saveSettings({ republish: { priceChangePct: v } }), -50, 50),
        numberField("Âge min. (jours)", s.republish.minDaysOnline, (v) => store.saveSettings({ republish: { minDaysOnline: v } }), 0, 365),
        checkField("Supprimer l'ancienne", s.republish.deleteOld, (v) => store.saveSettings({ republish: { deleteOld: v } })),
      ]),
      el("button", { class: "btn primary", disabled: !!jobs.state.running, onclick: () => {
        const chosen = items.filter((i) => selected.has(i.id));
        if (!chosen.length) return alert("Sélectionne au moins une annonce.");
        if (!confirm(`Republier ${chosen.length} annonce(s) ? Chaque annonce est recréée avec ses photos puis l'ancienne est ${s.republish.deleteOld ? "supprimée" : "conservée"}.`)) return;
        selected.clear();
        jobs.republish(chosen).catch((e) => store.log("error", e.message));
        tab = "journal";
        render();
      } }, "🚀 Lancer la republication"),
    );
  }

  /* ───────── Favoris ───────── */
  async function viewFavorites(body) {
    const s = await store.getSettings();
    const q = await store.today();
    const tpl = el("textarea", { rows: 5 }, s.favorites.template);
    body.append(
      el("p", { class: "muted" }, "Envoie automatiquement un message (et en option une offre) aux personnes qui ajoutent un de tes articles en favori. Variables : {username} {title} {price}."),
      checkField("Activer l'envoi automatique", s.favorites.enabled, (v) => store.saveSettings({ favorites: { enabled: v } }).then(syncAlarm)),
      el("label", { class: "field" }, "Message", tpl),
      el("button", { class: "btn small", onclick: async () => { await store.saveSettings({ favorites: { template: tpl.value } }); flash("Modèle enregistré"); } }, "Enregistrer le message"),
      settingsRow([
        numberField("Vérifier toutes les (min)", s.favorites.pollMinutes, (v) => store.saveSettings({ favorites: { pollMinutes: v } }).then(syncAlarm), 5, 120),
        checkField("Envoyer une offre", s.favorites.sendOffer, (v) => store.saveSettings({ favorites: { sendOffer: v } })),
        numberField("Remise (%)", s.favorites.offerDiscountPct, (v) => store.saveSettings({ favorites: { offerDiscountPct: v } }), 1, 80),
      ]),
      el("p", { class: "muted" }, `Aujourd'hui : ${q.favMessage} message(s) · ${q.offer} offre(s) envoyée(s)`),
      el("button", { class: "btn primary", disabled: !!jobs.state.running, onclick: () => {
        jobs.processFavorites({ manual: true });
        tab = "journal";
        render();
      } }, "▶ Traiter les favoris maintenant"),
    );
  }

  /* ───────── Offres ───────── */
  async function viewOffers(body) {
    const s = await store.getSettings();
    const o = s.offers;
    const example = core.decideOffer(20, 15, o);
    body.append(
      el("p", { class: "muted" }, "Répond automatiquement aux offres reçues selon tes règles (en % du prix affiché)."),
      checkField("Activer les réponses automatiques", o.enabled, (v) => store.saveSettings({ offers: { enabled: v } }).then(syncAlarm)),
      settingsRow([
        numberField("Accepter dès (%)", o.autoAcceptPct, (v) => store.saveSettings({ offers: { autoAcceptPct: v } }).then(render), 1, 100),
        numberField("Contre-offre à (%)", o.counterPct, (v) => store.saveSettings({ offers: { counterPct: v } }).then(render), 1, 100),
        numberField("Refuser sous (%)", o.minAcceptPct, (v) => store.saveSettings({ offers: { minAcceptPct: v } }).then(render), 0, 100),
      ]),
      el("p", { class: "hint" }, `Exemple : article à 20 €, offre à 15 € → ${({ accept: "acceptée", counter: `contre-offre à ${example.price} €`, decline: "refusée", ignore: "ignorée" })[example.action]}`),
      el("button", { class: "btn primary", disabled: !!jobs.state.running, onclick: () => {
        jobs.processOffers({ manual: true });
        tab = "journal";
        render();
      } }, "▶ Traiter les offres maintenant"),
    );
  }

  /* ───────── Réponses rapides ───────── */
  async function viewReplies(body) {
    const s = await store.getSettings();
    body.append(el("p", { class: "muted" }, "Clique sur un modèle pour l'insérer dans la conversation ouverte (ou le copier). Modifie la liste dans les options de l'extension."));
    for (const t of s.templates) {
      body.append(el("button", { class: "tpl", onclick: () => insertReply(t.body) },
        el("strong", {}, t.name), el("span", {}, t.body)));
    }
    body.append(el("button", { class: "btn small", onclick: () => chrome.runtime.sendMessage({ type: "vp:openOptions" }) }, "⚙ Gérer les modèles"));
  }

  function insertReply(text) {
    const username = (document.querySelector('[data-testid*="conversation-header"] a, [class*="conversation"] h2') || {}).textContent || "";
    const value = core.renderTemplate(text, { username: username.trim() });
    const box = document.querySelector('textarea[name="reply"], textarea[placeholder], [contenteditable="true"]');
    if (box && box.tagName === "TEXTAREA") {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(box, value);
      box.dispatchEvent(new Event("input", { bubbles: true }));
      box.focus();
      flash("Réponse insérée");
    } else {
      navigator.clipboard.writeText(value).then(() => flash("Copié dans le presse-papiers"));
    }
  }

  /* ───────── Journal ───────── */
  async function viewJournal(body) {
    const [logs, q, s] = await Promise.all([store.get("logs", []), store.today(), store.getSettings()]);
    body.append(
      el("div", { class: "quotas" }, Object.entries(q).map(([k, v]) =>
        el("div", { class: "quota" }, el("b", {}, String(v)), el("small", {}, ({ republish: "republications", favMessage: "messages", offer: "offres" })[k] || k)))),
      el("button", { class: "btn small", onclick: () => chrome.runtime.sendMessage({ type: "vp:openDashboard" }) }, "📊 Ouvrir le tableau de bord"),
      settingsRow([
        numberField("Délai min (s)", s.minDelaySec, (v) => store.saveSettings({ minDelaySec: v }), 1, 600),
        numberField("Délai max (s)", s.maxDelaySec, (v) => store.saveSettings({ maxDelaySec: v }), 1, 900),
      ]),
      el("div", { class: "logs" }, logs.length ? logs.map((l) =>
        el("div", { class: "log " + l.level }, el("time", {}, new Date(l.t).toLocaleTimeString("fr-FR")), l.text)) : el("p", { class: "muted" }, "Aucune activité pour l'instant.")),
      el("button", { class: "btn small", onclick: async () => { await store.set("logs", []); render(); } }, "Vider le journal"),
    );
  }

  /* ───────── Petits composants ───────── */
  function numberField(label, value, save, min, max) {
    return el("label", { class: "field" }, label, el("input", { type: "number", value, min, max, onchange: (e) => {
      const v = Math.min(max, Math.max(min, Number(e.target.value)));
      e.target.value = v;
      save(v);
    } }));
  }
  function checkField(label, value, save) {
    return el("label", { class: "check" }, el("input", { type: "checkbox", checked: !!value, onchange: (e) => save(e.target.checked) }), label);
  }
  const settingsRow = (kids) => el("div", { class: "settings" }, kids);
  function flash(text) {
    const t = el("div", { class: "toast" }, text);
    shadow.append(t);
    setTimeout(() => t.remove(), 2000);
  }
  const syncAlarm = () => chrome.runtime.sendMessage({ type: "vp:syncAlarm" });

  let pending = null;
  jobs.onChange(() => {
    if (panel.classList.contains("hidden") || pending) return;
    pending = setTimeout(() => { pending = null; if (tab === "journal" || !jobs.state.running) render(); else updateStatus(); }, 300);
  });
  function updateStatus() {
    const st = panel.querySelector(".status");
    if (st && jobs.state.running) st.firstChild.textContent = `⏳ ${jobs.state.running} — ${jobs.state.progress.done}/${jobs.state.progress.total}`;
  }

  chrome.runtime.onMessage.addListener((msg) => { if (msg && msg.type === "vp:openPanel") toggle(true); });
})(globalThis);


const VP_PAGES = {
  dashboard: {
    html: "<header class=\"top\">\n    <div class=\"brand\">⚡ VintPilot <span>tableau de bord</span></div>\n    <nav id=\"nav\">\n      <button data-view=\"overview\" class=\"active\">Vue d'ensemble</button>\n      <button data-view=\"sales\">Ventes</button>\n      <button data-view=\"stock\">Stock</button>\n      <button data-view=\"activity\">Activité</button>\n    </nav>\n    <div class=\"sync\">\n      <span id=\"lastSync\" class=\"muted\"></span>\n      <button id=\"syncBtn\" class=\"btn primary\">↻ Synchroniser</button>\n    </div>\n  </header>\n\n  <div id=\"banner\" class=\"banner hidden\"></div>\n\n  <main>\n    <div class=\"filters\" id=\"filters\">\n      <label>Période\n        <select id=\"period\">\n          <option value=\"month\">Ce mois-ci</option>\n          <option value=\"lastMonth\">Mois dernier</option>\n          <option value=\"30d\">30 derniers jours</option>\n          <option value=\"year\">Cette année</option>\n          <option value=\"lastYear\">Année dernière</option>\n          <option value=\"all\">Tout</option>\n        </select>\n      </label>\n    </div>\n\n    <section id=\"view-overview\" class=\"view\">\n      <div class=\"tiles\" id=\"kpis\"></div>\n      <div class=\"card\">\n        <div class=\"card-head\">\n          <h2>Chiffre d'affaires et marge par mois</h2>\n          <div class=\"legend\"><span class=\"sw s1\"></span>CA <span class=\"sw s2\"></span>Marge</div>\n        </div>\n        <div id=\"chart\" class=\"chart\"></div>\n        <details><summary>Voir en tableau</summary><div id=\"chartTable\"></div></details>\n      </div>\n      <div class=\"grid2\">\n        <div class=\"card\">\n          <h2>Dernières ventes</h2>\n          <div id=\"recentSales\"></div>\n        </div>\n        <div class=\"card\">\n          <h2>À republier</h2>\n          <p class=\"muted small\">Articles en ligne depuis le plus longtemps, avec peu de favoris.</p>\n          <div id=\"stale\"></div>\n        </div>\n      </div>\n    </section>\n\n    <section id=\"view-sales\" class=\"view hidden\">\n      <div class=\"card\">\n        <div class=\"card-head\">\n          <h2>Ventes <span id=\"salesCount\" class=\"muted\"></span></h2>\n          <div class=\"row\">\n            <input id=\"salesSearch\" type=\"search\" placeholder=\"Rechercher un article…\" />\n            <button id=\"addSaleBtn\" class=\"btn\">+ Vente manuelle</button>\n            <button id=\"exportSales\" class=\"btn\">Exporter CSV</button>\n          </div>\n        </div>\n        <form id=\"addSaleForm\" class=\"addform hidden\">\n          <label>Date<input type=\"date\" name=\"date\" required /></label>\n          <label>Article<input name=\"title\" required /></label>\n          <label>Prix de vente (€)<input name=\"price\" type=\"number\" step=\"0.01\" min=\"0\" required /></label>\n          <label>Prix d'achat (€)<input name=\"purchasePrice\" type=\"number\" step=\"0.01\" min=\"0\" /></label>\n          <label>Frais (€)<input name=\"extraCosts\" type=\"number\" step=\"0.01\" min=\"0\" /></label>\n          <button class=\"btn primary\">Ajouter</button>\n        </form>\n        <p class=\"muted small\">Saisis le prix d'achat et les frais (emballage, transport…) directement dans le tableau : la marge se recalcule toute seule.</p>\n        <div class=\"tablewrap\"><table id=\"salesTable\"></table></div>\n      </div>\n    </section>\n\n    <section id=\"view-stock\" class=\"view hidden\">\n      <div class=\"tiles\" id=\"stockKpis\"></div>\n      <div class=\"card\">\n        <div class=\"card-head\">\n          <h2>Articles en ligne</h2>\n          <div class=\"row\">\n            <input id=\"stockSearch\" type=\"search\" placeholder=\"Rechercher…\" />\n            <button id=\"exportStock\" class=\"btn\">Exporter CSV</button>\n          </div>\n        </div>\n        <p class=\"muted small\">Le prix d'achat saisi ici est reporté automatiquement sur la vente quand l'article part.</p>\n        <div class=\"tablewrap\"><table id=\"stockTable\"></table></div>\n      </div>\n    </section>\n\n    <section id=\"view-activity\" class=\"view hidden\">\n      <div class=\"tiles\" id=\"activityKpis\"></div>\n      <div class=\"card\">\n        <h2>Activité des 30 derniers jours</h2>\n        <div class=\"tablewrap\"><table id=\"activityTable\"></table></div>\n      </div>\n      <div class=\"card\">\n        <h2>Journal</h2>\n        <div id=\"logs\" class=\"logs\"></div>\n      </div>\n    </section>\n  </main>\n\n  <div id=\"tooltip\" class=\"tooltip hidden\"></div>",
    css: ":host {\n  --surface-0: #f4f6f8;\n  --surface-1: #ffffff;\n  --border: #e3e7eb;\n  --text-primary: #1d2329;\n  --text-secondary: #5f6b76;\n  --grid: #e9edf0;\n  --brand: #0b7a75;\n  --series-1: #257de0; /* CA */\n  --series-2: #f47230; /* Marge */\n  --good: #0f7b3d;\n  --critical: #c1272d;\n  color-scheme: light;\n}\n@media (prefers-color-scheme: dark) {\n  :host {\n    --surface-0: #111315;\n    --surface-1: #191919;\n    --border: #2c3035;\n    --text-primary: #efefef;\n    --text-secondary: #9c9c9c;\n    --grid: #2a2d31;\n    --brand: #19a39c;\n    --series-1: #338ced;\n    --series-2: #e76624;\n    --good: #3cbf6e;\n    --critical: #f0656b;\n    color-scheme: dark;\n  }\n}\n\n* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }\n.page-root { margin: 0; background: var(--surface-0); color: var(--text-primary); font: 14px/1.45 -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif; }\n.hidden { display: none !important; }\n.muted { color: var(--text-secondary); }\n.small { font-size: 12.5px; margin: 0 0 10px; }\n\n.top { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 24px; padding: 12px 28px; background: var(--surface-1); border-bottom: 1px solid var(--border); }\n.brand { font-weight: 700; font-size: 17px; color: var(--brand); white-space: nowrap; }\n.brand span { font-weight: 400; color: var(--text-secondary); font-size: 14px; }\nnav { display: flex; gap: 4px; flex: 1; }\nnav button { background: none; border: none; padding: 8px 12px; border-radius: 8px; cursor: pointer; color: var(--text-secondary); font: inherit; }\nnav button.active { background: color-mix(in srgb, var(--brand) 12%, transparent); color: var(--brand); font-weight: 600; }\n.sync { display: flex; align-items: center; gap: 10px; font-size: 12.5px; }\n\n.banner { margin: 16px 28px 0; padding: 10px 14px; border-radius: 10px; background: color-mix(in srgb, var(--critical) 12%, var(--surface-1)); color: var(--text-primary); }\n.banner.ok { background: color-mix(in srgb, var(--good) 14%, var(--surface-1)); }\n\nmain { padding: 18px 28px 40px; max-width: 1280px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }\n.filters { display: flex; gap: 12px; }\n.filters label { display: flex; align-items: center; gap: 8px; color: var(--text-secondary); }\nselect, input { font: inherit; color: var(--text-primary); background: var(--surface-1); border: 1px solid var(--border); border-radius: 8px; padding: 6px 9px; }\n.view { display: flex; flex-direction: column; gap: 16px; }\n\n.btn { font: inherit; border: 1px solid var(--border); background: var(--surface-1); color: var(--text-primary); border-radius: 8px; padding: 7px 12px; cursor: pointer; }\n.btn.primary { background: var(--brand); border-color: var(--brand); color: #fff; font-weight: 600; }\n.btn:disabled { opacity: .55; cursor: progress; }\n.row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }\n\n.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }\n.tile { background: var(--surface-1); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }\n.tile .label { color: var(--text-secondary); font-size: 12.5px; }\n.tile .value { font-size: 26px; font-weight: 700; margin-top: 2px; font-variant-numeric: tabular-nums; }\n.tile .sub { font-size: 12px; color: var(--text-secondary); margin-top: 2px; }\n\n.card { background: var(--surface-1); border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; }\n.card h2 { font-size: 15px; margin: 0 0 10px; }\n.card-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }\n.card-head h2 { margin: 0; }\n.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }\n@media (max-width: 900px) { .grid2 { grid-template-columns: 1fr; } .top { flex-wrap: wrap; } }\n\n.legend { display: flex; align-items: center; gap: 6px; color: var(--text-secondary); font-size: 12.5px; }\n.sw { width: 10px; height: 10px; border-radius: 3px; display: inline-block; margin-left: 8px; }\n.sw.s1 { background: var(--series-1); }\n.sw.s2 { background: var(--series-2); }\n\n.chart { width: 100%; height: 280px; }\n.chart svg { display: block; width: 100%; height: 100%; }\n.chart .gridline { stroke: var(--grid); stroke-width: 1; }\n.chart .baseline { stroke: var(--text-secondary); stroke-width: 1; opacity: .5; }\n.chart .axis { fill: var(--text-secondary); font-size: 11px; }\n.chart .bar-1 { fill: var(--series-1); }\n.chart .bar-2 { fill: var(--series-2); }\n.chart .hit { fill: transparent; cursor: default; }\n.chart .hit:hover { fill: color-mix(in srgb, var(--text-primary) 5%, transparent); }\ndetails { margin-top: 8px; }\nsummary { cursor: pointer; color: var(--text-secondary); font-size: 12.5px; }\n\n.tooltip { position: fixed; z-index: 20; pointer-events: none; background: var(--surface-1); color: var(--text-primary); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; font-size: 12.5px; box-shadow: 0 6px 20px rgba(0,0,0,.15); min-width: 140px; }\n.tooltip b { display: block; margin-bottom: 4px; }\n.tooltip .tr { display: flex; justify-content: space-between; gap: 14px; align-items: center; }\n.tooltip .tr span:first-child { display: flex; align-items: center; gap: 6px; }\n\n.tablewrap { overflow-x: auto; }\ntable { width: 100%; border-collapse: collapse; font-size: 13px; }\nth { text-align: left; font-weight: 600; color: var(--text-secondary); font-size: 12px; padding: 8px 8px; border-bottom: 1px solid var(--border); white-space: nowrap; cursor: default; }\nth[data-sort] { cursor: pointer; }\ntd { padding: 6px 8px; border-bottom: 1px solid var(--border); vertical-align: middle; }\ntd.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }\ntd input { width: 86px; padding: 4px 6px; text-align: right; }\ntd input.note { width: 140px; text-align: left; }\ntd img { width: 34px; height: 34px; object-fit: cover; border-radius: 6px; display: block; background: var(--grid); }\n.pos { color: var(--good); font-weight: 600; }\n.neg { color: var(--critical); font-weight: 600; }\n.pill { font-size: 11px; padding: 2px 7px; border-radius: 99px; background: var(--grid); color: var(--text-secondary); white-space: nowrap; }\n.pill.cancelled { background: color-mix(in srgb, var(--critical) 15%, transparent); color: var(--critical); }\n.pill.completed { background: color-mix(in srgb, var(--good) 15%, transparent); color: var(--good); }\n.link { background: none; border: none; color: var(--critical); cursor: pointer; font: inherit; }\n.list { display: flex; flex-direction: column; }\n.list .li { display: flex; align-items: center; gap: 10px; padding: 7px 0; border-bottom: 1px solid var(--border); }\n.list .li:last-child { border-bottom: none; }\n.list .li .t { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.empty { color: var(--text-secondary); padding: 18px 0; text-align: center; }\n\n.addform { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; align-items: end; padding: 12px; margin-bottom: 10px; border: 1px dashed var(--border); border-radius: 10px; }\n.addform label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text-secondary); }\n\n.logs { max-height: 380px; overflow-y: auto; font-size: 12.5px; display: flex; flex-direction: column; gap: 3px; }\n.log { padding: 5px 8px; border-radius: 6px; background: var(--surface-0); }\n.log time { color: var(--text-secondary); margin-right: 8px; }\n.log.error { color: var(--critical); }\n\n",
    init: function (document, window, chrome) {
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
    { label: "En ligne", sort: "age", num: true }, { label: "❤", sort: "fav", num: true }, { label: "👁", sort: "views", num: true },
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
    days.push({ key, d, ...{ republish: 0, favMessage: 0, offer: 0 }, ...(data.stats[key] || {}) });
  }
  const sum = (arr, k) => arr.reduce((a, d) => a + (d[k] || 0), 0);
  const w = days.slice(0, 7);
  $("activityKpis").innerHTML = [
    tile("Republications", String(sum(days, "republish")), `${sum(w, "republish")} cette semaine`),
    tile("Messages aux favoris", String(sum(days, "favMessage")), `${sum(w, "favMessage")} cette semaine`),
    tile("Offres envoyées", String(sum(days, "offer")), `${sum(w, "offer")} cette semaine`),
  ].join("");
  const active = days.filter((d) => d.republish || d.favMessage || d.offer);
  $("activityTable").innerHTML = `<tr><th>Jour</th><th class="num">Republications</th><th class="num">Messages</th><th class="num">Offres</th></tr>` +
    (active.length ? active.map((d) => `<tr><td>${d.d.toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "short" })}</td><td class="num">${d.republish}</td><td class="num">${d.favMessage}</td><td class="num">${d.offer}</td></tr>`).join("")
      : `<tr><td colspan="4" class="empty">Aucune activité sur 30 jours.</td></tr>`);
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
    btn.textContent = "↻ Synchroniser";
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

    },
  },
  options: {
    html: "<h1>⚡ VintPilot — Options</h1>\n\n  <h2>Rythme</h2>\n  <p class=\"muted\">Délai aléatoire entre deux actions. Il n'y a aucune limite par jour ; le délai sert seulement à ne pas se faire repérer par Vinted. Plus il est court, plus le risque de blocage du compte augmente.</p>\n  <div class=\"grid\">\n    <label>Délai min entre actions (s)<input type=\"number\" id=\"minDelaySec\" min=\"1\" /></label>\n    <label>Délai max entre actions (s)<input type=\"number\" id=\"maxDelaySec\" min=\"1\" /></label>\n  </div>\n\n  <h2>Compte Vinted</h2>\n  <label>Identifiant de membre (seulement si la détection automatique échoue — le nombre dans l'URL de ton profil /member/123456)\n    <input type=\"text\" id=\"manualUserId\" placeholder=\"détection automatique\" /></label>\n\n  <h2>Modèles de réponse</h2>\n  <p class=\"muted\">Variables disponibles : {username} {title} {price}</p>\n  <div id=\"templates\"></div>\n  <button id=\"addTpl\">+ Ajouter un modèle</button>\n\n  <p style=\"margin-top:28px\"><button class=\"primary\" id=\"save\">Enregistrer</button><span id=\"saved\"></span></p>\n\n  <h2>Données</h2>\n  <button id=\"export\">Exporter le journal (CSV)</button>\n  <button id=\"resetSeen\">Oublier les favoris / offres déjà traités</button>",
    css: "\n\n    .page-root { max-width: 720px; margin: 30px auto; padding: 0 20px; font: 14px -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif; color: #1d2329; }\n    h1 { color: #0b7a75; }\n    h2 { margin-top: 28px; font-size: 16px; border-bottom: 1px solid #e6e9ec; padding-bottom: 6px; }\n    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }\n    label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: #4b5560; }\n    input, textarea { border: 1px solid #cfd6db; border-radius: 6px; padding: 7px; font: inherit; }\n    .tpl { display: grid; grid-template-columns: 160px 1fr 32px; gap: 8px; margin-bottom: 8px; }\n    button { border: 1px solid #cfd6db; background: #fff; border-radius: 8px; padding: 8px 14px; cursor: pointer; font: inherit; }\n    .primary { background: #0b7a75; color: #fff; border-color: #0b7a75; font-weight: 600; }\n    .muted { color: #6b7680; font-size: 13px; }\n    #saved { color: #0b7a75; margin-left: 10px; }\n  ",
    init: function (document, window, chrome) {
const { store } = globalThis.VP;
const $ = (id) => document.getElementById(id);

function tplRow(t = { name: "", body: "" }) {
  const row = document.createElement("div");
  row.className = "tpl";
  const name = Object.assign(document.createElement("input"), { value: t.name, placeholder: "Nom" });
  const body = Object.assign(document.createElement("textarea"), { value: t.body, rows: 2, placeholder: "Texte du message" });
  const del = Object.assign(document.createElement("button"), { textContent: "✕", title: "Supprimer", onclick: () => row.remove() });
  row.append(name, body, del);
  return row;
}

async function load() {
  const s = await store.getSettings();
  $("minDelaySec").value = s.minDelaySec;
  $("maxDelaySec").value = s.maxDelaySec;
  $("manualUserId").value = (await store.get("manualUserId", "")) || "";
  $("templates").replaceChildren(...s.templates.map(tplRow));
}

$("addTpl").onclick = () => $("templates").append(tplRow());

$("save").onclick = async () => {
  const min = Math.max(1, Number($("minDelaySec").value) || 1);
  const max = Math.max(min, Number($("maxDelaySec").value) || min);
  const templates = [...$("templates").children]
    .map((r) => ({ name: r.children[0].value.trim(), body: r.children[1].value.trim() }))
    .filter((t) => t.name && t.body);
  await store.saveSettings({
    minDelaySec: min,
    maxDelaySec: max,
    templates,
  });
  const uid = $("manualUserId").value.trim();
  await store.set("manualUserId", /^\d+$/.test(uid) ? uid : null);
  $("saved").textContent = "✓ Enregistré";
  setTimeout(() => ($("saved").textContent = ""), 2000);
  load();
};

$("export").onclick = async () => {
  const logs = await store.get("logs", []);
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = ["date;niveau;message", ...logs.map((l) => [new Date(l.t).toISOString(), l.level, l.text].map(esc).join(";"))].join("\n");
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" })),
    download: "vintpilot-journal.csv",
  });
  a.click();
};

$("resetSeen").onclick = async () => {
  if (!confirm("Les favoris et offres déjà traités pourront recevoir un nouveau message. Continuer ?")) return;
  await store.set("seen_fav", []);
  await store.set("seen_offer", []);
  alert("Réinitialisé.");
};

load();

    },
  },
};

/*
 * VintPilot userscript — ce que fait le service worker dans la version Chrome :
 * ouvre le tableau de bord / les options en plein écran sur la page Vinted,
 * lance les automatisations à intervalles réguliers tant que la page est ouverte,
 * et affiche les ventes en notification dans la page.
 * Utilise VP_PAGES (insérés par le script de build).
 */
(function () {
  const { store } = globalThis.VP;

  /* ───────── Pages plein écran (tableau de bord, options) ───────── */
  let openHost = null;
  let cleanups = [];

  function closePage() {
    cleanups.forEach((f) => { try { f(); } catch (_) {} });
    cleanups = [];
    if (openHost) openHost.remove();
    openHost = null;
    document.documentElement.style.overflow = "";
  }

  function openPage(name) {
    closePage();
    const page = VP_PAGES[name];
    const host = document.createElement("div");
    host.id = "vintpilot-page";
    host.style.cssText = "position:fixed;inset:0;z-index:2147483647;overflow:auto;-webkit-overflow-scrolling:touch;background:#f4f6f8";
    const shadow = host.attachShadow({ mode: "open" });
    globalThis.VP.adoptCss(shadow, page.css + CLOSE_CSS);
    const rootEl = document.createElement("div");
    rootEl.className = "page-root";
    rootEl.innerHTML = page.html;
    shadow.appendChild(rootEl);

    const close = document.createElement("button");
    close.className = "vp-close";
    close.textContent = "✕ Fermer";
    close.onclick = closePage;
    const slot = shadow.querySelector(".sync");
    if (slot) slot.appendChild(close);
    else rootEl.prepend(Object.assign(document.createElement("div"), { className: "vp-closebar" }), close);

    document.documentElement.appendChild(host);
    document.documentElement.style.overflow = "hidden";
    openHost = host;

    // Le code de la page s'exécute avec un « document » limité à son shadow root
    const doc = {
      getElementById: (id) => shadow.getElementById(id),
      querySelector: (s) => shadow.querySelector(s),
      querySelectorAll: (s) => shadow.querySelectorAll(s),
      createElement: (t) => document.createElement(t),
      get activeElement() { return shadow.activeElement || document.body; },
    };
    const scopedChrome = {
      ...chrome,
      storage: {
        ...chrome.storage,
        onChanged: {
          addListener: (f) => { chrome.storage.onChanged.addListener(f); cleanups.push(() => chrome.storage.onChanged.removeListener(f)); },
        },
      },
    };
    const scopedWindow = {
      innerWidth: window.innerWidth,
      addEventListener: (t, f, o) => { window.addEventListener(t, f, o); cleanups.push(() => window.removeEventListener(t, f, o)); },
    };
    Object.defineProperty(scopedWindow, "innerWidth", { get: () => window.innerWidth });
    page.init(doc, scopedWindow, scopedChrome);
  }

  const CLOSE_CSS = `
    .vp-close { font: inherit; font-size: 13px; border: 1px solid #cfd6db; background: #fff; color: #1d2329; border-radius: 8px; padding: 7px 12px; cursor: pointer; }
    .vp-closebar { height: 0; }
    .page-root > .vp-close { position: fixed; top: 12px; right: 16px; z-index: 10; }
    .page-root { min-height: 100%; }
  `;

  /* ───────── Notifications dans la page ───────── */
  const euro = (v) => Number(v).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
  function toast(title, text) {
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647";
    const sh = host.attachShadow({ mode: "open" });
    globalThis.VP.adoptCss(sh, `.t{font:14px -apple-system,sans-serif;background:#1d2329;color:#fff;padding:12px 16px;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.3);max-width:90vw}.t b{display:block;margin-bottom:2px}`);
    const t = document.createElement("div");
    t.className = "t";
    t.innerHTML = "<b></b><span></span>";
    t.querySelector("b").textContent = title;
    t.querySelector("span").textContent = text;
    t.onclick = () => { host.remove(); openPage("dashboard"); };
    sh.appendChild(t);
    document.documentElement.appendChild(host);
    setTimeout(() => host.remove(), 8000);
  }

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (!msg) return false;
    if (msg.type === "vp:openDashboard") { openPage("dashboard"); reply({ ok: true }); }
    if (msg.type === "vp:openOptions") { openPage("options"); reply({ ok: true }); }
    if (msg.type === "vp:syncAlarm") reply({ ok: true }); // la minuterie relit les réglages à chaque tour
    if (msg.type === "vp:newSales") {
      const s = msg.sales[0];
      toast("Article vendu ! 🎉", msg.sales.length > 1
        ? `${msg.sales.length} nouvelles ventes, dont « ${s.title} » (${euro(s.price)})`
        : `« ${s.title} » pour ${euro(s.price)} — ${msg.monthCount}e vente du mois`);
      reply({ ok: true });
    }
    return false;
  });

  /* ───────── Minuterie (remplace chrome.alarms) ─────────
   * Un seul onglet Vinted « pilote » fait tourner les automatisations (verrou dans localStorage). */
  const TAB_ID = Math.random().toString(36).slice(2);
  const LOCK = VP_PREFIX + "leader";
  function isLeader() {
    const now = Date.now();
    let cur = null;
    try { cur = JSON.parse(localStorage.getItem(LOCK) || "null"); } catch (_) {}
    if (!cur || cur.id === TAB_ID || now - cur.t > 90000) {
      localStorage.setItem(LOCK, JSON.stringify({ id: TAB_ID, t: now }));
      return true;
    }
    return false;
  }
  window.addEventListener("pagehide", () => {
    try { const cur = JSON.parse(localStorage.getItem(LOCK) || "null"); if (cur && cur.id === TAB_ID) localStorage.removeItem(LOCK); } catch (_) {}
  });

  const started = Date.now();
  let lastTick = Date.now();
  async function heartbeat() {
    if (!isLeader() || document.visibilityState === "hidden") return;
    const s = await store.getSettings();
    const now = Date.now();
    if ((s.favorites.enabled || s.offers.enabled) && now - lastTick >= Math.max(1, s.favorites.pollMinutes) * 60000) {
      lastTick = now;
      chrome.runtime.sendMessage({ type: "vp:tick" });
    }
    const lastSync = (await store.get("lastSync", 0)) || 0;
    if (now - started > 2 * 60000 && now - lastSync > 30 * 60000) {
      await store.set("lastSync", now); // évite un double lancement pendant la synchro
      chrome.runtime.sendMessage({ type: "vp:syncSales" });
    }
  }
  setInterval(heartbeat, 30000);

  globalThis.VP.openPage = openPage;
})();

})();
