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
    // Favoris lus à l'écran : on retrouve l'article par son titre
    if (favs.some((f) => !f.itemId && f.title)) {
      const norm = (t) => String(t || "").toLowerCase().replace(/\s+/g, " ").trim();
      const mine = await safeItems();
      for (const f of favs) {
        if (f.itemId || !f.title) continue;
        const t = norm(f.title).replace(/…$/, "");
        const hit = mine.find((i) => norm(i.title) === t) || mine.find((i) => t.length > 12 && norm(i.title).startsWith(t.slice(0, 40)));
        if (hit) f.itemId = hit.id;
      }
    }
    // Favoris impossibles à traiter : on dit pourquoi (une seule fois par favori)
    const usable = [];
    for (const f of favs) {
      const why = !f.itemId ? `article « ${f.title} » introuvable dans ton dressing` : !f.userId ? `membre ${f.username} introuvable (liens vus : ${(f.hrefs || []).join(" ") || "aucun"})` : "";
      if (!why) { usable.push(f); continue; }
      const k = `${f.username}|${f.itemId || f.title}`;
      if (manual || !(await store.seen("favskip", k))) {
        await log("error", `Favori de ${f.username || "?"} ignoré : ${why}`);
        await store.markSeen("favskip", k);
      }
    }
    favs = usable;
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
          const body = core.renderTemplate(s.favorites.template, {
            username: f.username || "",
            title: item ? item.title : (f.title || "ton article"),
            price: item ? item.price : "",
          });
          const { conversation: conv } = await api.messageAboutItem(f.itemId, f.userId, body);
          if (s.favorites.sendOffer && item && conv && conv.transaction) {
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
          await log("error", `Échec message favori (${f.username || f.userId}) : ${e.message}`);
          if (e.status === 429 || e.status === 403 || /refuse|introuvable dans la page/.test(e.message)) break;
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
    await processPostSale();
    return { total: sales.length, added, stock: items.length };
  }

  /* ───────── Messages après la vente ───────── */

  async function processPostSale() {
    const s = await store.getSettings();
    const ps = s.postSale;
    if (!ps.enabled || !ps.since) return 0;
    const sales = await store.get("sales", []);
    const now = Date.now();
    let sent = 0, changed = false;
    const send = async (sale, tpl, label) => {
      await api.sendMessage(sale.conversationId, core.fillMessage(tpl, { username: sale.buyer || "", title: sale.title, price: sale.price }));
      await store.count("postSale");
      await log("ok", `${label} envoyé à ${sale.buyer || "l'acheteur"} (${sale.title})`);
      sent++;
      await new Promise((r) => setTimeout(r, core.randomDelayMs(s)));
    };
    for (const sale of sales) {
      if (sale.manual || sale.status === "cancelled" || !(new Date(sale.date).getTime() >= ps.since)) continue;
      if (!sale.conversationId) continue;
      try {
        if (!sale.thanked) {
          sale.thanked = now; // marqué avant l'envoi : jamais deux remerciements
          changed = true;
          await send(sale, ps.thankTemplate, "Remerciement");
        }
        if (sale.status === "completed") {
          if (!sale.completedSeenAt) {
            sale.completedSeenAt = now;
            changed = true;
          } else if (!sale.reviewAsked && now - sale.completedSeenAt >= ps.reviewDelayHours * 3600000) {
            sale.reviewAsked = now;
            changed = true;
            await send(sale, ps.reviewTemplate, "Demande d'avis");
          }
        }
      } catch (e) {
        await log("error", `Message après vente impossible (${sale.title}) : ${e.message}`);
        if (e.status === 429 || e.status === 403) break;
      }
    }
    if (changed) {
      // relit les ventes au cas où le tableau de bord les aurait modifiées entre-temps
      const latest = await store.get("sales", []);
      const byId = new Map(sales.map((x) => [String(x.id), x]));
      for (const x of latest) {
        const mine = byId.get(String(x.id));
        if (mine) for (const f of ["thanked", "reviewAsked", "completedSeenAt"]) if (mine[f]) x[f] = mine[f];
      }
      await store.set("sales", latest);
    }
    return sent;
  }

  /* ───────── Assistant IA : réponses aux acheteurs ───────── */

  async function processAiReplies({ manual = false } = {}) {
    const s = await store.getSettings();
    if (!s.ai.autoReply && !manual) return 0;
    if (state.running) return 0;
    if (!(await store.get("aiKey", ""))) {
      if (manual) await log("warn", "Ajoute ta clé API Claude dans les options pour utiliser l'assistant IA.");
      return 0;
    }
    let convs;
    try {
      convs = (await api.inboxConversations()).filter((c) => c.unread).slice(0, 10);
    } catch (e) {
      await log("error", `Lecture des messages impossible : ${e.message}`);
      return 0;
    }
    if (!convs.length) {
      if (manual) await log("info", "Aucun message non lu.");
      return 0;
    }
    return runExclusive("Réponses IA", convs.length, async () => {
      let n = 0;
      for (let i = 0; i < convs.length; i++) {
        if (state.stopRequested) break;
        try {
          const conv = await api.getConversation(convs[i].id);
          const last = conv.messages[conv.messages.length - 1];
          const key = last && `${conv.id}:${last.id}`;
          const skip = !last || last.from !== "buyer" || (await store.seen("ai", key)) || (conv.pendingOffer && s.offers.enabled);
          if (!skip) {
            const item = (conv.itemId && (await api.itemDetails(conv.itemId))) || { title: conv.itemTitle, price: conv.itemPrice };
            const r = await root.VP.ai.replyToBuyer({ item, history: conv.messages, buyer: conv.buyer });
            await store.markSeen("ai", key);
            if (r.action === "reply" && r.message.trim()) {
              await api.sendMessage(conv.id, r.message.trim());
              await store.count("aiReply");
              n++;
              await log("ok", `IA → ${conv.buyer || "acheteur"} : « ${r.message.trim()} »`);
            } else {
              await log("warn", `À toi de répondre à ${conv.buyer || "un acheteur"} (${item.title || "article"}) : ${r.reason || "question délicate"}`);
            }
            if (i < convs.length - 1 && !(await sleepInterruptible(core.randomDelayMs(s)))) break;
          }
        } catch (e) {
          await log("error", `Réponse IA impossible : ${e.message}`);
          if (e.status === 429 || e.status === 403 || /clé api|crédit/i.test(e.message)) break;
        }
        state.progress.done = i + 1;
        emit();
      }
      return n;
    });
  }

  // Le service worker réveille l'onglet périodiquement (chrome.alarms)
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg && msg.type === "vp:tick") {
      (async () => {
        await processFavorites();
        await processOffers();
        await processAiReplies();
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

  root.VP.jobs = { state, onChange, stop, republish, processFavorites, processOffers, processAiReplies, processPostSale, syncSales, items: safeItems };
})(globalThis);
