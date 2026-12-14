/*
 * VintPilot — logique pure (sans navigateur), testable sous Node.
 * Chargé comme script classique : expose globalThis.VP.core
 */
(function (root) {
  const DEFAULT_SETTINGS = {
    // Délais aléatoires entre deux actions (secondes) — imite un humain
    minDelaySec: 25,
    maxDelaySec: 75,
    // Quotas par jour (0 = désactivé)
    quotas: { republish: 80, favMessage: 60, offer: 60 },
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

  /** Quotas journaliers : usage = { date, counts:{republish:n,…} } */
  function quotaLeft(usage, kind, quotas, now = new Date()) {
    const limit = Number(quotas[kind]) || 0;
    if (limit <= 0) return 0;
    const used = usage && usage.date === todayKey(now) ? usage.counts[kind] || 0 : 0;
    return Math.max(0, limit - used);
  }

  function bumpUsage(usage, kind, now = new Date()) {
    const date = todayKey(now);
    const base = usage && usage.date === date ? usage : { date, counts: {} };
    return { date, counts: { ...base.counts, [kind]: (base.counts[kind] || 0) + 1 } };
  }

  function daysSince(ts, now = Date.now()) {
    if (!ts) return Infinity;
    const ms = typeof ts === "number" ? (ts < 1e12 ? ts * 1000 : ts) : Date.parse(ts);
    return (now - ms) / 86400000;
  }

  const api = { DEFAULT_SETTINGS, deepMerge, renderTemplate, randomDelayMs, applyPriceChange, roundPrice, decideOffer, todayKey, quotaLeft, bumpUsage, daysSince };
  root.VP = root.VP || {};
  root.VP.core = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
