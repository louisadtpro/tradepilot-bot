/* VintPilot — panneau intégré à Vinted (Shadow DOM, isolé du CSS du site) */
(function (root) {
  if (window.top !== window || document.getElementById("vintpilot-host")) return;
  const { core, store, jobs, api, ai } = root.VP;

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
    ["replies", "💬 Messages"],
    ["listing", "📝 Annonce"],
    ["shipping", "📦 Envois"],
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
    const views = { republish: viewRepublish, favorites: viewFavorites, offers: viewOffers, replies: viewReplies, listing: viewListing, shipping: viewShipping, journal: viewJournal };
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

  /* ───────── Messages : assistant IA, après-vente, réponses rapides ───────── */
  let suggestion = null; // { convId, text, reason }
  async function viewReplies(body) {
    const [s, hasKey] = await Promise.all([store.getSettings(), store.get("aiKey", "").then(Boolean)]);
    const convId = (location.pathname.match(/\/inbox\/(\d+)/) || [])[1];
    const out = el("div", {});
    if (suggestion && suggestion.convId === convId) out.append(suggestionCard(suggestion));

    const suggestBtn = el("button", { class: "btn primary", disabled: !hasKey || !convId, onclick: async () => {
      suggestBtn.disabled = true;
      suggestBtn.textContent = "✨ L'IA réfléchit…";
      try {
        const conv = await api.getConversation(convId);
        const item = (conv.itemId && (await api.itemDetails(conv.itemId).catch(() => null))) || { title: conv.itemTitle, price: conv.itemPrice };
        const r = await ai.replyToBuyer({ item, history: conv.messages, buyer: conv.buyer });
        suggestion = { convId, text: r.action === "reply" ? r.message.trim() : "", reason: r.reason };
        if (suggestion.text) insertText(suggestion.text);
      } catch (e) {
        suggestion = { convId, text: "", reason: e.message, error: true };
      }
      render();
    } }, "✨ Suggérer une réponse (IA)");

    add(body,
      el("h4", {}, "🤖 Assistant IA"),
      hasKey ? null : el("p", { class: "hint" }, "Ajoute ta clé API Claude dans ⚙ Options pour activer l'assistant."),
      el("p", { class: "muted" }, convId ? "L'IA lit la conversation ouverte et prépare une réponse que tu peux relire avant d'envoyer." : "Ouvre une conversation dans ta messagerie Vinted pour demander une suggestion."),
      suggestBtn,
      out,
      checkField("Répondre seul aux messages non lus (IA)", s.ai.autoReply, (v) => store.saveSettings({ ai: { autoReply: v } }).then(syncAlarm)),
      el("p", { class: "muted" }, "Quand l'IA ne doit pas répondre seule (litige, colis, question qu'elle ne sait pas), elle te laisse la main et le note dans le journal."),
      el("button", { class: "btn small", disabled: !hasKey || !!jobs.state.running, onclick: () => {
        jobs.processAiReplies({ manual: true });
        tab = "journal";
        render();
      } }, "▶ Traiter les messages non lus maintenant"),

      el("h4", {}, "🎁 Après la vente"),
      el("p", { class: "muted" }, "Un remerciement dès qu'un article est vendu, puis une demande d'avis quand la commande est terminée. Variables : {username} {title} {price}."),
      checkField("Activer les messages après vente", s.postSale.enabled, (v) =>
        store.saveSettings({ postSale: { enabled: v, since: v ? Date.now() : s.postSale.since } }).then(() => { if (v) flash("Activé pour les prochaines ventes"); })),
      textSetting("Remerciement", s.postSale.thankTemplate, (v) => store.saveSettings({ postSale: { thankTemplate: v } })),
      textSetting("Demande d'avis", s.postSale.reviewTemplate, (v) => store.saveSettings({ postSale: { reviewTemplate: v } })),
      settingsRow([
        numberField("Avis après (heures)", s.postSale.reviewDelayHours, (v) => store.saveSettings({ postSale: { reviewDelayHours: v } }), 0, 240),
      ]),

      el("h4", {}, "⚡ Réponses rapides"),
      el("p", { class: "muted" }, "Clique sur un modèle pour l'insérer dans la conversation ouverte (ou le copier)."),
      s.templates.map((t) => el("button", { class: "tpl", onclick: () => insertReply(t.body) }, el("strong", {}, t.name), el("span", {}, t.body))),
      el("button", { class: "btn small", onclick: () => chrome.runtime.sendMessage({ type: "vp:openOptions" }) }, "⚙ Gérer les modèles et l'IA"),
    );
  }

  function suggestionCard(sg) {
    if (!sg.text) return el("p", { class: sg.error ? "err" : "hint" }, (sg.error ? "⚠ " : "🙋 À toi de répondre : ") + (sg.reason || ""));
    return el("div", { class: "card" },
      el("p", { class: "card-text" }, sg.text),
      el("div", { class: "row" },
        el("button", { class: "btn small", onclick: () => insertText(sg.text) }, "↩ Réinsérer"),
        el("button", { class: "btn small", onclick: () => copy(sg.text) }, "📋 Copier")));
  }

  function insertReply(text) {
    const username = (document.querySelector('[data-testid*="conversation-header"] a, [class*="conversation"] h2') || {}).textContent || "";
    insertText(core.renderTemplate(text, { username: username.trim() }));
  }

  function insertText(value) {
    const box = document.querySelector('textarea[name="reply"], textarea[placeholder]:not([name="description"])');
    if (box && setNative(box, value)) {
      box.focus();
      flash("Réponse insérée — relis-la puis envoie");
    } else copy(value);
  }

  /* ───────── Bordereaux en un clic ───────── */
  let shipSel = null;      // ids cochés (null = sélection par défaut)
  let shipResult = null;   // { url, count, failed }
  let shipBusy = "";
  async function viewShipping(body) {
    const { LAYOUTS, REGIONS, captionOf } = root.VP.labels;
    const [pending, s] = await Promise.all([root.VP.labels.pendingShipments(), store.getSettings()]);
    const prefs = s.labels;
    if (shipSel === null) shipSel = new Set(pending.filter((s) => !s.labelPrintedAt).map((s) => String(s.id)));
    const list = el("div", { class: "items" }, pending.map((s) => el("label", { class: "ship" },
      el("input", { type: "checkbox", checked: shipSel.has(String(s.id)), onchange: (e) => { e.target.checked ? shipSel.add(String(s.id)) : shipSel.delete(String(s.id)); } }),
      s.thumb ? el("img", { src: s.thumb, alt: "" }) : el("span", { class: "noimg" }),
      el("span", {}, s.title, el("small", {}, [
        s.buyer && `pour ${s.buyer}`,
        new Date(s.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }),
        s.labelPrintedAt ? "✅ déjà imprimé" : "",
      ].filter(Boolean).join(" · "))))));

    const go = el("button", { class: "btn primary", disabled: !!shipBusy || !pending.length, onclick: async () => {
      const chosen = pending.filter((s) => shipSel.has(String(s.id)));
      if (!chosen.length) return flash("Coche au moins une vente");
      if (shipResult && shipResult.url) URL.revokeObjectURL(shipResult.url);
      shipResult = null;
      shipBusy = "Préparation…";
      render();
      try {
        const r = await root.VP.labels.buildPdf(chosen, { ...prefs, onProgress: (i, n) => {
          shipBusy = `Bordereau ${i + 1} / ${n}…`;
          const b = panel.querySelector(".btn.primary");
          if (b && tab === "shipping") b.textContent = "⏳ " + shipBusy;
        } });
        const fileName = `bordereaux-${new Date().toISOString().slice(0, 10)}.pdf`;
        shipResult = { url: r.bytes ? URL.createObjectURL(new Blob([r.bytes], { type: "application/pdf" })) : null, count: r.ok.length, failed: r.failed,
          file: r.bytes ? new File([r.bytes], fileName, { type: "application/pdf" }) : null,
          order: r.ok.map((o) => captionOf(o.sale, o.n - 1, r.ok.length)) };
        for (const f of r.failed) await store.log("error", `Bordereau « ${f.sale.title} » : ${f.error}`);
        if (r.ok.length) await store.log("ok", `${r.ok.length} bordereau(x) prêt(s) à imprimer`);
        shipSel = null;
      } catch (e) {
        shipResult = { url: null, count: 0, failed: [{ sale: { title: "—" }, error: e.message }] };
      }
      shipBusy = "";
      render();
    } }, shipBusy ? "⏳ " + shipBusy : `🖨 Préparer ${shipSel.size || ""} bordereau(x)`.replace("  ", " "));

    add(body,
      el("p", { class: "muted" }, "Récupère les bordereaux de tes ventes à expédier et les réunit dans un seul PDF, prêt à imprimer."),
      shipResult && shipResult.url ? el("a", { class: "btn primary big", href: shipResult.url, target: "_blank", rel: "noopener", download: `bordereaux-${new Date().toISOString().slice(0, 10)}.pdf` },
        `📄 Ouvrir le PDF (${shipResult.count} bordereau${shipResult.count > 1 ? "x" : ""})`) : null,
      shipResult && shipResult.file && canShareFile(shipResult.file) ? el("button", { class: "btn big", onclick: () => {
        navigator.share({ files: [shipResult.file], title: "Bordereaux" }).catch((e) => { if (e.name !== "AbortError") flash("Partage impossible : " + e.message); });
      } }, "📤 Envoyer vers Labelnize (ou une autre app)") : null,
      shipResult && shipResult.url ? el("p", { class: "muted" }, "Dans le menu Partager, choisis Labelnize (s'il n'apparaît pas : « Plus… », ou « Enregistrer dans Fichiers » puis importe le PDF depuis l'app). Ordre dans le PDF :") : null,
      shipResult && shipResult.order && shipResult.order.length ? el("ol", { class: "order" }, shipResult.order.map((t) => el("li", {}, t.replace(/^\d+\/\d+\s+·\s+/, "")))) : null,
      shipResult && shipResult.failed.length ? el("div", { class: "hint" }, `⚠ ${shipResult.failed.length} échec(s) :`,
        shipResult.failed.map((f) => el("div", {}, `• ${f.sale.title} : ${f.error}`))) : null,
      pending.length
        ? [el("div", { class: "row" },
            el("button", { class: "btn small", onclick: () => { shipSel = new Set(pending.map((s) => String(s.id))); render(); } }, "Tout"),
            el("button", { class: "btn small", onclick: () => { shipSel = new Set(); render(); } }, "Aucun"),
            el("span", { class: "muted" }, `${pending.length} vente(s) à expédier`)),
           list]
        : el("p", { class: "hint" }, "Aucune vente en attente d'envoi. Si tu viens de vendre, synchronise tes ventes."),
      settingsRow([
        el("label", { class: "field" }, "Format d'impression",
          el("select", { onchange: (e) => store.saveSettings({ labels: { layout: e.target.value } }) },
            Object.entries(LAYOUTS).map(([v, o]) => el("option", { value: v, selected: v === prefs.layout }, o.label)))),
        el("label", { class: "field" }, "Partie du PDF Vinted à garder",
          el("select", { onchange: (e) => store.saveSettings({ labels: { region: e.target.value } }) },
            Object.entries(REGIONS).map(([v, o]) => el("option", { value: v, selected: v === prefs.region }, o.label)))),
      ]),
      checkField("Écrire l'article et l'acheteur sous chaque bordereau", prefs.caption, (v) => store.saveSettings({ labels: { caption: v } })),
      el("p", { class: "muted" }, "Si le bordereau sort tout petit avec beaucoup de blanc, c'est que Vinted le place dans un coin d'une page A4 : choisis la partie à garder (ex. « Quart haut gauche »)."),
      go,
      el("button", { class: "btn small", disabled: !!jobs.state.running, onclick: async () => {
        flash("Synchronisation des ventes…");
        try { await jobs.syncSales(); } catch (e) { flash(e.message); }
        shipSel = null;
        render();
      } }, "↻ Synchroniser les ventes"),
    );
  }

  function canShareFile(file) {
    try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [file] })); } catch (_) { return false; }
  }

  /* ───────── Aide à la mise en ligne ───────── */
  let draft = null;
  let notesValue = "";
  async function viewListing(body) {
    const [s, hasKey] = await Promise.all([store.getSettings(), store.get("aiKey", "").then(Boolean)]);
    const notes = el("textarea", { rows: 4, placeholder: "Ex. : pull Zara laine mérinos, taille M, porté 2 fois, petite bouloche sous le bras, acheté 40 €", oninput: (e) => (notesValue = e.target.value) }, notesValue);
    const usePhotos = el("input", { type: "checkbox", checked: true });
    const btn = el("button", { class: "btn primary", disabled: !hasKey, onclick: async () => {
      btn.disabled = true;
      btn.textContent = "✨ Rédaction en cours…";
      try {
        const images = usePhotos.checked ? await ai.collectPagePhotos(4) : [];
        draft = await ai.draftListing({ notes: notes.value, images });
        draft.photoCount = images.length;
      } catch (e) {
        draft = { error: e.message };
      }
      render();
    } }, "✨ Générer avec l'IA");

    add(body,
      el("p", { class: "muted" }, "Ajoute tes photos dans le formulaire « Vendre » de Vinted, écris quelques notes, et l'IA rédige le titre, la description et un prix conseillé."),
      hasKey ? null : el("p", { class: "hint" }, "Ajoute ta clé API Claude dans ⚙ Options pour activer la rédaction."),
      el("label", { class: "field" }, "Tes notes (marque, taille, état, défauts, mesures…)", notes),
      el("label", { class: "check" }, usePhotos, "Utiliser les photos affichées sur la page"),
      btn,
      draft ? draftCard(draft) : null,
      el("h4", {}, "🧩 Blocs à ajouter"),
      el("p", { class: "muted" }, "Ajoute un bloc à la fin de la description (modifiable dans ⚙ Options)."),
      s.listingTemplates.map((t) => el("button", { class: "tpl", onclick: () => appendDescription(t.body) }, el("strong", {}, t.name), el("span", {}, t.body))),
    );
  }

  function draftCard(d) {
    if (d.error) return el("p", { class: "err" }, "⚠ " + d.error);
    const line = (label, v) => (v ? el("div", { class: "kv" }, el("span", {}, label), el("b", {}, v)) : null);
    return el("div", { class: "card" },
      el("p", { class: "card-title" }, d.title),
      el("p", { class: "card-text" }, d.description),
      line("Prix conseillé", d.suggested_price ? `${d.suggested_price} €` : ""),
      line("Marque", d.brand), line("Catégorie", d.category), line("Taille", d.size), line("État", d.condition),
      d.tips ? el("p", { class: "hint" }, "💡 " + d.tips) : null,
      d.photoCount === 0 ? el("p", { class: "muted" }, "Rédigé sans photo : vérifie bien les infos.") : null,
      el("div", { class: "row" },
        el("button", { class: "btn small primary", onclick: () => fillListingForm(d) }, "⤵ Remplir le formulaire"),
        el("button", { class: "btn small", onclick: () => copy(`${d.title}\n\n${d.description}`) }, "📋 Copier"),
        el("button", { class: "btn small", onclick: () => { draft = null; render(); } }, "Effacer")));
  }

  const FORM = {
    title: 'input[name="title"], #title, input[data-testid*="title"]',
    description: 'textarea[name="description"], #description, textarea[data-testid*="description"]',
    price: 'input[name="price"], #price, input[data-testid*="price"]',
  };
  function fillListingForm(d) {
    let n = 0;
    const put = (sel, v) => { const f = v !== "" && v != null && document.querySelector(sel); if (f && setNative(f, String(v))) n++; };
    put(FORM.title, d.title);
    put(FORM.description, d.description);
    if (d.suggested_price) put(FORM.price, d.suggested_price);
    if (n) flash(`${n} champ(s) rempli(s) — complète catégorie, taille et état`);
    else copy(`${d.title}\n\n${d.description}`, "Formulaire introuvable : texte copié");
  }
  function appendDescription(text) {
    const f = document.querySelector(FORM.description);
    if (f && setNative(f, (f.value.trim() ? f.value.trimEnd() + "\n\n" : "") + text)) flash("Bloc ajouté à la description");
    else copy(text);
  }

  function setNative(field, value) {
    const proto = field.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : field.tagName === "INPUT" ? HTMLInputElement.prototype : null;
    if (!proto) return false;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }
  function copy(text, msg = "Copié dans le presse-papiers") {
    Promise.resolve(navigator.clipboard && navigator.clipboard.writeText(text)).then(() => flash(msg), () => flash("Copie impossible"));
  }

  /* ───────── Journal ───────── */
  async function viewJournal(body) {
    const [logs, q, s] = await Promise.all([store.get("logs", []), store.today(), store.getSettings()]);
    body.append(
      el("div", { class: "quotas" }, Object.entries(q).map(([k, v]) =>
        el("div", { class: "quota" }, el("b", {}, String(v)), el("small", {}, ({ republish: "republications", favMessage: "messages", offer: "offres", ai: "appels IA", aiReply: "réponses IA", postSale: "après-vente", label: "bordereaux" })[k] || k)))),
      el("button", { class: "btn small", onclick: () => chrome.runtime.sendMessage({ type: "vp:openDashboard" }) }, "📊 Ouvrir le tableau de bord"),
      settingsRow([
        numberField("Délai min (s)", s.minDelaySec, (v) => store.saveSettings({ minDelaySec: v }), 1, 600),
        numberField("Délai max (s)", s.maxDelaySec, (v) => store.saveSettings({ maxDelaySec: v }), 1, 900),
      ]),
      el("div", { class: "logs" }, logs.length ? logs.map((l) =>
        el("div", { class: "log " + l.level }, el("time", {}, new Date(l.t).toLocaleTimeString("fr-FR")), l.text)) : el("p", { class: "muted" }, "Aucune activité pour l'instant.")),
      el("button", { class: "btn small", onclick: async () => { await store.set("logs", []); render(); } }, "Vider le journal"),
      diagnostic(),
    );
  }

  /** Adresses d'API apprises et vues : à copier pour signaler un problème */
  let diagOpen = false, diagReport = "";
  function diagnostic() {
    const l = api.learned();
    const seen = api.seenApi();
    const text = [
      "Notifications : " + (l.notifications || "par défaut (pas encore apprise)"),
      "Ventes : " + (l.soldOrders || "par défaut (pas encore apprise)"),
      "Bordereaux : " + (l.label || "par défaut (pas encore apprise)"),
      "Appels de Vinted vus sur cette page :", ...(seen.length ? seen : ["(aucun)"]),
    ].join("\n");
    const box = el("details", { class: "diag", open: diagOpen, ontoggle: (e) => (diagOpen = e.target.open) },
      el("summary", {}, "🔧 Diagnostic des adresses Vinted"),
      el("pre", {}, diagReport || text),
      el("div", { class: "row" },
        el("button", { class: "btn small", onclick: (e) => copy(e.target.closest(".diag").querySelector("pre").textContent) }, "📋 Copier"),
        el("button", { class: "btn small", onclick: async () => { await api.forget(); flash("Adresses oubliées"); render(); } }, "Oublier les adresses apprises"),
        el("button", { class: "btn small", onclick: async (e) => {
          diagReport = "Analyse en cours…";
          render();
          try { diagReport = await api.analyzeNotificationsPage(); } catch (err) { diagReport = "Erreur : " + err.message; }
          render();
        } }, "🔍 Analyser la page Notifications"),
        diagReport ? el("button", { class: "btn small", onclick: () => { diagReport = ""; render(); } }, "Revenir aux adresses") : null));
    return box;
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
  function textSetting(label, value, save) {
    const ta = el("textarea", { rows: 3, onchange: async (e) => { await save(e.target.value); flash("Enregistré"); } }, value);
    return el("label", { class: "field" }, label, ta);
  }
  /** append() qui aplatit les listes et ignore null */
  const add = (parent, ...kids) => { for (const k of kids.flat()) if (k != null) parent.append(k); };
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
