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
    // Messages après la vente
    postSale: {
      enabled: false,
      since: null, // seules les ventes postérieures à l'activation sont concernées
      thankTemplate: "Merci beaucoup pour ton achat {username} ! 🙏 Je prépare ton colis « {title} » et je l'envoie au plus vite.",
      reviewTemplate: "Coucou {username} ! J'espère que « {title} » te plaît 😊 Si tout est ok, un petit avis me ferait très plaisir. Merci et à bientôt !",
      reviewDelayHours: 24,
    },
    // Assistant IA (clé API stockée à part : "aiKey")
    ai: {
      model: "claude-opus-5-5",
      profile: "",          // infos et règles du vendeur : délais d'envoi, lots, remises, tutoiement…
      autoReply: false,     // répondre seul aux messages des acheteurs (sinon : suggestions à la demande)
    },
    // Studio : création d'annonces à partir de photos
    studio: {
      style: "",              // style d'écriture appris sur tes annonces (modifiable)
      styleLearnedAt: null,
      enhance: true,          // retouche automatique des photos (lumière, contraste)
      sku: true,              // ajoute une référence courte (ex. A042) en fin de description
      skuPrefix: "A",
      skuNext: 1,
      footer: "",             // nom d'un bloc de texte à ajouter en fin de description ("" = aucun)
      priceMode: "balanced",  // fast | balanced | high
      paceMode: "now",        // now (délais au hasard) | spread (une toutes les N minutes)
      spreadMinutes: 20,
    },
    // Blocs de texte à insérer dans les annonces
    // Bordereaux : format d'impression, zone à garder, légende « 1/3 · article · acheteur »
    labels: { layout: "thermal", region: "full", caption: true },
    listingTemplates: [
      { name: "Fin d'annonce", body: "📦 Envoi rapide et soigné sous 24-48h\n💸 Réduction sur les lots, n'hésite pas à regrouper tes achats\n❓ Une question ? Écris-moi !" },
    ],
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

  /** Comme renderTemplate, pour un message à envoyer : les variables vides ne laissent pas d'espaces en trop */
  function fillMessage(tpl, vars) {
    return renderTemplate(tpl, vars).replace(/[ \t]{2,}/g, " ").replace(/ +([,.])/g, "$1").trim();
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

  // Champs saisis par l'utilisateur ou par VintPilot, jamais écrasés par une synchro
  const USER_SALE_FIELDS = ["purchasePrice", "extraCosts", "note", "manual", "thanked", "reviewAsked", "completedSeenAt", "labelPrintedAt"];

  /** Fusionne des ventes synchronisées avec les existantes sans écraser prix d'achat / frais / notes saisis */
  function mergeSales(existing, incoming) {
    const byId = new Map((existing || []).map((s) => [String(s.id), s]));
    let added = 0;
    for (const s of incoming || []) {
      const prev = byId.get(String(s.id));
      if (prev) {
        const kept = {};
        for (const f of USER_SALE_FIELDS) if (prev[f] !== undefined) kept[f] = prev[f];
        // Date inconnue (vente lue dans la page) : on garde celle déjà enregistrée
        if (s.dateGuessed && prev.date) { kept.date = prev.date; kept.dateGuessed = prev.dateGuessed; }
        byId.set(String(s.id), { ...s, ...kept });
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

  const api = { DEFAULT_SETTINGS, deepMerge, renderTemplate, fillMessage, randomDelayMs, applyPriceChange, roundPrice, decideOffer, todayKey, bumpStats, daysSince, saleMargin, computeKpis, monthlySeries, mergeSales, toCsv };
  root.VP = root.VP || {};
  root.VP.core = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
