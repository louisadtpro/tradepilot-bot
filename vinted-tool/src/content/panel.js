/* VintPilot — panneau intégré à Vinted (Shadow DOM, isolé du CSS du site)
 *
 * Organisation : 5 onglets en bas (Accueil, Annonces, Acheteurs, Envois, Journal).
 * Annonces et Acheteurs ont des sous-parties (contrôle segmenté).
 * L'accueil montre ce qui tourne tout seul, ce qui attend, et l'activité récente.
 */
(function (root) {
  if (window.top !== window || document.getElementById("vintpilot-host")) return;
  const { core, store, jobs, api, ai, brand } = root.VP;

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

  /* ───────── Construction du DOM ───────── */
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (k === "class") n.className = v;
      else if (v === true) n.setAttribute(k, "");
      else if (v !== false && v != null) n.setAttribute(k, v);
    }
    add(n, kids);
    return n;
  };
  /** append() qui aplatit les listes et ignore null/false */
  function add(parent, ...kids) {
    for (const k of kids.flat(3)) if (k != null && k !== false) parent.append(k.nodeType ? k : document.createTextNode(String(k)));
    return parent;
  }
  const ico = (name, size = 20) => brand.iconEl(name, size);
  const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

  /* ───────── Bouton flottant : cintre + anneau de progression + pastille ───────── */
  const R = 31, C = 2 * Math.PI * R;
  const ring = el("span", {});
  ring.innerHTML = `<svg class="ring" viewBox="0 0 68 68" aria-hidden="true"><circle class="track" cx="34" cy="34" r="${R}"/><circle class="done" cx="34" cy="34" r="${R}" stroke-dasharray="${C}" stroke-dashoffset="${C}"/></svg>`;
  const markEl = el("span", {});
  markEl.innerHTML = brand.mark(28);
  const badge = el("span", { class: "badge", hidden: true });
  const fab = el("button", { class: "fab", "aria-label": "Ouvrir VintPilot", "aria-expanded": "false", onclick: () => toggle() },
    ring.firstChild, markEl.firstChild, badge);
  const panel = el("section", { class: "panel hidden", role: "dialog", "aria-label": "VintPilot" });
  shadow.append(fab, panel);

  function updateFab() {
    const run = jobs.state.running;
    const { done = 0, total = 0 } = jobs.state.progress || {};
    fab.classList.toggle("busy", !!run);
    const frac = run ? (total ? Math.max(.04, done / total) : .08) : 0;
    fab.querySelector(".done").style.strokeDashoffset = String(C * (1 - frac));
    fab.setAttribute("aria-label", run ? `VintPilot : ${run}, ${done} sur ${total}` : "Ouvrir VintPilot");
  }
  async function updateBadge() {
    try {
      const n = (await root.VP.labels.pendingShipments()).filter((s) => !s.labelPrintedAt).length;
      badge.hidden = !n;
      badge.textContent = String(n);
      badge.title = `${plural(n, "bordereau", "bordereaux")} à imprimer`;
    } catch (_) {}
  }

  /* ───────── Navigation ───────── */
  const TABS = [
    ["home", "Accueil", "home"],
    ["listings", "Annonces", "tag"],
    ["buyers", "Acheteurs", "people"],
    ["shipping", "Envois", "box"],
    ["journal", "Journal", "list"],
  ];
  const SUBS = {
    listings: [["republish", "Republier"], ["draft", "Rédiger"]],
    buyers: [["favorites", "Favoris"], ["offers", "Offres"], ["messages", "Messages"]],
  };
  let tab = "home";
  const sub = { listings: "republish", buyers: "favorites" };
  /** Aller à un onglet (et éventuellement à une sous-partie) */
  function go(t, s) {
    tab = t;
    if (s) sub[t] = s;
    render();
    const b = panel.querySelector(".body");
    if (b) b.scrollTop = 0;
  }

  function toggle(force) {
    const show = force !== undefined ? force : panel.classList.contains("hidden");
    panel.classList.toggle("hidden", !show);
    fab.setAttribute("aria-expanded", String(show));
    if (show) render().then(() => { const h = panel.querySelector(".titles strong"); if (h) h.focus({ preventScroll: true }); });
  }
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { toggle(false); fab.focus(); } });

  /* ───────── Rendu ───────── */
  let renderId = 0;
  async function render() {
    const id = ++renderId;
    const running = jobs.state.running;
    const { done = 0, total = 0 } = jobs.state.progress || {};
    const body = el("main", { class: "body" });
    const head = el("header", { class: "head" },
      el("span", { class: "mark" }, brand.logoEl(38)),
      el("div", { class: "titles" },
        el("strong", { tabindex: "-1" }, "VintPilot"),
        el("span", { class: "state" + (running ? " busy" : "") }, running ? `${running} : ${done} sur ${total}` : "Prêt")),
      iconButton("chart", "Tableau de bord", () => chrome.runtime.sendMessage({ type: "vp:openDashboard" })),
      iconButton("gear", "Réglages", () => chrome.runtime.sendMessage({ type: "vp:openOptions" })),
      iconButton("close", "Fermer", () => toggle(false)));
    const runbar = running ? el("div", { class: "runbar" },
      el("span", { class: "what" }, `${running} en cours`),
      el("button", { class: "btn small danger", onclick: () => jobs.stop() }, ico("stop", 14), "Arrêter"),
      el("div", { class: "bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(total || 1), "aria-valuenow": String(done) },
        el("i", { style: `width:${total ? Math.round((done / total) * 100) : 5}%` }))) : null;
    const tabbar = el("nav", { class: "tabbar", "aria-label": "Sections" }, TABS.map(([t, label, icon]) =>
      el("button", { class: "tab" + (t === tab ? " active" : ""), "aria-current": t === tab ? "page" : false, onclick: () => go(t) },
        ico(icon, 22), el("span", {}, label))));

    const views = { home: viewHome, listings: viewListings, buyers: viewBuyers, shipping: viewShipping, journal: viewJournal };
    try {
      await views[tab](body);
    } catch (e) {
      body.replaceChildren(el("p", { class: "err" }, e.message));
    }
    if (id !== renderId) return; // un rendu plus récent est passé entre-temps
    panel.replaceChildren(...[head, runbar, body, tabbar].filter(Boolean));
    updateFab();
  }

  function subNav(t) {
    return el("div", { class: "seg", role: "tablist" }, SUBS[t].map(([s, label]) =>
      el("button", { class: "seg-btn" + (sub[t] === s ? " active" : ""), role: "tab", "aria-selected": String(sub[t] === s), onclick: () => go(t, s) }, label)));
  }

  /* ───────── Accueil ───────── */
  async function viewHome(body) {
    const [s, q, logs, hasKey, pending] = await Promise.all([
      store.getSettings(), store.today(), store.get("logs", []), store.get("aiKey", "").then(Boolean),
      root.VP.labels.pendingShipments().catch(() => []),
    ]);
    const toPrint = pending.filter((p) => !p.labelPrintedAt).length;
    const startOfDay = new Date().setHours(0, 0, 0, 0);
    const errorsToday = logs.filter((l) => l.level === "error" && l.t >= startOfDay).length;

    const autoRow = (icon, title, detail, on, save, onOpen, disabled) => el("div", { class: "line" },
      el("span", { class: "glyph" }, ico(icon)),
      el("button", { class: "text", style: "border:none;background:none;padding:0;text-align:left", onclick: onOpen },
        el("b", {}, title), el("span", {}, detail)),
      switchEl(title, on, save, disabled));

    const todo = [
      toPrint ? todoRow("printer", plural(toPrint, "bordereau à imprimer", "bordereaux à imprimer"), "Les réunir dans un seul PDF", () => go("shipping")) : null,
      errorsToday ? todoRow("alert", plural(errorsToday, "erreur aujourd'hui", "erreurs aujourd'hui"), "Voir ce qui a bloqué", () => go("journal"), "bad") : null,
    ].filter(Boolean);

    add(body,
      el("button", { class: "studio-cta", onclick: openStudio },
        el("span", { class: "cta-art" }, ico("camera", 24)),
        el("span", { class: "text" }, el("b", {}, "Créer des annonces"), el("span", {}, "Tes photos deviennent des annonces, rédigées par l'IA")),
        el("span", { class: "go" }, ico("chevron", 18))),
      group("Aujourd'hui", null, el("div", { "data-live": "today" }, todayGrid(q))),
      group("Automatique", null, el("div", { class: "group-body" },
        autoRow("heart", "Favoris", `Un message à chaque nouveau favori, toutes les ${s.favorites.pollMinutes} min`, s.favorites.enabled,
          (v) => store.saveSettings({ favorites: { enabled: v } }).then(syncAlarm), () => go("buyers", "favorites")),
        autoRow("offer", "Offres", `Accepte dès ${s.offers.autoAcceptPct} %, contre-offre à ${s.offers.counterPct} %`, s.offers.enabled,
          (v) => store.saveSettings({ offers: { enabled: v } }).then(syncAlarm), () => go("buyers", "offers")),
        autoRow("chat", "Réponses IA", hasKey ? "Répond seule aux questions simples" : "Ajoute ta clé Claude dans les réglages", s.ai.autoReply,
          (v) => store.saveSettings({ ai: { autoReply: v } }).then(syncAlarm), () => go("buyers", "messages"), !hasKey),
        autoRow("gift", "Après la vente", "Merci, puis demande d'avis", s.postSale.enabled,
          (v) => store.saveSettings({ postSale: { enabled: v, since: v ? Date.now() : s.postSale.since } }).then(() => { if (v) flash("Activé pour les prochaines ventes"); }),
          () => go("buyers", "messages"))),
        "Les automatismes tournent tant qu'un onglet Vinted reste ouvert."),
      todo.length ? group("À faire", null, el("div", { class: "group-body" }, todo)) : null,
      group("Activité récente", el("button", { class: "btn ghost small", onclick: () => go("journal") }, "Tout voir"),
        el("div", { "data-live": "activity" }, activity(logs))),
    );
  }
  function todayGrid(q) {
    const num = (v) => el("b", { class: v ? "" : "zero" }, String(v || 0));
    return el("div", { class: "today" },
      el("div", {}, num(q.republish), el("span", {}, "republiées")),
      el("div", {}, num(q.favMessage), el("span", {}, "messages")),
      el("div", {}, num(q.offer), el("span", {}, "offres")),
      el("div", {}, num(q.aiReply), el("span", {}, "réponses IA")));
  }
  const activity = (logs) => logs.length ? logList(logs.slice(0, 4)) : el("div", { class: "empty" }, "Rien pour l'instant. Lance une action depuis Annonces ou Acheteurs.");
  function todoRow(icon, title, detail, onClick, tone = "warn") {
    return el("button", { class: "line", onclick: onClick },
      el("span", { class: "glyph " + tone }, ico(icon)),
      el("span", { class: "text" }, el("b", {}, title), el("span", {}, detail)),
      el("span", { class: "go" }, ico("chevron", 18)));
  }

  /* ───────── Annonces ───────── */
  async function viewListings(body) {
    body.append(subNav("listings"));
    return sub.listings === "draft" ? viewDraft(body) : viewRepublish(body);
  }

  let selected = new Set();
  async function viewRepublish(body) {
    const s = await store.getSettings();
    const loading = el("p", { class: "muted" }, "Chargement du dressing…");
    body.append(loading);
    const items = await jobs.items();
    loading.remove();
    const minDays = s.republish.minDaysOnline;
    const launch = el("button", { class: "btn primary wide", onclick: () => {
      const chosen = items.filter((i) => selected.has(i.id));
      if (!chosen.length) return flash("Coche au moins une annonce");
      if (!confirm(`Republier ${plural(chosen.length, "annonce", "annonces")} ? Chaque annonce est recréée avec ses photos, puis l'ancienne est ${s.republish.deleteOld ? "supprimée" : "gardée"}.`)) return;
      selected.clear();
      jobs.republish(chosen).catch((e) => store.log("error", e.message));
      go("journal");
    } });
    const count = el("span", {});
    const refresh = () => {
      const n = selected.size;
      count.textContent = `${n} sur ${items.length}`;
      launch.replaceChildren(ico("refresh", 18), n ? `Republier ${plural(n, "annonce", "annonces")}` : "Republier");
      launch.disabled = !n || !!jobs.state.running;
    };

    const list = el("div", { class: "items" }, items.map((it) => {
      const age = core.daysSince(it.createdAt);
      return el("label", { class: "item" + (age < minDays ? " fresh" : "") },
        el("input", { type: "checkbox", checked: selected.has(it.id), "aria-label": it.title, onchange: (e) => { e.target.checked ? selected.add(it.id) : selected.delete(it.id); refresh(); } }),
        it.thumb ? el("img", { src: it.thumb, alt: "", loading: "lazy" }) : el("span", { class: "noimg" }),
        el("span", { class: "it-text" },
          el("span", { class: "it-title" }, it.title),
          el("span", { class: "it-meta" },
            el("span", { class: "price" }, `${it.price} €`),
            el("span", {}, plural(it.favourites || 0, "favori", "favoris")),
            el("span", {}, plural(it.views || 0, "vue", "vues")),
            isFinite(age) ? el("span", {}, `${Math.floor(age)} j`) : null)));
    }));
    refresh();

    add(body,
      el("p", { class: "lead" }, "Remets tes annonces en tête des résultats : chaque annonce est recréée avec ses photos."),
      el("div", { class: "chips" },
        el("button", { class: "chip", onclick: () => { selected = new Set(items.map((i) => i.id)); render(); } }, "Toutes"),
        el("button", { class: "chip", title: `En ligne depuis ${minDays} jours ou plus`, onclick: () => { selected = new Set(items.filter((i) => core.daysSince(i.createdAt) >= minDays).map((i) => i.id)); render(); } }, `Plus de ${minDays} j`),
        el("button", { class: "chip", onclick: () => { selected.clear(); render(); } }, "Aucune"),
        el("span", { class: "count" }, count,
          iconButton("refresh", "Recharger le dressing", async () => { await jobs.items(true); render(); }))),
      items.length ? list : el("div", { class: "empty" }, "Aucune annonce en ligne."),
      group("Réglages", null, el("div", { class: "group-body" },
        el("div", { class: "pad" }, el("div", { class: "fields" },
          numberField("Changer le prix de", s.republish.priceChangePct, "%", (v) => store.saveSettings({ republish: { priceChangePct: v } }), -50, 50),
          numberField("Annonces anciennes dès", s.republish.minDaysOnline, "jours", (v) => store.saveSettings({ republish: { minDaysOnline: v } }).then(render), 0, 365))),
        switchLine("Supprimer l'ancienne annonce", "Sinon elle reste en ligne en double", s.republish.deleteOld, (v) => store.saveSettings({ republish: { deleteOld: v } }))),
        "Un prix négatif baisse le prix à chaque republication (ex. −5 %)."),
      el("div", { class: "actionbar" }, launch),
    );
  }

  let draft = null;
  let notesValue = "";
  async function viewDraft(body) {
    const [s, hasKey] = await Promise.all([store.getSettings(), store.get("aiKey", "").then(Boolean)]);
    const notes = el("textarea", { class: "input", rows: 4, placeholder: "Ex. : écharpe Burberry vintage, 100 % laine d'agneau, 30 × 160 cm, petite tache au bout, achetée 40 €", oninput: (e) => (notesValue = e.target.value) }, notesValue);
    body.append(el("button", { class: "studio-cta slim", onclick: openStudio },
      el("span", { class: "cta-art" }, ico("layers", 20)),
      el("span", { class: "text" }, el("b", {}, "Plusieurs articles ?"), el("span", {}, "Le Studio range tes photos et rédige tout d'un coup")),
      el("span", { class: "go" }, ico("chevron", 18))));
    const usePhotos = el("input", { type: "checkbox", checked: true, class: "check-input" });
    const btn = el("button", { class: "btn primary wide", disabled: !hasKey, onclick: async () => {
      btn.disabled = true;
      btn.replaceChildren(ico("wand", 18), "Rédaction en cours…");
      try {
        const images = usePhotos.checked ? await ai.collectPagePhotos(4) : [];
        draft = await ai.draftListing({ notes: notes.value, images });
        draft.photoCount = images.length;
      } catch (e) {
        draft = { error: e.message };
      }
      render();
    } }, ico("wand", 18), "Générer avec l'IA");

    add(body,
      el("p", { class: "lead" }, "Ajoute tes photos dans le formulaire « Vendre » de Vinted, écris quelques notes : l'IA propose le titre, la description et un prix."),
      hasKey ? null : el("p", { class: "info" }, "Pour utiliser l'IA, ajoute ta clé Claude dans les réglages."),
      el("label", { class: "field" }, "Tes notes : marque, taille, état, défauts, mesures", notes),
      el("label", { class: "tick" }, usePhotos, "Utiliser les photos affichées sur la page"),
      btn,
      draft ? draftCard(draft) : null,
      group("Blocs à ajouter", null, el("div", { class: "group-body" },
        s.listingTemplates.map((t) => el("button", { class: "tpl", onclick: () => appendDescription(t.body) }, el("strong", {}, t.name), el("span", {}, t.body)))),
        "Ajoute le bloc à la fin de la description. Modifiables dans les réglages."),
    );
  }

  function draftCard(d) {
    if (d.error) return el("p", { class: "err" }, d.error);
    const pairs = [["Prix conseillé", d.suggested_price ? `${d.suggested_price} €` : ""], ["Marque", d.brand], ["Catégorie", d.category], ["Taille", d.size], ["État", d.condition]].filter(([, v]) => v);
    return el("div", { class: "card" },
      el("p", { class: "card-title" }, d.title),
      el("p", { class: "card-text" }, d.description),
      pairs.length ? el("div", { class: "kv" }, pairs.map(([k, v]) => [el("span", {}, k), el("b", {}, v)])) : null,
      d.tips ? el("p", { class: "info" }, d.tips) : null,
      d.photoCount === 0 ? el("p", { class: "muted" }, "Rédigé sans photo : vérifie bien les infos.") : null,
      el("div", { class: "row" },
        el("button", { class: "btn primary small", onclick: () => fillListingForm(d) }, ico("insert", 16), "Remplir le formulaire"),
        el("button", { class: "btn small", onclick: () => copy(`${d.title}\n\n${d.description}`) }, ico("copy", 16), "Copier"),
        el("button", { class: "btn ghost small", onclick: () => { draft = null; render(); } }, "Effacer")));
  }

  /* ───────── Acheteurs ───────── */
  async function viewBuyers(body) {
    body.append(subNav("buyers"));
    if (sub.buyers === "offers") return viewOffers(body);
    if (sub.buyers === "messages") return viewMessages(body);
    return viewFavorites(body);
  }

  async function viewFavorites(body) {
    const [s, q] = await Promise.all([store.getSettings(), store.today()]);
    const tpl = el("textarea", { class: "input", rows: 5, "aria-label": "Message envoyé" }, s.favorites.template);
    add(body,
      el("p", { class: "lead" }, "Écris à chaque personne qui ajoute un de tes articles en favori, avec une offre si tu veux."),
      group(null, null, el("div", { class: "group-body" },
        switchLine("Écrire automatiquement", `Vérifie tes notifications toutes les ${s.favorites.pollMinutes} min`, s.favorites.enabled, (v) => store.saveSettings({ favorites: { enabled: v } }).then(syncAlarm)),
        switchLine("Joindre une offre", `−${s.favorites.offerDiscountPct} % sur le prix affiché`, s.favorites.sendOffer, (v) => store.saveSettings({ favorites: { sendOffer: v } })),
        el("div", { class: "pad" }, el("div", { class: "fields" },
          numberField("Vérifier toutes les", s.favorites.pollMinutes, "min", (v) => store.saveSettings({ favorites: { pollMinutes: v } }).then(syncAlarm), 5, 120),
          numberField("Remise de l'offre", s.favorites.offerDiscountPct, "%", (v) => store.saveSettings({ favorites: { offerDiscountPct: v } }), 1, 80))))),
      group("Message", null, el("div", { class: "group-body" }, el("div", { class: "pad" },
        tpl,
        varChips(tpl),
        el("button", { class: "btn small", onclick: async () => { await store.saveSettings({ favorites: { template: tpl.value } }); flash("Message enregistré"); } }, "Enregistrer le message")))),
      el("p", { class: "note" }, `Aujourd'hui : ${plural(q.favMessage, "message envoyé", "messages envoyés")}, ${plural(q.offer, "offre", "offres")}. VintPilot lit tes favoris dans les notifications de Vinted : ouvre la cloche de temps en temps pour qu'il les voie.`),
      el("div", { class: "actionbar" },
        el("button", { class: "btn primary wide", disabled: !!jobs.state.running, onclick: () => { jobs.processFavorites({ manual: true }); go("journal"); } }, ico("play", 16), "Traiter les favoris maintenant")),
    );
  }

  async function viewOffers(body) {
    const s = await store.getSettings();
    const o = s.offers;
    const ex = core.decideOffer(20, 15, o);
    const outcome = ({ accept: "acceptée", counter: `contre-offre à ${ex.price} €`, decline: "refusée", ignore: "ignorée" })[ex.action];
    add(body,
      el("p", { class: "lead" }, "Réponds aux offres reçues selon tes règles, en pourcentage du prix affiché."),
      group(null, null, el("div", { class: "group-body" },
        switchLine("Répondre automatiquement", "Accepter, contre-proposer ou refuser", o.enabled, (v) => store.saveSettings({ offers: { enabled: v } }).then(syncAlarm)),
        el("div", { class: "pad" }, el("div", { class: "fields" },
          numberField("Accepter dès", o.autoAcceptPct, "%", (v) => store.saveSettings({ offers: { autoAcceptPct: v } }).then(render), 1, 100),
          numberField("Contre-offre à", o.counterPct, "%", (v) => store.saveSettings({ offers: { counterPct: v } }).then(render), 1, 100),
          numberField("Refuser sous", o.minAcceptPct, "%", (v) => store.saveSettings({ offers: { minAcceptPct: v } }).then(render), 0, 100))))),
      el("p", { class: "info" }, `Exemple : article à 20 €, offre à 15 € : ${outcome}.`),
      el("div", { class: "actionbar" },
        el("button", { class: "btn primary wide", disabled: !!jobs.state.running, onclick: () => { jobs.processOffers({ manual: true }); go("journal"); } }, ico("play", 16), "Traiter les offres maintenant")),
    );
  }

  let suggestion = null; // { convId, text, reason, error }
  async function viewMessages(body) {
    const [s, hasKey] = await Promise.all([store.getSettings(), store.get("aiKey", "").then(Boolean)]);
    const convId = (location.pathname.match(/\/inbox\/(\d+)/) || [])[1];
    const suggestBtn = el("button", { class: "btn primary wide", disabled: !hasKey || !convId, onclick: async () => {
      suggestBtn.disabled = true;
      suggestBtn.replaceChildren(ico("wand", 18), "L'IA lit la conversation…");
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
    } }, ico("wand", 18), "Suggérer une réponse");

    add(body,
      group("Assistant IA", null, el("div", { class: "group-body" },
        el("div", { class: "pad" },
          hasKey ? null : el("p", { class: "info" }, "Ajoute ta clé Claude dans les réglages pour activer l'assistant."),
          el("p", { class: "muted" }, convId ? "L'IA lit la conversation ouverte et écrit une réponse dans la zone de message. Relis-la avant d'envoyer." : "Ouvre une conversation dans ta messagerie Vinted pour demander une suggestion."),
          suggestBtn,
          suggestion && suggestion.convId === convId ? suggestionCard(suggestion) : null),
        switchLine("Répondre seule aux messages non lus", "Elle te laisse la main pour un litige, un colis ou une photo à prendre", s.ai.autoReply, (v) => store.saveSettings({ ai: { autoReply: v } }).then(syncAlarm), !hasKey),
        el("div", { class: "pad" },
          el("button", { class: "btn small", disabled: !hasKey || !!jobs.state.running, onclick: () => { jobs.processAiReplies({ manual: true }); go("journal"); } }, ico("play", 14), "Traiter les messages non lus maintenant")))),

      group("Après la vente", null, el("div", { class: "group-body" },
        switchLine("Envoyer les messages après vente", "Un merci dès la vente, puis une demande d'avis", s.postSale.enabled, (v) =>
          store.saveSettings({ postSale: { enabled: v, since: v ? Date.now() : s.postSale.since } }).then(() => { if (v) flash("Activé pour les prochaines ventes"); })),
        el("div", { class: "pad" },
          textSetting("Remerciement", s.postSale.thankTemplate, (v) => store.saveSettings({ postSale: { thankTemplate: v } })),
          textSetting("Demande d'avis", s.postSale.reviewTemplate, (v) => store.saveSettings({ postSale: { reviewTemplate: v } })),
          el("div", { class: "fields" },
            numberField("Demander l'avis après", s.postSale.reviewDelayHours, "h", (v) => store.saveSettings({ postSale: { reviewDelayHours: v } }), 0, 240))))),

      group("Réponses rapides", el("button", { class: "btn ghost small", onclick: () => chrome.runtime.sendMessage({ type: "vp:openOptions" }) }, "Modifier"),
        el("div", { class: "group-body" }, s.templates.map((t) => el("button", { class: "tpl", onclick: () => insertReply(t.body) }, el("strong", {}, t.name), el("span", {}, t.body)))),
        "Touche un modèle pour l'écrire dans la conversation ouverte (ou le copier)."),
    );
  }

  function suggestionCard(sg) {
    if (!sg.text) return el("p", { class: sg.error ? "err" : "hint" }, sg.error ? sg.reason : `À toi de répondre : ${sg.reason || ""}`);
    return el("div", { class: "card" },
      el("p", { class: "card-text" }, sg.text),
      el("div", { class: "row" },
        el("button", { class: "btn small", onclick: () => insertText(sg.text) }, ico("insert", 16), "Réécrire dans la conversation"),
        el("button", { class: "btn small", onclick: () => copy(sg.text) }, ico("copy", 16), "Copier")));
  }

  /* ───────── Envois : bordereaux en un clic ───────── */
  let shipSel = null;      // ids cochés (null = sélection par défaut)
  let shipResult = null;   // { url, count, failed, file, order }
  let shipBusy = "";
  async function viewShipping(body) {
    const { LAYOUTS, REGIONS, captionOf } = root.VP.labels;
    const [pending, s] = await Promise.all([root.VP.labels.pendingShipments(), store.getSettings()]);
    const prefs = s.labels;
    if (shipSel === null) shipSel = new Set(pending.filter((p) => !p.labelPrintedAt).map((p) => String(p.id)));

    const go2 = el("button", { class: "btn primary wide", disabled: !!shipBusy || !pending.length, onclick: async () => {
      const chosen = pending.filter((p) => shipSel.has(String(p.id)));
      if (!chosen.length) return flash("Coche au moins une vente");
      if (shipResult && shipResult.url) URL.revokeObjectURL(shipResult.url);
      shipResult = null;
      shipBusy = "Préparation…";
      render();
      try {
        const r = await root.VP.labels.buildPdf(chosen, { ...prefs, onProgress: (i, n) => {
          shipBusy = `Bordereau ${i + 1} sur ${n}…`;
          const b = panel.querySelector(".actionbar .btn.primary");
          if (b && tab === "shipping") b.textContent = shipBusy;
        } });
        const fileName = `bordereaux-${new Date().toISOString().slice(0, 10)}.pdf`;
        shipResult = {
          url: r.bytes ? URL.createObjectURL(new Blob([r.bytes], { type: "application/pdf" })) : null,
          count: r.ok.length, failed: r.failed,
          file: r.bytes ? new File([r.bytes], fileName, { type: "application/pdf" }) : null,
          order: r.ok.map((o) => captionOf(o.sale, o.n - 1, r.ok.length)),
        };
        for (const f of r.failed) await store.log("error", `Bordereau « ${f.sale.title} » : ${f.error}`);
        if (r.ok.length) await store.log("ok", `${plural(r.ok.length, "bordereau prêt", "bordereaux prêts")} à imprimer`);
        shipSel = null;
        updateBadge();
      } catch (e) {
        shipResult = { url: null, count: 0, failed: [{ sale: { title: "—" }, error: e.message }] };
      }
      shipBusy = "";
      render();
    } }, shipBusy || [ico("printer", 18), shipSel.size ? `Préparer ${plural(shipSel.size, "bordereau", "bordereaux")}` : "Préparer les bordereaux"]);

    const result = shipResult ? el("div", { class: "result" },
      shipResult.failed.length ? el("div", { class: "hint" }, `${plural(shipResult.failed.length, "échec", "échecs")} :`,
        shipResult.failed.map((f) => el("span", {}, `${f.sale.title} : ${f.error}`))) : null,
      shipResult.url ? el("a", { class: "btn primary big", href: shipResult.url, target: "_blank", rel: "noopener", download: `bordereaux-${new Date().toISOString().slice(0, 10)}.pdf` },
        ico("doc", 18), `Ouvrir le PDF (${plural(shipResult.count, "bordereau", "bordereaux")})`) : null,
      shipResult.file && canShareFile(shipResult.file) ? el("button", { class: "btn big", onclick: () => {
        navigator.share({ files: [shipResult.file], title: "Bordereaux" }).catch((e) => { if (e.name !== "AbortError") flash("Partage impossible : " + e.message); });
      } }, ico("share", 18), "Envoyer vers Labelnize ou une autre app") : null,
      shipResult.order && shipResult.order.length ? [
        el("p", { class: "note" }, "Ordre dans le PDF. Dans le menu Partager, choisis Labelnize (sinon « Plus… », ou « Enregistrer dans Fichiers » puis importe le PDF dans l'app)."),
        el("ol", { class: "order" }, shipResult.order.map((t) => el("li", {}, t.replace(/^\d+\/\d+\s+·\s+/, "")))),
      ] : null) : null;

    const list = el("div", { class: "items" }, pending.map((p) => el("label", { class: "ship" },
      el("input", { type: "checkbox", checked: shipSel.has(String(p.id)), "aria-label": p.title, onchange: (e) => { e.target.checked ? shipSel.add(String(p.id)) : shipSel.delete(String(p.id)); } }),
      p.thumb ? el("img", { src: p.thumb, alt: "", loading: "lazy" }) : el("span", { class: "noimg" }),
      el("span", { class: "it-text" },
        el("span", { class: "it-title" }, p.title),
        el("span", { class: "it-meta" },
          p.buyer ? el("span", {}, `pour ${p.buyer}`) : null,
          el("span", {}, new Date(p.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })),
          p.labelPrintedAt ? el("span", { class: "done" }, "déjà imprimé") : null)))));

    add(body,
      el("p", { class: "lead" }, "Réunis les bordereaux de tes ventes à expédier dans un seul PDF, au format de ton imprimante."),
      result,
      pending.length
        ? [el("div", { class: "chips" },
            el("button", { class: "chip", onclick: () => { shipSel = new Set(pending.map((p) => String(p.id))); render(); } }, "Toutes"),
            el("button", { class: "chip", onclick: () => { shipSel = new Set(); render(); } }, "Aucune"),
            el("span", { class: "count" }, plural(pending.length, "vente à expédier", "ventes à expédier"))),
           list]
        : el("div", { class: "empty" }, "Aucune vente en attente d'envoi.",
            el("button", { class: "btn small", disabled: !!jobs.state.running, onclick: syncSales }, ico("refresh", 16), "Synchroniser les ventes")),
      group("Impression", null, el("div", { class: "group-body" },
        el("div", { class: "pad" }, el("div", { class: "fields stack" },
          selectField("Format", prefs.layout, LAYOUTS, (v) => store.saveSettings({ labels: { layout: v } })),
          selectField("Partie du bordereau Vinted", prefs.region, REGIONS, (v) => store.saveSettings({ labels: { region: v } })))),
        switchLine("Écrire l'article et l'acheteur sous chaque bordereau", "Pour savoir quel colis va à qui", prefs.caption, (v) => store.saveSettings({ labels: { caption: v } }))),
        "Bordereau minuscule avec beaucoup de blanc ? Vinted l'a placé dans un coin d'une page A4 : choisis la partie à garder (par exemple « Quart haut gauche »)."),
      pending.length ? el("button", { class: "btn ghost small", disabled: !!jobs.state.running, onclick: syncSales }, ico("refresh", 16), "Synchroniser les ventes") : null,
      el("div", { class: "actionbar" }, go2),
    );
  }
  async function syncSales() {
    flash("Synchronisation des ventes…");
    try { await jobs.syncSales(); } catch (e) { flash(e.message); }
    shipSel = null;
    updateBadge();
    render();
  }
  function canShareFile(file) {
    try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [file] })); } catch (_) { return false; }
  }

  /* ───────── Journal ───────── */
  let onlyErrors = false;
  async function viewJournal(body) {
    const [logs, q] = await Promise.all([store.get("logs", []), store.today()]);
    add(body,
      el("div", { class: "seg", role: "tablist" },
        el("button", { class: "seg-btn" + (onlyErrors ? "" : " active"), role: "tab", "aria-selected": String(!onlyErrors), onclick: () => { onlyErrors = false; render(); } }, "Tout"),
        el("button", { class: "seg-btn" + (onlyErrors ? " active" : ""), role: "tab", "aria-selected": String(onlyErrors), onclick: () => { onlyErrors = true; render(); } }, "Erreurs")),
      el("div", { "data-live": "journal", style: "display:flex;flex-direction:column;gap:10px" }, journalContent(logs, q)),
      el("div", { class: "row" },
        el("button", { class: "btn small", onclick: () => chrome.runtime.sendMessage({ type: "vp:openDashboard" }) }, ico("chart", 16), "Tableau de bord"),
        logs.length ? el("button", { class: "btn ghost small", onclick: async () => { if (confirm("Vider le journal ?")) { await store.set("logs", []); render(); } } }, "Vider le journal") : null),
      diagnostic(),
    );
  }
  function journalContent(logs, q) {
    const shown = onlyErrors ? logs.filter((l) => l.level === "error") : logs;
    const LABELS = { republish: "republications", favMessage: "messages aux favoris", offer: "offres", ai: "appels IA", aiReply: "réponses IA", postSale: "messages après vente", label: "bordereaux" };
    const summary = Object.entries(q).filter(([, v]) => v).map(([k, v]) => `${v} ${LABELS[k] || k}`).join(", ");
    return [
      el("p", { class: "note" }, summary ? `Aujourd'hui : ${summary}.` : "Aucune action aujourd'hui."),
      shown.length ? logList(shown) : el("div", { class: "empty" }, onlyErrors ? "Aucune erreur." : "Aucune activité pour l'instant."),
    ];
  }
  /** Pendant une tâche : on ne redessine que les zones qui changent (pas les boutons sous le doigt) */
  async function liveRefresh() {
    const zones = panel.querySelectorAll("[data-live]");
    if (!zones.length) return;
    const [logs, q] = await Promise.all([store.get("logs", []), store.today()]);
    for (const z of zones) {
      const kind = z.getAttribute("data-live");
      const kids = kind === "today" ? [todayGrid(q)] : kind === "activity" ? [activity(logs)] : journalContent(logs, q);
      z.replaceChildren(...kids);
    }
  }
  function logList(logs) {
    const today = new Date().toDateString();
    return el("div", { class: "logs" }, logs.map((l) => {
      const d = new Date(l.t);
      const when = d.toDateString() === today ? d.toLocaleTimeString("fr-FR") : d.toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      return el("div", { class: "log " + l.level }, el("span", { class: "msg" }, el("time", {}, when), l.text));
    }));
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
    return el("details", { class: "diag", open: diagOpen, ontoggle: (e) => (diagOpen = e.target.open) },
      el("summary", {}, ico("wrench", 16), "Diagnostic des adresses Vinted"),
      el("pre", {}, diagReport || text),
      el("div", { class: "row" },
        el("button", { class: "btn small", onclick: (e) => copy(e.target.closest(".diag").querySelector("pre").textContent) }, ico("copy", 14), "Copier"),
        el("button", { class: "btn small", onclick: async () => {
          diagReport = "Analyse en cours…";
          render();
          try { diagReport = await api.analyzeNotificationsPage(); } catch (err) { diagReport = "Erreur : " + err.message; }
          render();
        } }, "Analyser la page Notifications"),
        el("button", { class: "btn small", disabled: !!jobs.state.running, onclick: async () => {
          diagReport = "Analyse de la page Vendus en cours (jusqu'à 1 minute)…";
          render();
          try { diagReport = await api.analyzeSoldPage(); } catch (err) { diagReport = "Erreur : " + err.message; }
          render();
        } }, "Analyser la page Vendus"),
        diagReport ? el("button", { class: "btn small", onclick: () => { diagReport = ""; render(); } }, "Revenir aux adresses") : null,
        el("button", { class: "btn ghost small", onclick: async () => { await api.forget(); flash("Adresses oubliées"); render(); } }, "Oublier les adresses apprises")));
  }

  /* ───────── Écrire dans la page de Vinted ───────── */
  function insertReply(text) {
    const username = (document.querySelector('[data-testid*="conversation-header"] a, [class*="conversation"] h2') || {}).textContent || "";
    insertText(core.renderTemplate(text, { username: username.trim() }));
  }
  function insertText(value) {
    const box = document.querySelector('textarea[name="reply"], textarea[placeholder]:not([name="description"])');
    if (box && setNative(box, value)) {
      box.focus();
      flash("Réponse écrite : relis-la puis envoie");
    } else copy(value);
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
    if (n) flash(`${plural(n, "champ rempli", "champs remplis")} : complète catégorie, taille et état`);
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
  function copy(text, msg = "Copié") {
    Promise.resolve(navigator.clipboard && navigator.clipboard.writeText(text)).then(() => flash(msg), () => flash("Copie impossible"));
  }

  function openStudio() {
    toggle(false);
    if (root.VP.studio) root.VP.studio.open();
  }

  /* ───────── Petits composants ───────── */
  function iconButton(icon, label, onclick) {
    return el("button", { class: "icon", "aria-label": label, title: label, onclick }, ico(icon, 21));
  }
  function group(title, action, content, note) {
    if (note === true) note = null;
    return el("section", { class: "group" },
      title ? el("h3", { class: "group-title" }, title, action) : null,
      content,
      note ? el("p", { class: "group-note" }, note) : null);
  }
  function switchEl(label, on, save, disabled) {
    const b = el("button", { class: "switch", role: "switch", "aria-checked": String(!!on), "aria-label": label, disabled: !!disabled, onclick: async () => {
      const v = b.getAttribute("aria-checked") !== "true";
      b.setAttribute("aria-checked", String(v));
      await save(v);
    } });
    return b;
  }
  function switchLine(title, detail, on, save, disabled) {
    return el("div", { class: "line" },
      el("span", { class: "text" }, el("b", {}, title), detail ? el("span", {}, detail) : null),
      switchEl(title, on, save, disabled));
  }
  function numberField(label, value, unit, save, min, max) {
    return el("label", { class: "field" }, label, el("span", { class: "box" },
      el("input", { type: "number", inputmode: "numeric", value, min, max, onchange: (e) => {
        const v = Math.min(max, Math.max(min, Number(e.target.value)));
        e.target.value = v;
        save(v);
      } }),
      unit ? el("span", { class: "unit" }, unit) : null));
  }
  function selectField(label, value, options, save) {
    return el("label", { class: "field" }, label, el("span", { class: "box" },
      el("select", { onchange: (e) => save(e.target.value) },
        Object.entries(options).map(([v, o]) => el("option", { value: v, selected: v === value }, o.label)))));
  }
  function textSetting(label, value, save) {
    const ta = el("textarea", { rows: 3, onchange: async (e) => { await save(e.target.value); flash("Enregistré"); } }, value);
    return el("label", { class: "field" }, label, ta, varChips(ta));
  }
  /** Variables à toucher pour les insérer à l'endroit du curseur */
  function varChips(ta) {
    const put = (v) => {
      const start = ta.selectionStart ?? ta.value.length, end = ta.selectionEnd ?? start;
      ta.value = ta.value.slice(0, start) + v + ta.value.slice(end);
      ta.focus();
      ta.selectionStart = ta.selectionEnd = start + v.length;
      ta.dispatchEvent(new Event("change"));
    };
    return el("div", { class: "vars" }, "Insérer :",
      [["{username}", "pseudo"], ["{title}", "article"], ["{price}", "prix"]].map(([v, label]) =>
        el("button", { class: "var", type: "button", title: v, onclick: (e) => { e.preventDefault(); put(v); } }, label)));
  }
  function flash(text) {
    shadow.querySelectorAll(".toast").forEach((t) => t.remove());
    const t = el("div", { class: "toast", role: "status" }, text);
    shadow.append(t);
    setTimeout(() => t.remove(), 2400);
  }
  const syncAlarm = () => chrome.runtime.sendMessage({ type: "vp:syncAlarm" });

  /* ───────── Suivi des tâches en cours ───────── */
  let pendingRender = null;
  jobs.onChange(() => {
    updateFab();
    if (panel.classList.contains("hidden") || pendingRender) return;
    pendingRender = setTimeout(() => {
      pendingRender = null;
      if (!jobs.state.running) render(); // fin de tâche : tout se met à jour (boutons réactivés)
      else { updateRunbar(); liveRefresh(); }
    }, 300);
  });
  function updateRunbar() {
    if (!panel.querySelector(".runbar")) return render();
    const { done = 0, total = 0 } = jobs.state.progress || {};
    const st = panel.querySelector(".titles .state");
    if (st && jobs.state.running) st.textContent = `${jobs.state.running} : ${done} sur ${total}`;
    const bar = panel.querySelector(".runbar .bar i");
    if (bar) bar.style.width = `${total ? Math.round((done / total) * 100) : 5}%`;
  }

  updateFab();
  updateBadge();
  chrome.storage.onChanged && chrome.storage.onChanged.addListener((changes) => { if (changes.sales) updateBadge(); });
  chrome.runtime.onMessage.addListener((msg) => { if (msg && msg.type === "vp:openPanel") toggle(true); });
  root.VP.panel = { open: () => toggle(true), close: () => toggle(false) };
})(globalThis);
