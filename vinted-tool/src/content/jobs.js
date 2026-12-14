/*
 * VintPilot — moteur d'automatisation (dans l'onglet Vinted).
 * Une seule tâche à la fois, délais aléatoires entre actions, quotas journaliers.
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
        if (!(await store.canDo("republish"))) {
          await log("warn", "Quota journalier de republication atteint.");
          break;
        }
        const it = items[i];
        try {
          const r = await api.republishItem(it.id, s.republish);
          await store.consume("republish");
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
        if (!(await store.canDo("favMessage"))) {
          await log("warn", "Quota journalier de messages aux favoris atteint.");
          break;
        }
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
          if (s.favorites.sendOffer && item && conv.transaction && (await store.canDo("offer"))) {
            const price = core.applyPriceChange(item.price, -Math.abs(s.favorites.offerDiscountPct));
            await api.sendOffer(conv.transaction.id, price, item.currency);
            await store.consume("offer");
            await log("ok", `Offre ${price} € envoyée à ${f.username || f.userId}`);
          }
          await store.consume("favMessage");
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
            if (!(await store.canDo("offer"))) { await log("warn", "Quota d'offres atteint."); break; }
            await api.rejectOffer(o.transactionId, o.offerId).catch(() => {});
            await api.sendOffer(o.transactionId, d.price, o.currency);
            await store.consume("offer");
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

  // Le service worker réveille l'onglet périodiquement (chrome.alarms)
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg && msg.type === "vp:tick") {
      (async () => {
        await processFavorites();
        await processOffers();
      })().finally(() => reply({ ok: true }));
      return true;
    }
    if (msg && msg.type === "vp:stop") { stop(); reply({ ok: true }); }
    if (msg && msg.type === "vp:status") reply({ running: state.running, progress: state.progress });
    return false;
  });

  root.VP.jobs = { state, onChange, stop, republish, processFavorites, processOffers, items: safeItems };
})(globalThis);
