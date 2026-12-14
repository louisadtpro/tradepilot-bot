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
