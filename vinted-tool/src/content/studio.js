/* VintPilot Studio — des photos en vrac aux annonces publiées.
 *
 * Quatre étapes, la même appli sur iPhone, iPad et ordinateur :
 *   1. Photos   : tu ajoutes tout un lot de photos
 *   2. Trier    : l'IA les range par article ; tu corriges en touchant ou en glissant
 *   3. Vérifier : l'IA a rédigé chaque annonce ; tu relis, corriges, valides
 *   4. Publier  : file d'attente avec pauses au hasard (ou étalée dans la journée)
 * Plein écran au-dessus de Vinted (Shadow DOM), données dans l'appareil (IndexedDB).
 */
(function (root) {
  if (window.top !== window || root.VP.studio) return;
  const { store, photos, catalog, ai, brand, core } = root.VP;
  const db = photos.db;

  /* ───────── Construction du DOM ───────── */
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (k === "class") n.className = v;
      else if (k === "value" && (tag === "input" || tag === "textarea" || tag === "select")) n.value = v == null ? "" : v;
      else if (v === true) n.setAttribute(k, "");
      else if (v !== false && v != null) n.setAttribute(k, v);
    }
    add(n, kids);
    return n;
  };
  function add(parent, ...kids) {
    for (const k of kids.flat(3)) if (k != null && k !== false) parent.append(k.nodeType ? k : document.createTextNode(String(k)));
    return parent;
  }
  const ico = (name, size = 20) => brand.iconEl(name, size);
  const plural = (n, one, many) => `${n}\u00a0${n > 1 ? many : one}`;
  const euro = (v) => `${Number(v).toLocaleString("fr-FR", { maximumFractionDigits: 2 })}\u00a0€`;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ───────── État ───────── */
  const S = {
    step: "photos",
    photos: new Map(),   // id → photo
    items: [],           // brouillons d'annonces
    sel: new Set(),      // photos sélectionnées (étape Trier)
    reviewId: null,
    job: null,           // { kind, label, done, total, stop }
    importing: null,     // { done, total }
    examples: null,      // tes annonces (style, catégories)
    myTitles: null,      // titres de tes annonces en ligne (doublons)
    nextAt: null,        // prochaine publication (mode étalé)
  };
  const STEPS = [
    ["photos", "Photos", "camera"],
    ["sort", "Trier", "layers"],
    ["review", "Vérifier", "edit"],
    ["publish", "Publier", "send"],
  ];
  const unsorted = () => [...S.photos.values()].filter((p) => !p.itemId).sort((a, b) => a.takenAt - b.takenAt || a.order - b.order);
  const byStatus = (...st) => S.items.filter((i) => st.includes(i.status));
  const itemById = (id) => S.items.find((i) => i.id === id);
  function counts() {
    return {
      photos: unsorted().length,
      sort: byStatus("sorting").length,
      review: byStatus("ready", "writing").length,
      publish: byStatus("validated", "error", "publishing").length,
    };
  }

  async function load() {
    const [ps, items] = await Promise.all([db.getAll("photos"), db.getAll("items")]);
    S.photos = new Map(ps.map((p) => [p.id, p]));
    S.items = items.sort((a, b) => a.createdAt - b.createdAt);
    // Une rédaction ou une publication coupée (page fermée) reprend son état d'avant
    for (const i of S.items) {
      if (i.status === "writing") i.status = i.fields ? "ready" : "sorting";
      if (i.status === "publishing") i.status = "validated";
    }
  }
  const saveItem = (i) => db.put("items", i);
  const savePhotos = (list) => db.putMany("photos", list);
  let saveTimer = null;
  function saveSoon(i) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveItem(i), 400);
  }

  /* ───────── Fenêtre plein écran ───────── */
  let host = null, shadow = null, app = null;
  function mount() {
    host = document.createElement("div");
    host.id = "vintpilot-studio";
    host.style.cssText = "position:fixed;inset:0;z-index:2147483647";
    shadow = host.attachShadow({ mode: "open" });
    app = el("div", { class: "studio", role: "dialog", "aria-modal": "true", "aria-label": "VintPilot Studio" });
    if (root.VP.studioCss) {
      root.VP.adoptCss(shadow, root.VP.studioCss);
    } else {
      app.style.visibility = "hidden";
      const css = el("link", { rel: "stylesheet", href: chrome.runtime.getURL("src/content/studio.css") });
      css.onload = () => { app.style.visibility = ""; };
      shadow.append(css);
    }
    shadow.append(app);
    app.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const sh = shadow.querySelector(".sheet-wrap");
      if (sh) sh.remove(); else close();
    });
    document.documentElement.appendChild(host);
  }
  async function open(step) {
    if (!host) mount();
    host.hidden = false;
    document.documentElement.style.overflow = "hidden";
    await load();
    if (step) S.step = step;
    else if (S.step === "photos" && !unsorted().length) {
      const c = counts();
      S.step = c.review ? "review" : c.sort ? "sort" : c.publish ? "publish" : "photos";
    }
    await render();
    const h = shadow.querySelector(".top h1");
    if (h) h.focus({ preventScroll: true });
  }
  function close() {
    if (!host) return;
    host.hidden = true;
    document.documentElement.style.overflow = "";
  }
  function go(step) {
    S.step = step;
    S.sel.clear();
    render().then(() => { const m = shadow.querySelector(".content"); if (m) m.scrollTop = 0; });
  }

  /* ───────── Rendu ───────── */
  let renderId = 0;
  async function render() {
    if (!app) return;
    const id = ++renderId;
    const c = counts();
    const content = el("main", { class: "content" });
    const views = { photos: viewPhotos, sort: viewSort, review: viewReview, publish: viewPublish };
    const [title, help] = ({
      photos: ["Photos", "Ajoute tout un lot : VintPilot range les photos par article."],
      sort: ["Trier", "Vérifie que chaque article a les bonnes photos."],
      review: ["Vérifier", "Relis chaque annonce, corrige si besoin, puis valide."],
      publish: ["Publier", "Les annonces validées partent une par une, avec des pauses."],
    })[S.step];
    try {
      await views[S.step](content);
    } catch (e) {
      content.replaceChildren(el("p", { class: "err" }, e.message));
    }
    if (id !== renderId) return;
    const side = el("aside", { class: "side" },
      el("div", { class: "brand" }, brand.logoEl(34), el("div", {}, el("b", {}, "VintPilot"), el("span", {}, "Studio"))),
      el("nav", { class: "steps", "aria-label": "Étapes" }, STEPS.map(([s, label, icon], i) =>
        el("button", { class: "step" + (S.step === s ? " active" : ""), "aria-current": S.step === s ? "step" : false, onclick: () => go(s) },
          el("span", { class: "num" }, String(i + 1)), ico(icon, 20), el("span", { class: "label" }, label),
          c[s] ? el("span", { class: "count" }, String(c[s])) : null))),
      el("div", { class: "side-foot" },
        el("button", { class: "side-link", onclick: openSettings }, ico("gear", 18), "Style et réglages"),
        el("button", { class: "side-link", onclick: () => { close(); root.VP.panel && root.VP.panel.open(); } }, ico("home", 18), "Pilote automatique"),
        el("button", { class: "side-link", onclick: () => chrome.runtime.sendMessage({ type: "vp:openDashboard" }) }, ico("chart", 18), "Tableau de bord")));
    const top = el("header", { class: "top" },
      el("span", { class: "mobile-logo" }, brand.logoEl(30)),
      el("div", { class: "titles" }, el("h1", { tabindex: "-1" }, title), el("p", {}, help)),
      el("button", { class: "icon mobile-only", "aria-label": "Style et réglages", title: "Style et réglages", onclick: openSettings }, ico("gear", 21)),
      el("button", { class: "icon", "aria-label": "Fermer le Studio", title: "Fermer", onclick: close }, ico("close", 21)));
    const tabbar = el("nav", { class: "tabbar", "aria-label": "Étapes" }, STEPS.map(([s, label, icon]) =>
      el("button", { class: "tab" + (S.step === s ? " active" : ""), "aria-current": S.step === s ? "step" : false, onclick: () => go(s) },
        el("span", { class: "tab-ico" }, ico(icon, 22), c[s] ? el("i", { class: "dot" }, String(c[s])) : null), el("span", {}, label))));
    app.replaceChildren(side, el("div", { class: "main" }, top, jobBar(), content), tabbar);
  }
  /** Rafraîchit compteurs et barre de progression sans tout redessiner (on peut taper pendant ce temps) */
  function refreshLive() {
    if (!app) return;
    const c = counts();
    app.querySelectorAll(".step, .tab").forEach((b, i) => {
      const s = STEPS[i % 4][0];
      const holder = b.classList.contains("tab") ? b.querySelector(".tab-ico") : b;
      let badge = holder.querySelector(b.classList.contains("tab") ? ".dot" : ".count");
      if (!c[s]) { if (badge) badge.remove(); return; }
      if (!badge) { badge = el(b.classList.contains("tab") ? "i" : "span", { class: b.classList.contains("tab") ? "dot" : "count" }); holder.append(badge); }
      badge.textContent = String(c[s]);
    });
    const old = app.querySelector(".jobbar"), fresh = jobBar();
    if (old && fresh) old.replaceWith(fresh);
    else if (old) old.remove();
    else if (fresh) app.querySelector(".top").after(fresh);
  }
  function jobBar() {
    const j = S.job;
    if (!j) return null;
    const pct = j.total ? Math.round((j.done / j.total) * 100) : 6;
    return el("div", { class: "jobbar", role: "status" },
      el("div", { class: "jobtext" }, el("b", {}, j.label), el("span", {}, j.detail || (j.total ? `${j.done} sur ${j.total}` : ""))),
      j.stoppable ? el("button", { class: "btn small danger", onclick: () => { j.stop = true; j.detail = "Arrêt après l'annonce en cours…"; refreshLive(); } }, ico("stop", 14), "Arrêter") : null,
      el("div", { class: "bar" }, el("i", { style: `width:${pct}%` })));
  }
  function flash(text, tone) {
    if (!shadow) return;
    shadow.querySelectorAll(".toast").forEach((t) => t.remove());
    const t = el("div", { class: "toast" + (tone ? " " + tone : ""), role: "status" }, text);
    shadow.append(t);
    setTimeout(() => t.remove(), 3200);
  }
  /** Feuille : panneau du bas sur téléphone, fenêtre centrée sur grand écran */
  function sheet(title, body, actions) {
    const wrap = el("div", { class: "sheet-wrap", onclick: (e) => { if (e.target === wrap) wrap.remove(); } },
      el("div", { class: "sheet", role: "dialog", "aria-label": title },
        el("header", {}, el("h2", {}, title), el("button", { class: "icon", "aria-label": "Fermer", onclick: () => wrap.remove() }, ico("close", 20))),
        el("div", { class: "sheet-body" }, body),
        actions ? el("footer", {}, actions) : null));
    app.append(wrap);
    const f = wrap.querySelector("input, textarea, button.btn");
    if (f) setTimeout(() => f.focus(), 50);
    return wrap;
  }
  async function hasKey() { return Boolean(await store.get("aiKey", "")); }
  function keyNotice() {
    return el("div", { class: "notice warn" }, ico("alert", 18),
      el("span", {}, "L'IA a besoin de ta clé Claude. ",
        el("button", { class: "link", onclick: () => chrome.runtime.sendMessage({ type: "vp:openOptions" }) }, "Ajouter la clé")));
  }

  /* ═════════ 1. Photos ═════════ */
  async function viewPhotos(c) {
    const list = unsorted();
    const input = el("input", { type: "file", accept: "image/*", multiple: true, hidden: true, onchange: (e) => importFiles(e.target.files) });
    const drop = el("div", { class: "drop" + (S.importing ? " busy" : "") },
      el("div", { class: "drop-art" }, ico("camera", 34)),
      el("h2", {}, S.importing ? `Import… ${S.importing.done} sur ${S.importing.total}` : "Ajoute les photos de tes articles"),
      el("p", {}, "Toutes d'un coup, dans l'ordre où tu les as prises. Elles restent sur cet appareil."),
      el("div", { class: "drop-actions" },
        el("button", { class: "btn primary big", disabled: !!S.importing, onclick: () => input.click() }, ico("plus", 18), "Choisir des photos"),
        el("span", { class: "desk-only muted" }, "ou glisse-les ici, dossiers compris")),
      input);
    for (const t of ["dragenter", "dragover"]) drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", async (e) => {
      e.preventDefault();
      drop.classList.remove("over");
      importFiles(await filesFromDrop(e.dataTransfer));
    });
    add(c, drop);
    if (!(await hasKey())) add(c, keyNotice());

    if (list.length) {
      add(c,
        el("section", { class: "group" },
          el("div", { class: "group-head" }, el("h3", {}, plural(list.length, "photo à ranger", "photos à ranger")),
            el("button", { class: "btn ghost small", onclick: async () => {
              if (!confirm(`Effacer ${plural(list.length, "photo", "photos")} de VintPilot ? (elles restent dans ta photothèque)`)) return;
              list.forEach((p) => S.photos.delete(p.id));
              await db.del("photos", list.map((p) => p.id));
              render();
            } }, ico("trash", 16), "Tout effacer")),
          el("div", { class: "thumbs" }, list.map((p) => el("div", { class: "thumb" }, photos.view(p, { label: p.name }))))),
        el("div", { class: "actionbar" },
          el("button", { class: "btn primary wide", disabled: !!S.job, onclick: () => groupPhotos(true) }, ico("sparkle", 18), "Ranger par article avec l'IA"),
          el("button", { class: "btn wide", disabled: !!S.job, onclick: () => groupPhotos(false) }, ico("layers", 18), "Ranger par heure de prise")));
    } else {
      add(c, el("section", { class: "tips" },
        el("h3", {}, "Pour des annonces parfaites"),
        el("ul", {},
          el("li", {}, ico("camera", 18), el("span", {}, el("b", {}, "Face, dos et détails"), " sur un fond uni, à la lumière du jour.")),
          el("li", {}, ico("tag", 18), el("span", {}, el("b", {}, "L'étiquette"), " de marque, taille et composition : l'IA la lit.")),
          el("li", {}, ico("ruler", 18), el("span", {}, el("b", {}, "Un mètre ruban"), " posé à plat : les mesures sont relevées sur la photo.")),
          el("li", {}, ico("star", 18), el("span", {}, el("b", {}, "Une référence"), " écrite sur un papier dans la photo, si tu en utilises une.")))));
      const done = byStatus("sorting", "ready", "validated");
      if (done.length) add(c, el("div", { class: "actionbar" }, el("button", { class: "btn wide", onclick: () => go(counts().review ? "review" : "sort") }, "Continuer avec les articles en cours", ico("chevron", 16))));
    }
  }
  async function filesFromDrop(dt) {
    const out = [];
    const items = [...(dt.items || [])].map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    if (!items.length) return [...(dt.files || [])];
    async function walk(entry) {
      if (entry.isFile) out.push(await new Promise((res, rej) => entry.file(res, rej)));
      else if (entry.isDirectory) {
        const reader = entry.createReader();
        let batch;
        do {
          batch = await new Promise((res, rej) => reader.readEntries(res, rej));
          for (const e of batch) await walk(e);
        } while (batch.length);
      }
    }
    for (const e of items) await walk(e);
    return out;
  }
  async function importFiles(files) {
    if (!files || !files.length || S.importing) return;
    S.importing = { done: 0, total: files.length };
    render();
    const { photos: added, failed } = await photos.importFiles(files, (done, total) => {
      S.importing = { done, total };
      const h = shadow.querySelector(".drop h2");
      if (h) h.textContent = `Import… ${done} sur ${total}`;
    });
    S.importing = null;
    added.forEach((p) => S.photos.set(p.id, p));
    if (failed.length) flash(`${plural(failed.length, "photo illisible", "photos illisibles")} : ${failed.slice(0, 2).join(", ")}`, "bad");
    else flash(`${plural(added.length, "photo ajoutée", "photos ajoutées")}`);
    render();
  }

  /* ───────── Regroupement ───────── */
  async function blobB64(blob) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = "";
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function newItem(photoIds, label = "") {
    const s = settingsCache;
    return { id: photos.newId(), createdAt: Date.now(), status: "sorting", label, photoIds, notes: "", enhance: s ? s.studio.enhance : true, fields: null };
  }
  /** Sans IA : une nouvelle photo prise plus de 90 s après la précédente commence un nouvel article */
  function groupsByTime(list) {
    const groups = [];
    let cur = null, last = 0;
    for (const p of list) {
      if (!cur || p.takenAt - last > 90000) { cur = []; groups.push(cur); }
      cur.push(p.id);
      last = p.takenAt;
    }
    return groups.map((ids) => ({ ids, label: "" }));
  }
  async function groupPhotos(withAi) {
    const list = unsorted();
    if (!list.length) return;
    let groups;
    if (withAi) {
      if (!(await hasKey())) return flash("Ajoute ta clé Claude dans les réglages", "bad");
      S.job = { kind: "group", label: "Rangement par article", done: 0, total: list.length };
      render();
      try {
        groups = [];
        for (let i = 0; i < list.length; i += 40) {
          const chunk = list.slice(i, i + 40);
          const thumbs = [];
          for (let k = 0; k < chunk.length; k++) thumbs.push({ n: k + 1, data: await blobB64(chunk[k].thumb) });
          const res = await ai.groupPhotos(thumbs);
          const used = new Set();
          for (const g of res) {
            const ids = g.photos.filter((n) => n >= 1 && n <= chunk.length && !used.has(n)).map((n) => (used.add(n), chunk[n - 1].id));
            if (!ids.length) continue;
            const cover = chunk[g.cover - 1] && ids.includes(chunk[g.cover - 1].id) ? chunk[g.cover - 1].id : ids[0];
            groups.push({ ids: [cover, ...ids.filter((x) => x !== cover)], label: g.label });
          }
          // Photos oubliées par l'IA : avec l'article de la photo prise juste avant
          chunk.forEach((p, k) => {
            if (used.has(k + 1)) return;
            const prev = k > 0 && groups.find((g) => g.ids.includes(chunk[k - 1].id));
            if (prev) prev.ids.push(p.id); else groups.push({ ids: [p.id], label: "" });
          });
          S.job.done = Math.min(list.length, i + chunk.length);
          refreshLive();
        }
      } catch (e) {
        S.job = null;
        render();
        return flash("Rangement impossible : " + e.message, "bad");
      }
    } else {
      groups = groupsByTime(list);
    }
    const items = groups.map((g) => newItem(g.ids, g.label));
    for (const it of items) for (const pid of it.photoIds) S.photos.get(pid).itemId = it.id;
    S.items.push(...items);
    await db.putMany("items", items);
    await savePhotos(list);
    S.job = null;
    flash(`${plural(items.length, "article trouvé", "articles trouvés")}`);
    go("sort");
  }

  /* ═════════ 2. Trier ═════════ */
  let dragIds = null;
  async function viewSort(c) {
    const items = byStatus("sorting");
    const loose = unsorted();
    if (!items.length && !loose.length) {
      return add(c, empty("layers", "Rien à trier", "Ajoute des photos : elles seront rangées par article ici.", "Ajouter des photos", () => go("photos")));
    }
    if (loose.length) {
      add(c, el("section", { class: "group loose" },
        el("div", { class: "group-head" }, el("h3", {}, plural(loose.length, "photo pas encore rangée", "photos pas encore rangées")),
          el("button", { class: "btn small", disabled: !!S.job, onclick: () => groupPhotos(true) }, ico("sparkle", 16), "Ranger avec l'IA")),
        el("div", { class: "strip" }, loose.map((p) => photoChip(p, null)))));
    }
    const list = el("div", { class: "cards" });
    items.forEach((it, idx) => list.append(sortCard(it, idx, items)));
    // Zone pour créer un article en y déposant des photos
    const newZone = el("button", { class: "newzone", onclick: () => moveSelection(null, true) }, ico("plus", 20),
      el("span", {}, S.sel.size ? `Nouvel article avec ${plural(S.sel.size, "photo", "photos")}` : "Glisse des photos ici pour créer un article"));
    dropTarget(newZone, () => null, true);
    list.append(newZone);
    add(c, list);
    if (S.sel.size) add(c, selectionBar(items));
    const ready = items.length;
    add(c, el("div", { class: "actionbar" },
      !(await hasKey()) ? keyNotice() : null,
      el("button", { class: "btn primary wide", disabled: !ready || !!S.job || !(await hasKey()), onclick: () => writeAll(items.map((i) => i.id)) },
        ico("sparkle", 18), ready ? `Rédiger ${plural(ready, "annonce", "annonces")}` : "Rédiger les annonces")));
  }
  function photoChip(p, item) {
    const selected = S.sel.has(p.id);
    const isCover = item && item.photoIds[0] === p.id;
    const b = el("button", { class: "chip-photo" + (selected ? " selected" : ""), draggable: "true", "aria-pressed": String(selected),
      "aria-label": `Photo ${p.name}${isCover ? ", couverture" : ""}${selected ? ", sélectionnée" : ""}`,
      onclick: () => { if (S.sel.has(p.id)) S.sel.delete(p.id); else S.sel.add(p.id); render(); } },
      photos.view(p, { enhance: item ? item.enhance !== false : true }),
      isCover ? el("span", { class: "cover" }, ico("star", 12)) : null,
      selected ? el("span", { class: "tick" }, ico("check", 14)) : null);
    b.addEventListener("dragstart", (e) => {
      dragIds = S.sel.has(p.id) ? [...S.sel] : [p.id];
      e.dataTransfer.effectAllowed = "move";
      try { e.dataTransfer.setData("text/plain", dragIds.join(",")); } catch (_) {}
    });
    b.addEventListener("dragend", () => { dragIds = null; });
    return b;
  }
  function dropTarget(node, targetId, isNew) {
    node.addEventListener("dragover", (e) => { if (dragIds) { e.preventDefault(); node.classList.add("over"); } });
    node.addEventListener("dragleave", () => node.classList.remove("over"));
    node.addEventListener("drop", async (e) => {
      e.preventDefault();
      node.classList.remove("over");
      if (!dragIds) return;
      S.sel = new Set(dragIds);
      await moveSelection(targetId(), isNew);
    });
  }
  function sortCard(it, idx, items) {
    const notes = el("textarea", { class: "notes", rows: 2, placeholder: "Notes pour l'IA : défaut, taille, matière… (facultatif)", value: it.notes,
      oninput: (e) => { it.notes = e.target.value; saveSoon(it); } });
    const card = el("article", { class: "card" },
      el("header", { class: "card-head" },
        el("span", { class: "card-num" }, String(idx + 1)),
        el("input", { class: "label-input", value: it.label || "", placeholder: `Article ${idx + 1}`, "aria-label": "Nom de l'article",
          oninput: (e) => { it.label = e.target.value; saveSoon(it); } }),
        el("span", { class: "muted small" }, plural(it.photoIds.length, "photo", "photos")),
        el("button", { class: "icon", title: "Fusionner avec l'article suivant", "aria-label": "Fusionner avec l'article suivant", disabled: idx === items.length - 1,
          onclick: () => mergeItems(it, items[idx + 1]) }, ico("merge", 19)),
        el("button", { class: "icon", title: "Supprimer l'article (les photos reviennent à ranger)", "aria-label": "Supprimer l'article", onclick: () => removeItem(it) }, ico("trash", 19))),
      el("div", { class: "strip" }, it.photoIds.map((pid) => S.photos.get(pid)).filter(Boolean).map((p) => photoChip(p, it))),
      el("div", { class: "notes-row" }, notes, micButton(notes, (v) => { it.notes = v; saveSoon(it); })));
    dropTarget(card, () => it.id);
    if (S.sel.size) card.append(el("button", { class: "move-here", onclick: () => moveSelection(it.id) }, ico("insert", 16), "Déplacer la sélection ici"));
    return card;
  }
  function selectionBar() {
    const n = S.sel.size;
    const one = n === 1 ? S.photos.get([...S.sel][0]) : null;
    return el("div", { class: "selbar", role: "toolbar", "aria-label": "Photos sélectionnées" },
      el("b", {}, plural(n, "sélectionnée", "sélectionnées")),
      el("button", { class: "btn small", onclick: () => moveSelection(null, true) }, ico("plus", 16), "Nouvel article"),
      one && one.itemId ? el("button", { class: "btn small", onclick: () => setCover(one) }, ico("star", 16), "Couverture") : null,
      el("button", { class: "btn small", onclick: rotateSelection }, ico("rotate", 16), "Tourner"),
      el("button", { class: "btn small", onclick: () => moveSelection("__loose") }, ico("back", 16), "Retirer"),
      el("button", { class: "btn small danger-ghost", onclick: deleteSelection }, ico("trash", 16), "Supprimer"),
      el("button", { class: "btn ghost small", onclick: () => { S.sel.clear(); render(); } }, "Annuler"));
  }
  async function moveSelection(targetId, createNew) {
    const ids = [...S.sel];
    if (!ids.length) return flash("Touche d'abord des photos pour les sélectionner");
    const touched = new Set();
    for (const pid of ids) {
      const p = S.photos.get(pid);
      if (p.itemId) { const from = itemById(p.itemId); if (from) { from.photoIds = from.photoIds.filter((x) => x !== pid); touched.add(from); } }
      p.itemId = null;
    }
    let target = null;
    if (createNew) {
      target = newItem([]);
      S.items.push(target);
    } else if (targetId && targetId !== "__loose") target = itemById(targetId);
    if (target) {
      for (const pid of ids) { S.photos.get(pid).itemId = target.id; target.photoIds.push(pid); }
      touched.add(target);
    }
    // Un article vidé disparaît
    for (const it of [...touched]) if (!it.photoIds.length) { S.items = S.items.filter((x) => x !== it); await db.del("items", it.id); touched.delete(it); }
    await db.putMany("items", [...touched]);
    await savePhotos(ids.map((pid) => S.photos.get(pid)));
    S.sel.clear();
    render();
  }
  async function setCover(p) {
    const it = itemById(p.itemId);
    it.photoIds = [p.id, ...it.photoIds.filter((x) => x !== p.id)];
    await saveItem(it);
    S.sel.clear();
    render();
  }
  async function rotateSelection() {
    const list = [...S.sel].map((pid) => S.photos.get(pid));
    for (const p of list) p.rotation = ((p.rotation || 0) + 90) % 360;
    await savePhotos(list);
    render();
  }
  async function deleteSelection() {
    const ids = [...S.sel];
    if (!confirm(`Supprimer ${plural(ids.length, "photo", "photos")} de VintPilot ?`)) return;
    for (const pid of ids) {
      const p = S.photos.get(pid);
      const it = p && p.itemId && itemById(p.itemId);
      if (it) { it.photoIds = it.photoIds.filter((x) => x !== pid); if (!it.photoIds.length) { S.items = S.items.filter((x) => x !== it); await db.del("items", it.id); } else await saveItem(it); }
      S.photos.delete(pid);
    }
    await db.del("photos", ids);
    S.sel.clear();
    render();
  }
  async function mergeItems(a, b) {
    if (!b) return;
    for (const pid of b.photoIds) S.photos.get(pid).itemId = a.id;
    a.photoIds.push(...b.photoIds);
    a.notes = [a.notes, b.notes].filter(Boolean).join("\n");
    await savePhotos(b.photoIds.map((pid) => S.photos.get(pid)));
    S.items = S.items.filter((x) => x !== b);
    await db.del("items", b.id);
    await saveItem(a);
    render();
  }
  async function removeItem(it) {
    for (const pid of it.photoIds) { const p = S.photos.get(pid); if (p) p.itemId = null; }
    await savePhotos(it.photoIds.map((pid) => S.photos.get(pid)).filter(Boolean));
    S.items = S.items.filter((x) => x !== it);
    await db.del("items", it.id);
    render();
  }
  /** Dictée (Safari et Chrome) : ajoute ce que tu dis au champ */
  function micButton(field, onText) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return null;
    const b = el("button", { class: "icon mic", type: "button", title: "Dicter", "aria-label": "Dicter une note", onclick: () => {
      if (b.rec) { b.rec.stop(); return; }
      const rec = new SR();
      rec.lang = "fr-FR";
      rec.interimResults = false;
      rec.onresult = (e) => {
        const said = [...e.results].map((r) => r[0].transcript).join(" ").trim();
        if (!said) return;
        field.value = (field.value.trim() ? field.value.trim() + " " : "") + said;
        onText(field.value);
      };
      rec.onend = () => { b.rec = null; b.classList.remove("on"); };
      rec.onerror = () => flash("Dictée indisponible", "bad");
      b.rec = rec;
      b.classList.add("on");
      rec.start();
    } }, ico("mic", 19));
    return b;
  }

  /* ───────── Rédaction par l'IA ───────── */
  let settingsCache = null;
  async function settings() { return (settingsCache = await store.getSettings()); }
  async function ensureExamples(job) {
    if (S.examples) return S.examples;
    const cached = await store.get("studioExamples", null);
    if (cached && Date.now() - cached.at < 3 * 864e5) return (S.examples = cached.list);
    try {
      if (job) { job.detail = "Lecture de tes annonces"; refreshLive(); }
      S.examples = await catalog.ownExamples(12);
      await store.set("studioExamples", { at: Date.now(), list: S.examples });
    } catch (_) { S.examples = []; }
    return S.examples;
  }
  async function writeAll(ids) {
    if (S.job) return;
    const job = S.job = { kind: "write", label: "Rédaction des annonces", done: 0, total: ids.length };
    for (const id of ids) { const it = itemById(id); if (it) it.status = "writing"; }
    await db.putMany("items", ids.map(itemById).filter(Boolean));
    go("review");
    const s = await settings();
    const examples = await ensureExamples(job);
    if (!s.studio.style && examples.length >= 3) {
      job.detail = "Apprentissage de ton style";
      refreshLive();
      try {
        const style = await ai.learnStyle(examples);
        await store.saveSettings({ studio: { style, styleLearnedAt: Date.now() } });
        await settings();
      } catch (_) {}
    }
    job.detail = null;
    // Deux annonces à la fois
    const queue = [...ids];
    const worker = async () => {
      while (queue.length) {
        const id = queue.shift();
        const it = itemById(id);
        if (!it) continue;
        try {
          await writeOne(it);
        } catch (e) {
          it.status = "sorting";
          it.writeError = e.message;
          await saveItem(it);
          flash("Rédaction impossible : " + e.message, "bad");
        }
        job.done++;
        if (S.step === "review" && !isEditing()) render(); else refreshLive();
      }
    };
    await Promise.all([worker(), worker()]);
    S.job = null;
    if (!isEditing()) render(); else refreshLive();
  }
  const isEditing = () => {
    const a = shadow && shadow.activeElement;
    return !!(a && /INPUT|TEXTAREA|SELECT/.test(a.tagName));
  };
  async function writeOne(it, extraNotes) {
    it.status = "writing";
    delete it.writeError;
    await saveItem(it);
    const s = settingsCache || (await settings());
    const pics = it.photoIds.slice(0, 6).map((pid) => S.photos.get(pid)).filter(Boolean);
    const images = [];
    for (const p of pics) images.push({ mediaType: "image/jpeg", data: await photos.base64(p, { enhance: it.enhance !== false, max: 900, quality: 0.82 }) });
    const data = await ai.writeListing({
      images, notes: [it.label && `Nom donné par le vendeur : ${it.label}`, it.notes].filter(Boolean).join("\n"),
      style: s.studio.style, examples: S.examples || [], extra: extraNotes || "",
    });
    it.ai = data;
    it.fields = await resolveFields(data, it, s);
    it.status = "ready";
    await saveItem(it);
  }
  let skuLock = Promise.resolve();
  function nextSku(s) {
    const p = skuLock.then(async () => {
      const cur = await store.getSettings();
      const n = cur.studio.skuNext || 1;
      await store.saveSettings({ studio: { skuNext: n + 1 } });
      return `${cur.studio.skuPrefix || ""}${String(n).padStart(3, "0")}`;
    });
    skuLock = p.catch(() => {});
    return p;
  }
  /** Transforme la réponse de l'IA en champs Vinted (catégorie, marque, taille… trouvées dans les listes de Vinted) */
  async function resolveFields(d, it, s) {
    const examples = S.examples || [];
    const cat = await catalog.matchCatalog(d.category_path, d.gender, examples).catch(() => ({ best: null, options: [] }));
    const brandHit = d.brand ? await catalog.findBrand(d.brand).catch(() => null) : null;
    const size = cat.best ? await catalog.matchSize(cat.best.id, d.size, examples).catch(() => null) : null;
    const colors = await catalog.matchColors(d.colors).catch(() => []);
    const cond = catalog.CONDITIONS.find((x) => x.title === d.condition) || catalog.CONDITIONS[2];
    const comps = await catalog.comparables(d.search_query || [d.brand, d.title.split(" ").slice(0, 3).join(" ")].filter(Boolean).join(" "), cat.best && cat.best.id).catch(() => null);
    const mode = s.studio.priceMode;
    let price = mode === "fast" ? d.price_low : mode === "high" ? d.price_high : d.price_suggested;
    if (comps) price = mode === "fast" ? comps.fast : mode === "high" ? comps.high : comps.median;
    price = Math.max(1, Math.round(Number(price) || d.price_suggested || 5));
    const sku = (d.sku_seen || "").trim() || (s.studio.sku ? await nextSku(s) : "");
    let description = d.description.trim();
    const footer = s.studio.footer && (s.listingTemplates || []).find((t) => t.name === s.studio.footer);
    if (footer) description += "\n\n" + footer.body;
    if (sku) description += `\n\nRéf. ${sku}`;
    const uncertain = new Set(d.uncertain || []);
    if (d.brand && !brandHit) uncertain.add("brand");
    if (!cat.best) uncertain.add("category");
    if (d.size && !size) uncertain.add("size");
    return {
      title: d.title.slice(0, 100), description,
      brand: brandHit, brandText: d.brand,
      catalog: cat.best ? { id: cat.best.id, path: cat.best.path } : null,
      catalogOptions: (cat.options || []).slice(0, 6).map((o) => ({ id: o.id, path: o.path })),
      categoryText: d.category_path,
      size, sizeText: d.size, conditionId: cond.id,
      colors, price, packageSize: d.package_size,
      priceInfo: { comps, ai: { low: d.price_low, mid: d.price_suggested, high: d.price_high } },
      sku, location: "", purchasePrice: "",
      uncertain: [...uncertain], defects: d.defects || [], missingMeasures: d.missing_measurements || [],
      measurements: d.measurements || [], tips: d.tips || "",
      duplicate: await duplicateOf(d.title, it),
    };
  }
  async function duplicateOf(title, it) {
    if (!S.myTitles) {
      try { S.myTitles = (await root.VP.api.listMyItems()).map((x) => x.title); } catch (_) { S.myTitles = []; }
    }
    const pool = [...S.myTitles.map((t) => ({ t, where: "en ligne" })),
      ...S.items.filter((x) => x !== it && x.fields && x.status !== "skipped").map((x) => ({ t: x.fields.title, where: x.status === "published" ? "déjà publiée avec le Studio" : "dans le Studio" }))];
    let best = null;
    for (const p of pool) {
      const sc = catalog.overlap(title, p.t);
      if (sc > 0.72 && (!best || sc > best.sc)) best = { ...p, sc };
    }
    return best ? { title: best.t, where: best.where } : null;
  }

  /* ═════════ 3. Vérifier ═════════ */
  async function viewReview(c) {
    const list = S.items.filter((i) => ["writing", "ready", "validated", "skipped"].includes(i.status) || (i.status === "sorting" && i.writeError));
    const pending = list.filter((i) => i.status === "ready" || i.status === "writing");
    if (!list.length) return add(c, empty("edit", "Aucune annonce à vérifier", "Range tes photos puis lance la rédaction.", "Aller au tri", () => go("sort")));
    if (!S.reviewId || !list.some((i) => i.id === S.reviewId)) S.reviewId = (pending.find((i) => i.status === "ready") || pending[0] || list[0]).id;
    const cur = itemById(S.reviewId);
    const rail = el("nav", { class: "rail", "aria-label": "Annonces" }, list.map((it) => {
      const cover = S.photos.get(it.photoIds[0]);
      return el("button", { class: "rail-item" + (it.id === S.reviewId ? " active" : ""), "aria-current": it.id === S.reviewId ? "true" : false,
        onclick: () => { S.reviewId = it.id; render(); } },
        cover ? photos.view(cover, { enhance: it.enhance !== false }) : el("span", { class: "ph" }),
        el("span", { class: "rail-text" }, el("b", {}, (it.fields && it.fields.title) || it.label || "Article"),
          statusChip(it)));
    }));
    const idx = list.indexOf(cur);
    const pager = el("div", { class: "pager" },
      el("button", { class: "icon", "aria-label": "Annonce précédente", disabled: idx <= 0, onclick: () => { S.reviewId = list[idx - 1].id; render(); } }, ico("back", 20)),
      el("span", {}, `${idx + 1} sur ${list.length}`, pending.length ? el("span", { class: "muted" }, ` · ${pending.length} à vérifier`) : null),
      el("button", { class: "icon", "aria-label": "Annonce suivante", disabled: idx >= list.length - 1, onclick: () => { S.reviewId = list[idx + 1].id; render(); } }, ico("chevron", 20)));
    const editor = el("section", { class: "editor" });
    await renderEditor(editor, cur, list);
    add(c, el("div", { class: "review" }, rail, el("div", { class: "review-main" }, pager, editor)));
    // Balayage horizontal (téléphone) : article suivant ou précédent
    let x0 = null, y0 = null;
    editor.addEventListener("touchstart", (e) => {
      if (e.target.closest("input, textarea, select, .carousel")) { x0 = null; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    }, { passive: true });
    editor.addEventListener("touchend", (e) => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) < 80 || Math.abs(dy) > 50) return;
      const next = list[idx + (dx < 0 ? 1 : -1)];
      if (next) { S.reviewId = next.id; render(); }
    });
  }
  function statusChip(it) {
    const map = {
      writing: ["Rédaction…", "info"], ready: ["À vérifier", "warn"], validated: ["Validée", "ok"], skipped: ["Mise de côté", "muted"],
      published: ["Publiée", "ok"], error: ["Erreur", "bad"], publishing: ["Envoi…", "info"], form: ["Dans le formulaire", "info"], sorting: ["À réécrire", "bad"],
    };
    const [t, tone] = map[it.status] || [it.status, "muted"];
    return el("span", { class: "chip " + tone }, t);
  }
  async function renderEditor(box, it, list) {
    const ps = it.photoIds.map((pid) => S.photos.get(pid)).filter(Boolean);
    const carousel = el("div", { class: "carousel", tabindex: "0", "aria-label": "Photos de l'article" },
      ps.map((p, i) => el("div", { class: "slide" }, photos.view(p, { big: true, enhance: it.enhance !== false, label: `Photo ${i + 1} sur ${ps.length}` }))));
    const enhanceSwitch = switchEl("Retouche auto", it.enhance !== false, async (v) => { it.enhance = v; await saveItem(it); render(); });
    const media = el("div", { class: "media" }, carousel,
      el("div", { class: "media-bar" }, el("span", { class: "muted small" }, plural(ps.length, "photo", "photos")),
        el("label", { class: "inline-switch" }, "Retouche auto", enhanceSwitch)));

    if (it.status === "writing") {
      return add(box, media, el("div", { class: "writing" }, el("span", { class: "spinner" }), el("b", {}, "L'IA rédige cette annonce…"), el("span", { class: "muted" }, "Titre, description, catégorie, taille, mesures et prix.")));
    }
    if (!it.fields) {
      return add(box, media, el("div", { class: "notice bad" }, ico("alert", 18), el("span", {}, "Rédaction impossible : " + (it.writeError || "erreur inconnue"))),
        el("div", { class: "actionbar" }, el("button", { class: "btn primary wide", disabled: !!S.job, onclick: () => writeAll([it.id]) }, ico("refresh", 18), "Réessayer")));
    }
    const f = it.fields;
    const unsure = (k) => f.uncertain.includes(k);
    const save = () => saveSoon(it);

    const notices = [];
    if (f.duplicate) notices.push(el("div", { class: "notice warn" }, ico("copy", 18), el("span", {}, el("b", {}, "Doublon possible : "), `« ${f.duplicate.title} » (${f.duplicate.where}).`)));
    if (f.defects.length) notices.push(el("div", { class: "notice warn" }, ico("alert", 18), el("span", {}, el("b", {}, "Défauts repérés : "), f.defects.join(", "), ". Vérifie qu'ils sont bien dans la description.")));
    if (f.missingMeasures.length) notices.push(el("div", { class: "notice" }, ico("ruler", 18), el("span", {}, el("b", {}, "Mesures à ajouter : "), f.missingMeasures.join(", "), ".")));
    if (f.tips) notices.push(el("div", { class: "notice" }, ico("sparkle", 18), el("span", {}, f.tips)));

    const title = el("input", { class: "input", value: f.title, maxlength: 100, oninput: (e) => { f.title = e.target.value; counter.textContent = `${f.title.length}/100`; save(); } });
    const counter = el("span", { class: "counter" }, `${f.title.length}/100`);
    const desc = el("textarea", { class: "input", rows: 7, value: f.description, oninput: (e) => { f.description = e.target.value; autosize(e.target); save(); } });
    setTimeout(() => autosize(desc), 0);

    // Catégorie
    const catBtn = el("button", { class: "picker" + (unsure("category") ? " unsure" : ""), onclick: () => pickCategory(it) },
      el("span", {}, f.catalog ? f.catalog.path : (f.categoryText ? `À choisir (${f.categoryText})` : "À choisir")), ico("chevron", 16));
    // Taille
    let sizeCtl;
    const sizes = f.catalog ? await catalog.sizesFor(f.catalog.id).catch(() => []) : [];
    if (sizes.length) {
      sizeCtl = el("select", { class: "input", onchange: (e) => { const s = sizes.find((x) => String(x.id) === e.target.value); f.size = s || null; f.uncertain = f.uncertain.filter((k) => k !== "size"); save(); } },
        el("option", { value: "" }, f.sizeText ? `Choisir (lu : ${f.sizeText})` : "Choisir"),
        sizes.map((s) => el("option", { value: String(s.id), selected: f.size && f.size.id === s.id }, s.title)));
    } else {
      sizeCtl = el("input", { class: "input", value: (f.size && f.size.title) || f.sizeText || "", placeholder: "Taille", oninput: (e) => { f.sizeText = e.target.value; save(); } });
    }
    // Marque
    const brandInput = el("input", { class: "input", value: (f.brand && f.brand.title) || f.brandText || "", placeholder: "Sans marque",
      onchange: async (e) => {
        f.brandText = e.target.value.trim();
        f.brand = f.brandText ? await catalog.findBrand(f.brandText).catch(() => null) : null;
        f.uncertain = f.uncertain.filter((k) => k !== "brand");
        if (f.brandText && !f.brand) f.uncertain.push("brand");
        await saveItem(it);
        render();
      } });
    const cond = el("select", { class: "input", onchange: (e) => { f.conditionId = Number(e.target.value); f.uncertain = f.uncertain.filter((k) => k !== "condition"); save(); } },
      catalog.CONDITIONS.map((x) => el("option", { value: String(x.id), selected: x.id === f.conditionId }, x.title)));
    const colorBtn = el("button", { class: "picker" + (unsure("colors") ? " unsure" : ""), onclick: () => pickColors(it) },
      el("span", { class: "swatches" }, f.colors.length ? f.colors.map((x) => el("span", { class: "sw-chip" }, el("i", { class: "sw", "data-c": catalog.norm(x.title) }), x.title)) : "À choisir"), ico("chevron", 16));
    const price = el("input", { class: "input", type: "number", inputmode: "decimal", min: 1, step: "0.5", value: f.price,
      oninput: (e) => { f.price = Number(e.target.value); save(); } });
    const comps = f.priceInfo && f.priceInfo.comps;
    const aiP = f.priceInfo && f.priceInfo.ai;
    const priceChips = comps
      ? [["Vente rapide", comps.fast], ["Médiane", comps.median], ["Patient", comps.high]]
      : aiP ? [["Vente rapide", aiP.low], ["Conseillé", aiP.mid], ["Patient", aiP.high]] : [];
    const pkg = el("div", { class: "seg small" }, [["petit", "Petit"], ["moyen", "Moyen"], ["grand", "Grand"]].map(([v, l]) =>
      el("button", { class: "seg-btn" + (f.packageSize === v ? " active" : ""), onclick: () => { f.packageSize = v; saveItem(it); render(); } }, l)));

    const field = (label, ctl, key, hint) => el("label", { class: "field" + (key && unsure(key) ? " unsure" : "") },
      el("span", { class: "flabel" }, label, key && unsure(key) ? el("span", { class: "tag" }, "à vérifier") : null), ctl, hint ? el("span", { class: "hint" }, hint) : null);

    const form = el("div", { class: "form" },
      el("div", { class: "field" }, el("span", { class: "flabel" }, "Titre", counter), title),
      field("Description", desc),
      el("div", { class: "grid2" },
        el("div", { class: "field" + (unsure("category") ? " unsure" : "") }, el("span", { class: "flabel" }, "Catégorie", unsure("category") ? el("span", { class: "tag" }, "à vérifier") : null), catBtn),
        field("Marque", brandInput, "brand", f.brand ? "Trouvée sur Vinted" : f.brandText ? "Pas trouvée sur Vinted" : null),
        field("Taille", sizeCtl, "size"),
        field("État", cond, "condition"),
        el("div", { class: "field" + (unsure("colors") ? " unsure" : "") }, el("span", { class: "flabel" }, "Couleurs"), colorBtn),
        el("div", { class: "field" }, el("span", { class: "flabel" }, "Taille du colis"), pkg)),
      el("div", { class: "price-box" },
        field("Prix", el("span", { class: "box" }, price, el("span", { class: "unit" }, "€")), "price"),
        el("div", { class: "price-side" },
          el("div", { class: "chips" }, priceChips.map(([l, v]) => el("button", { class: "chip-btn", onclick: () => { f.price = Math.round(v); price.value = f.price; saveItem(it); } }, l, el("b", {}, euro(Math.round(v)))))),
          el("span", { class: "hint" }, comps ? `D'après ${comps.n} annonces semblables en ligne` : "Estimation de l'IA (pas d'annonces semblables trouvées)"))),
      el("details", { class: "more" + (f.sku || f.location ? "" : "") },
        el("summary", {}, "Référence, rangement et prix d'achat"),
        el("div", { class: "grid3" },
          field("Référence", el("input", { class: "input", value: f.sku, oninput: (e) => { f.sku = e.target.value; save(); } })),
          field("Rangement", el("input", { class: "input", value: f.location, placeholder: "ex. Bac B, étagère 2", oninput: (e) => { f.location = e.target.value; save(); } })),
          field("Prix d'achat", el("span", { class: "box" }, el("input", { type: "number", inputmode: "decimal", value: f.purchasePrice, placeholder: "0", oninput: (e) => { f.purchasePrice = e.target.value; save(); } }), el("span", { class: "unit" }, "€")))),
        el("p", { class: "hint" }, "Le rangement s'imprime sur le bordereau ; le prix d'achat sert au calcul de ta marge.")));

    const isValid = it.status === "validated";
    const actions = el("div", { class: "actionbar editor-actions" },
      el("button", { class: "btn ghost", onclick: () => rewrite(it) }, ico("refresh", 17), "Réécrire"),
      el("button", { class: "btn ghost", onclick: async () => { it.status = it.status === "skipped" ? "ready" : "skipped"; await saveItem(it); nextReview(list, it); } },
        it.status === "skipped" ? "Remettre" : "Mettre de côté"),
      el("button", { class: "btn primary grow" + (isValid ? " done" : ""), onclick: async () => {
        await saveItem(it);
        const miss = catalog.missing(it);
        it.status = "validated";
        await saveItem(it);
        flash(miss.length ? `Validée. À compléter avant publication : ${miss.join(", ")}` : "Annonce validée", miss.length ? "warn" : "");
        nextReview(list, it);
      } }, ico("check", 18), isValid ? "Validée" : "Valider"));
    add(box, media, notices.length ? el("div", { class: "notices" }, notices) : null, form, actions);
  }
  function nextReview(list, it) {
    const after = list.slice(list.indexOf(it) + 1).concat(list).find((x) => x.status === "ready");
    if (after) S.reviewId = after.id;
    else if (byStatus("validated").length) { flash("Tout est vérifié : place à la publication"); return go("publish"); }
    render();
  }
  function autosize(t) { t.style.height = "auto"; t.style.height = Math.min(520, t.scrollHeight + 2) + "px"; }
  function rewrite(it) {
    const hint = el("textarea", { class: "input", rows: 3, placeholder: "Ex. : c'est un jean Levi's 505, pas un 501 ; ajoute que la taille est petite." });
    const w = sheet("Réécrire l'annonce", el("div", {}, el("p", { class: "muted" }, "Dis à l'IA ce qu'il faut corriger (facultatif)."), hint),
      el("button", { class: "btn primary wide", onclick: async () => {
        w.remove();
        S.job = { kind: "write", label: "Réécriture", done: 0, total: 1 };
        render();
        try { await writeOne(it, hint.value.trim() ? `Corrections demandées par le vendeur : ${hint.value.trim()}` : ""); } catch (e) { it.status = "ready"; await saveItem(it); flash(e.message, "bad"); }
        S.job = null;
        render();
      } }, ico("sparkle", 18), "Réécrire"));
  }
  async function pickCategory(it) {
    const f = it.fields;
    const results = el("div", { class: "options" });
    const show = (list) => results.replaceChildren(...(list.length ? list : []).map((o) => el("button", { class: "option" + (f.catalog && f.catalog.id === o.id ? " active" : ""), onclick: async () => {
      f.catalog = { id: o.id, path: o.path };
      f.size = await catalog.matchSize(o.id, f.sizeText, S.examples || []).catch(() => null);
      f.uncertain = f.uncertain.filter((k) => k !== "category");
      await saveItem(it);
      w.remove();
      render();
    } }, o.path)), list.length ? null : el("p", { class: "muted" }, "Tape un mot : jean, robe, baskets…"));
    const q = el("input", { class: "input", type: "search", placeholder: "Chercher une catégorie", oninput: async (e) => show(await catalog.searchCatalogs(e.target.value)) });
    const all = await catalog.catalogs();
    const w = sheet("Catégorie Vinted", el("div", {}, f.categoryText ? el("p", { class: "muted small" }, `Proposée par l'IA : ${f.categoryText}`) : null,
      all.length ? q : el("p", { class: "notice warn" }, ico("alert", 16), "La liste des catégories de Vinted ne répond pas : l'annonce s'ouvrira dans le formulaire de Vinted pour choisir la catégorie."),
      results));
    show(f.catalogOptions || []);
  }
  async function pickColors(it) {
    const f = it.fields;
    const list = await catalog.colors();
    const picked = new Set(f.colors.map((c) => c.id));
    const grid = el("div", { class: "colors" }, list.map((c) => {
      const b = el("button", { class: "color" + (picked.has(c.id) ? " active" : ""), "aria-pressed": String(picked.has(c.id)), onclick: () => {
        if (picked.has(c.id)) picked.delete(c.id);
        else { if (picked.size >= 2) return flash("Deux couleurs au maximum"); picked.add(c.id); }
        b.classList.toggle("active", picked.has(c.id));
        b.setAttribute("aria-pressed", String(picked.has(c.id)));
      } }, el("i", { class: "sw", "data-c": catalog.norm(c.title) }), c.title);
      return b;
    }));
    const w = sheet("Couleurs", grid, el("button", { class: "btn primary wide", onclick: async () => {
      f.colors = list.filter((c) => picked.has(c.id)).map((c) => ({ id: c.id, title: c.title }));
      f.uncertain = f.uncertain.filter((k) => k !== "colors");
      await saveItem(it);
      w.remove();
      render();
    } }, "Enregistrer"));
  }

  /* ═════════ 4. Publier ═════════ */
  async function viewPublish(c) {
    const s = await settings();
    const queue = byStatus("validated", "error", "publishing", "form");
    const done = byStatus("published").sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));
    if (!queue.length && !done.length) return add(c, empty("send", "Rien à publier pour l'instant", "Valide des annonces à l'étape Vérifier : elles arrivent ici.", "Vérifier les annonces", () => go("review")));
    const running = S.job && S.job.kind === "publish";
    const opts = el("section", { class: "group" },
      el("div", { class: "group-head" }, el("h3", {}, "Comment publier")),
      el("div", { class: "group-body pad" },
        el("div", { class: "opt-row" }, el("span", { class: "olabel" }, "Rythme"),
          el("div", { class: "seg" },
            segBtn(`Avec pauses (${s.minDelaySec}–${s.maxDelaySec} s)`, s.studio.paceMode === "now", () => store.saveSettings({ studio: { paceMode: "now" } }).then(render)),
            segBtn(`Étalé : une toutes les ${s.studio.spreadMinutes} min`, s.studio.paceMode === "spread", () => store.saveSettings({ studio: { paceMode: "spread" } }).then(render)))),
        s.studio.paceMode === "spread" ? el("label", { class: "field inline" }, "Intervalle", el("span", { class: "box" },
          el("input", { type: "number", min: 5, max: 240, value: s.studio.spreadMinutes, onchange: (e) => store.saveSettings({ studio: { spreadMinutes: Math.max(5, Number(e.target.value) || 20) } }) }),
          el("span", { class: "unit" }, "min"))) : null,
        el("p", { class: "hint" }, "Étaler la mise en ligne donne plus de visibilité à chaque annonce. La publication continue tant que cette page Vinted reste ouverte.")));
    const rows = el("div", { class: "rows" }, queue.map((it) => publishRow(it)));
    const ready = queue.filter((i) => i.status === "validated" || i.status === "error");
    add(c, opts,
      queue.length ? el("section", { class: "group" }, el("div", { class: "group-head" }, el("h3", {}, plural(queue.length, "annonce en attente", "annonces en attente"))), rows) : null,
      done.length ? el("section", { class: "group" }, el("div", { class: "group-head" }, el("h3", {}, plural(done.length, "annonce publiée", "annonces publiées")),
        el("button", { class: "btn ghost small", onclick: clearPublished }, "Nettoyer")),
        el("div", { class: "rows" }, done.slice(0, 30).map((it) => publishRow(it)))) : null,
      !running && !ready.length ? null : el("div", { class: "actionbar" },
        running
          ? el("button", { class: "btn danger wide", onclick: () => { S.job.stop = true; S.job.detail = "Arrêt après l'annonce en cours…"; refreshLive(); } }, ico("stop", 16), "Arrêter la publication")
          : el("button", { class: "btn primary wide", disabled: !ready.length || !!S.job, onclick: () => publishAll(false) }, ico("send", 18), ready.length ? `Publier ${plural(ready.length, "annonce", "annonces")}` : "Publier"),
        !running && ready.length ? el("button", { class: "btn wide", disabled: !!S.job, onclick: () => publishAll(true) }, "Enregistrer en brouillons Vinted") : null));
  }
  const segBtn = (label, active, onclick) => el("button", { class: "seg-btn" + (active ? " active" : ""), "aria-pressed": String(active), onclick }, label);
  function publishRow(it) {
    const cover = S.photos.get(it.photoIds[0]);
    const f = it.fields || {};
    return el("div", { class: "row" },
      cover ? photos.view(cover, { enhance: it.enhance !== false }) : el("span", { class: "ph" }),
      el("div", { class: "row-text" },
        el("b", {}, f.title || it.label || "Article"),
        el("span", { class: "muted small" }, [f.price ? euro(f.price) : null, f.sku ? `Réf. ${f.sku}` : null, f.location || null].filter(Boolean).join(" · ")),
        it.error ? el("span", { class: "row-err" }, it.error) : null),
      el("div", { class: "row-actions" },
        statusChip(it),
        it.status === "published" && it.vintedId ? el("a", { class: "btn small", href: `/items/${it.vintedId}`, target: "_blank", rel: "noopener" }, "Voir") : null,
        it.status === "error" || it.status === "form" ? el("button", { class: "btn small", onclick: () => catalog.openInSellForm(it.id) }, "Ouvrir dans Vinted") : null,
        it.status === "validated" || it.status === "error" ? el("button", { class: "icon", title: "Modifier", "aria-label": "Modifier", onclick: () => { it.status = "ready"; saveItem(it); S.reviewId = it.id; go("review"); } }, ico("edit", 18)) : null,
        it.status === "form" ? el("button", { class: "btn small", onclick: async () => { it.status = "published"; it.publishedAt = Date.now(); await saveItem(it); render(); } }, "Publiée") : null));
  }
  async function publishAll(asDraft) {
    if (S.job) return;
    const list = byStatus("validated", "error");
    const s = await settings();
    const job = S.job = { kind: "publish", label: asDraft ? "Brouillons Vinted" : "Publication", done: 0, total: list.length, stoppable: true };
    render();
    for (let i = 0; i < list.length && !job.stop; i++) {
      const it = list[i];
      it.status = "publishing";
      delete it.error;
      await saveItem(it);
      if (S.step === "publish" && !isEditing()) render();
      try {
        const { id } = await catalog.publish(it, S.photos, { asDraft });
        it.status = "published";
        it.vintedId = id;
        it.publishedAt = Date.now();
        await afterPublish(it);
        await store.count("created");
        await store.log("ok", `${asDraft ? "Brouillon Vinted créé" : "Annonce publiée"} : « ${it.fields.title} »`);
      } catch (e) {
        it.status = "error";
        it.error = e.needsForm ? `${e.message}. Ouvre-la dans Vinted pour finir.` : e.message;
        await store.log("error", `Studio : « ${it.fields.title} » non publiée : ${e.message}`);
        if (e.status === 429 || e.status === 403) { job.stop = true; flash("Vinted demande de ralentir : publication arrêtée", "bad"); }
      }
      await saveItem(it);
      job.done++;
      if (i < list.length - 1 && !job.stop) {
        const ms = s.studio.paceMode === "spread" ? s.studio.spreadMinutes * 60000 : core.randomDelayMs(s);
        const until = Date.now() + ms;
        while (Date.now() < until && !job.stop) {
          const left = Math.ceil((until - Date.now()) / 1000);
          job.detail = `${job.done} sur ${job.total} · prochaine dans ${left > 90 ? Math.ceil(left / 60) + " min" : left + " s"}`;
          refreshLive();
          await wait(1000);
        }
        job.detail = null;
      }
      if (S.step === "publish" && !isEditing()) render(); else refreshLive();
    }
    S.job = null;
    render();
    const ok = list.filter((x) => x.status === "published").length;
    flash(`${plural(ok, "annonce publiée", "annonces publiées")}${ok < list.length ? ` · ${list.length - ok} à reprendre` : ""}`, ok < list.length ? "warn" : "");
  }
  /** Garde la référence, le rangement et le prix d'achat (bordereaux, marge du tableau de bord) */
  async function afterPublish(it) {
    const f = it.fields;
    const reg = await store.get("skuRegistry", {});
    reg[f.sku || "id-" + it.vintedId] = { sku: f.sku, title: f.title, location: f.location || "", vintedId: it.vintedId, at: Date.now() };
    await store.set("skuRegistry", reg);
    if (f.purchasePrice !== "" && f.purchasePrice != null && !isNaN(Number(f.purchasePrice))) {
      const costs = await store.get("stockCosts", {});
      costs[it.vintedId] = { cost: Number(f.purchasePrice), title: f.title };
      await store.set("stockCosts", costs);
    }
  }
  async function clearPublished() {
    const done = byStatus("published");
    if (!confirm(`Retirer ${plural(done.length, "annonce publiée", "annonces publiées")} et leurs photos du Studio ? (elles restent sur Vinted)`)) return;
    const pids = done.flatMap((i) => i.photoIds);
    pids.forEach((pid) => S.photos.delete(pid));
    S.items = S.items.filter((i) => i.status !== "published");
    await db.del("photos", pids);
    await db.del("items", done.map((i) => i.id));
    render();
  }

  /* ───────── Style et réglages ───────── */
  async function openSettings() {
    const s = await settings();
    const style = el("textarea", { class: "input", rows: 7, value: s.studio.style, placeholder: "Ex. : titres courts avec la marque en premier ; tutoiement ; une ligne « Mesures à plat » ; 3 hashtags à la fin." });
    const learn = el("button", { class: "btn small", onclick: async () => {
      if (!(await hasKey())) return flash("Ajoute ta clé Claude dans les réglages", "bad");
      learn.disabled = true;
      learn.textContent = "Lecture de tes annonces…";
      try {
        S.examples = null;
        await store.set("studioExamples", null);
        const ex = await ensureExamples();
        if (ex.length < 2) throw new Error("pas assez d'annonces en ligne pour apprendre ton style");
        learn.textContent = "Analyse du style…";
        style.value = await ai.learnStyle(ex);
        flash(`Style appris sur ${plural(ex.length, "annonce", "annonces")}`);
      } catch (e) { flash("Impossible : " + e.message, "bad"); }
      learn.disabled = false;
      learn.replaceChildren(ico("sparkle", 16), "Apprendre de mes annonces");
    } }, ico("sparkle", 16), "Apprendre de mes annonces");
    const blocks = (s.listingTemplates || []).map((t) => t.name);
    const footer = el("select", { class: "input" }, el("option", { value: "" }, "Aucun"), blocks.map((n) => el("option", { value: n, selected: n === s.studio.footer }, n)));
    const prefix = el("input", { class: "input", value: s.studio.skuPrefix, maxlength: 4 });
    const next = el("input", { class: "input", type: "number", min: 1, value: s.studio.skuNext });
    let sku = s.studio.sku, enhance = s.studio.enhance, priceMode = s.studio.priceMode;
    const priceSeg = el("div", { class: "seg" }, [["fast", "Vendre vite"], ["balanced", "Équilibré"], ["high", "Patient"]].map(([v, l]) => {
      const b = segBtn(l, priceMode === v, () => { priceMode = v; priceSeg.querySelectorAll(".seg-btn").forEach((x) => x.classList.toggle("active", x === b)); });
      return b;
    }));
    const w = sheet("Style et réglages du Studio", el("div", { class: "settings" },
      el("section", {}, el("h3", {}, "Ton style d'écriture"),
        el("p", { class: "muted small" }, "L'IA écrit chaque annonce comme toi. Elle l'apprend sur tes annonces en ligne ; tu peux le retoucher."),
        style, learn),
      el("section", {}, el("h3", {}, "Prix conseillé"), el("p", { class: "muted small" }, "Calculé sur les annonces semblables en ligne."), priceSeg),
      el("section", {}, el("h3", {}, "Description"),
        el("label", { class: "field" }, el("span", { class: "flabel" }, "Bloc ajouté à la fin"), footer),
        el("div", { class: "line" }, el("span", {}, el("b", {}, "Référence automatique"), el("span", { class: "muted small" }, "Une référence courte (ex. A042) à la fin de la description, pour retrouver l'article.")),
          switchEl("Référence automatique", sku, (v) => { sku = v; })),
        el("div", { class: "grid2" }, el("label", { class: "field" }, el("span", { class: "flabel" }, "Préfixe"), prefix), el("label", { class: "field" }, el("span", { class: "flabel" }, "Prochain numéro"), next))),
      el("section", {}, el("h3", {}, "Photos"),
        el("div", { class: "line" }, el("span", {}, el("b", {}, "Retouche automatique"), el("span", { class: "muted small" }, "Lumière et contraste corrigés, sur l'appareil. Désactivable article par article.")),
          switchEl("Retouche automatique", enhance, (v) => { enhance = v; })))),
      el("button", { class: "btn primary wide", onclick: async () => {
        await store.saveSettings({ studio: { style: style.value.trim(), footer: footer.value, sku, skuPrefix: prefix.value.trim(), skuNext: Math.max(1, Number(next.value) || 1), enhance, priceMode } });
        await settings();
        w.remove();
        flash("Réglages enregistrés");
      } }, "Enregistrer"));
  }

  /* ───────── Petits composants ───────── */
  function switchEl(label, on, save) {
    const b = el("button", { class: "switch", role: "switch", type: "button", "aria-checked": String(!!on), "aria-label": label, onclick: async (e) => {
      e.preventDefault();
      const v = b.getAttribute("aria-checked") !== "true";
      b.setAttribute("aria-checked", String(v));
      await save(v);
    } });
    return b;
  }
  function empty(icon, title, text, action, onclick) {
    return el("div", { class: "empty" }, el("div", { class: "empty-art" }, ico(icon, 30)), el("h2", {}, title), el("p", {}, text),
      action ? el("button", { class: "btn primary", onclick }, action) : null);
  }

  /* ───────── Points d'entrée ───────── */
  root.VP.studio = { open, close };
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg && msg.type === "vp:openStudio") { open(msg.step); reply && reply({ ok: true }); }
    return false;
  });
  // Formulaire « Vendre » pré-rempli depuis le Studio
  catalog.fillSellFormIfAsked((t) => {
    const n = document.createElement("div");
    n.textContent = t;
    n.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;background:#211d27;color:#fff;font:14px system-ui,sans-serif;padding:12px 16px;border-radius:14px;max-width:90vw;box-shadow:0 8px 30px rgba(0,0,0,.3)";
    document.documentElement.append(n);
    setTimeout(() => n.remove(), 7000);
  }).catch(() => {});
  if (/#vintpilot-studio/.test(location.hash)) open();
})(globalThis);
