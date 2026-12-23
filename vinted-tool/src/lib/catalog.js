/*
 * VintPilot Studio — correspondance avec les listes de Vinted et publication.
 *  - catégories, marques, tailles, couleurs, états : on lit les listes de Vinted quand elles répondent,
 *    sinon on s'appuie sur tes propres annonces (mêmes catégories et tailles que d'habitude)
 *  - prix conseillé : fourchette des annonces semblables en ligne
 *  - publication : envoi des photos puis création de l'annonce (ou d'un brouillon Vinted)
 * L'API de Vinted n'est pas documentée : chaque appel a un plan B, et ce qui échoue est expliqué.
 */
(function (root) {
  const { api, store, photos } = root.VP;

  /* ───────── Listes fixes de Vinted ───────── */
  const CONDITIONS = [
    { id: 6, title: "Neuf avec étiquette" },
    { id: 1, title: "Neuf sans étiquette" },
    { id: 2, title: "Très bon état" },
    { id: 3, title: "Bon état" },
    { id: 4, title: "Satisfaisant" },
  ];
  // Couleurs de Vinted (secours si la liste en ligne ne répond pas)
  const COLORS = [
    [1, "Noir"], [3, "Gris"], [12, "Blanc"], [20, "Crème"], [4, "Beige"], [21, "Abricot"], [11, "Orange"],
    [22, "Corail"], [7, "Rouge"], [23, "Bordeaux"], [5, "Rose"], [24, "Rose pâle"], [6, "Violet"], [25, "Lila"],
    [26, "Bleu clair"], [9, "Bleu"], [27, "Marine"], [17, "Turquoise"], [30, "Menthe"], [10, "Vert"],
    [28, "Vert foncé"], [16, "Kaki"], [2, "Marron"], [29, "Moutarde"], [8, "Jaune"], [13, "Argenté"],
    [14, "Doré"], [15, "Multicolore"],
  ].map(([id, title]) => ({ id, title }));
  const PACKAGES = { petit: 1, moyen: 2, grand: 3 };

  /* ───────── Texte : comparaison souple ───────── */
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const stem = (w) => (w.length > 3 ? w.replace(/(es|s|x)$/, "") : w);
  const words = (s) => norm(s).split(" ").filter((w) => w.length > 1).map(stem);
  function overlap(a, b) {
    const A = new Set(words(a)), B = new Set(words(b));
    if (!A.size || !B.size) return 0;
    let n = 0;
    for (const w of A) if (B.has(w)) n++;
    return n / Math.sqrt(A.size * B.size);
  }

  /* ───────── Catégories ───────── */
  let catalogCache = null;
  /** Toutes les catégories finales de Vinted : [{ id, path: "Hommes > Vêtements > Jeans > Jeans droits", title }] */
  async function catalogs() {
    if (catalogCache) return catalogCache;
    const saved = await store.get("vintedCatalogs", null);
    if (saved && Date.now() - saved.at < 7 * 864e5 && saved.list.length) return (catalogCache = saved.list);
    const list = [];
    try {
      const data = await api.call("GET", "/api/v2/catalogs");
      const walk = (nodes, trail) => {
        for (const n of nodes || []) {
          const path = [...trail, n.title];
          const kids = n.catalogs || n.children || [];
          if (kids.length) walk(kids, path);
          else list.push({ id: n.id, title: n.title, path: path.join(" > ") });
        }
      };
      walk(data.catalogs || data.items || [], []);
    } catch (_) { /* liste indisponible : on utilisera tes annonces */ }
    if (list.length) await store.set("vintedCatalogs", { at: Date.now(), list });
    return (catalogCache = list);
  }

  /** Meilleures catégories pour un chemin proposé par l'IA ; favorise celles que tu utilises déjà */
  async function matchCatalog(pathText, gender, examples = []) {
    const list = await catalogs();
    const used = new Map(examples.filter((e) => e.catalog_id).map((e) => [e.catalog_id, e]));
    const g = norm(gender);
    const scored = list.map((c) => {
      let score = overlap(pathText, c.path) + overlap(pathText.split(">").pop(), c.title) * 0.8;
      if (g && !norm(c.path).startsWith(g.slice(0, 4))) score *= 0.35;
      if (used.has(c.id)) score += 0.15;
      return { ...c, score };
    }).sort((a, b) => b.score - a.score);
    if (scored.length) return { best: scored[0].score > 0.35 ? scored[0] : null, options: scored.slice(0, 8), source: "vinted" };
    // Sans la liste de Vinted : la catégorie d'une de tes annonces qui ressemble le plus
    const ex = examples.map((e) => ({ id: e.catalog_id, path: e.catalog_path || e.title, title: e.title, score: overlap(pathText, e.title + " " + (e.catalog_path || "")) }))
      .filter((e) => e.id).sort((a, b) => b.score - a.score);
    return { best: ex[0] && ex[0].score > 0.3 ? ex[0] : null, options: ex.slice(0, 8), source: "examples" };
  }
  async function searchCatalogs(q) {
    const list = await catalogs();
    if (!q.trim()) return [];
    return list.map((c) => ({ ...c, score: overlap(q, c.path) + (norm(c.title).includes(norm(q)) ? 1 : 0) }))
      .filter((c) => c.score > 0).sort((a, b) => b.score - a.score).slice(0, 12);
  }

  /* ───────── Marques, tailles, couleurs ───────── */
  const brandCache = new Map();
  async function findBrand(name) {
    const key = norm(name);
    if (!key) return null;
    if (brandCache.has(key)) return brandCache.get(key);
    let found = null;
    for (const path of [`/api/v2/brands?keyword=${encodeURIComponent(name)}`, `/api/v2/item_upload/brands?keyword=${encodeURIComponent(name)}`]) {
      try {
        const data = await api.call("GET", path);
        const list = data.brands || data.items || [];
        found = list.find((b) => norm(b.title) === key) || list.find((b) => norm(b.title).startsWith(key)) || null;
        if (found) found = { id: found.id, title: found.title };
        break;
      } catch (_) {}
    }
    brandCache.set(key, found);
    return found;
  }

  const sizeCache = new Map();
  async function sizesFor(catalogId) {
    if (!catalogId) return [];
    if (sizeCache.has(catalogId)) return sizeCache.get(catalogId);
    let sizes = [];
    for (const path of [`/api/v2/size_groups?catalog_ids=${catalogId}`, `/api/v2/item_upload/size_groups?catalog_ids=${catalogId}`]) {
      try {
        const data = await api.call("GET", path);
        sizes = (data.size_groups || []).flatMap((g) => g.sizes || []).map((x) => ({ id: x.id, title: x.title }));
        break;
      } catch (_) {}
    }
    sizeCache.set(catalogId, sizes);
    return sizes;
  }
  async function matchSize(catalogId, sizeText, examples = []) {
    const t = norm(sizeText);
    if (!t) return null;
    const sizes = await sizesFor(catalogId);
    const pick = (list) => list.find((x) => norm(x.title) === t)
      || list.find((x) => norm(x.title).split(" ").includes(t))
      || list.find((x) => t.split(" ").some((w) => w.length > 0 && norm(x.title).split(" ")[0] === w));
    const hit = pick(sizes);
    if (hit) return hit;
    // Secours : une taille déjà utilisée dans cette catégorie
    const ex = examples.filter((e) => e.size_id && (!catalogId || e.catalog_id === catalogId)).map((e) => ({ id: e.size_id, title: e.size_title || "" }));
    return pick(ex) || null;
  }

  let colorCache = null;
  async function colors() {
    if (colorCache) return colorCache;
    try {
      const data = await api.call("GET", "/api/v2/colors");
      const list = (data.colors || []).map((c) => ({ id: c.id, title: c.title }));
      if (list.length) return (colorCache = list);
    } catch (_) {}
    return (colorCache = COLORS);
  }
  async function matchColors(names) {
    const list = await colors();
    return (names || []).map((n) => list.find((c) => norm(c.title) === norm(n)) || list.find((c) => norm(c.title).startsWith(norm(n))))
      .filter(Boolean).slice(0, 2);
  }

  /* ───────── Tes annonces : exemples de style et de catégories ───────── */
  /** Lit jusqu'à `max` de tes annonces en détail (titre, description, catégorie, taille…) */
  async function ownExamples(max = 12, onProgress) {
    const items = (await api.listMyItems()).slice(0, max);
    const out = [];
    for (let i = 0; i < items.length; i++) {
      try {
        const it = await api.itemRaw(items[i].id);
        if (it) {
          const price = it.price && typeof it.price === "object" ? it.price.amount : it.price;
          out.push({
            id: it.id, title: it.title, description: it.description || "", price: Number(price) || 0,
            catalog_id: it.catalog_id, size_id: it.size_id || null, size_title: it.size_title || (it.size && it.size.title) || "",
            brand_id: it.brand_id || (it.brand_dto && it.brand_dto.id) || null, brand: it.brand || (it.brand_dto && it.brand_dto.title) || "",
            status_id: it.status_id, package_size_id: it.package_size_id || null,
          });
        }
      } catch (_) {}
      onProgress && onProgress(i + 1, items.length);
      await new Promise((r) => setTimeout(r, 400));
    }
    return out;
  }

  /* ───────── Prix des annonces semblables ───────── */
  async function comparables(query, catalogId) {
    if (!query) return null;
    const q = encodeURIComponent(query);
    const paths = [
      `/api/v2/catalog/items?search_text=${q}${catalogId ? "&catalog_ids=" + catalogId : ""}&per_page=48&order=relevance`,
      `/api/v2/catalog/items?search_text=${q}&per_page=48`,
    ];
    for (const path of paths) {
      try {
        const data = await api.call("GET", path);
        const prices = (data.items || []).map((it) => Number(it.price && typeof it.price === "object" ? it.price.amount : it.price))
          .filter((p) => p > 0).sort((a, b) => a - b);
        if (prices.length >= 4) {
          const at = (f) => prices[Math.min(prices.length - 1, Math.floor(f * prices.length))];
          return { n: prices.length, low: at(0.2), median: at(0.5), high: at(0.8), fast: at(0.35) };
        }
      } catch (_) {}
    }
    return null;
  }

  /* ───────── Publication ───────── */
  /** Corps d'annonce au format attendu par Vinted (le même que la republication) */
  function itemBody(d, tempUuid, assigned) {
    const f = d.fields;
    return {
      id: null, currency: "EUR", temp_uuid: tempUuid,
      title: f.title, description: f.description,
      brand_id: f.brand && f.brand.id || null, brand: f.brand ? f.brand.title : f.brandText || null,
      size_id: f.size && f.size.id || null, catalog_id: f.catalog && f.catalog.id,
      isbn: null, is_unisex: false, status_id: f.conditionId, video_game_rating_id: null,
      price: Number(f.price), package_size_id: PACKAGES[f.packageSize] || 2,
      shipment_prices: { domestic: null, international: null },
      color_ids: (f.colors || []).map((c) => c.id).filter(Boolean),
      assigned_photos: assigned, measurement_length: null, measurement_width: null,
      item_attributes: [], manufacturer: null, manufacturer_labelling: null,
    };
  }
  /** Ce qui manque pour publier directement (sinon : formulaire de Vinted) */
  function missing(d) {
    const f = d.fields, m = [];
    if (!f.title || f.title.length < 5) m.push("titre");
    if (!f.description) m.push("description");
    if (!(f.price > 0)) m.push("prix");
    if (!(f.catalog && f.catalog.id)) m.push("catégorie Vinted");
    if (!f.conditionId) m.push("état");
    if (!d.photoIds.length) m.push("photos");
    return m;
  }
  /**
   * Publie un brouillon du Studio : photos (retouchées si demandé) puis annonce.
   * asDraft : enregistre un brouillon sur Vinted au lieu de publier.
   */
  async function publish(d, allPhotos, { asDraft = false } = {}) {
    const miss = missing(d);
    if (miss.length) { const e = new Error("Il manque : " + miss.join(", ")); e.needsForm = true; throw e; }
    const tempUuid = crypto.randomUUID();
    const assigned = [];
    for (const pid of d.photoIds.slice(0, 20)) {
      const p = allPhotos.get(pid);
      if (!p) continue;
      const blob = await photos.renderJpeg(p, { enhance: d.enhance !== false });
      assigned.push({ id: await api.uploadPhotoBlob(blob, tempUuid), orientation: 0 });
    }
    const item = itemBody(d, tempUuid, assigned);
    const payload = { feedback_id: null, push_up: false, parcel: null, upload_session_id: tempUuid };
    const created = asDraft
      ? await api.call("POST", "/api/v2/item_upload/drafts", { draft: item, ...payload })
      : await api.call("POST", api.ENDPOINTS.createItem(), { item, ...payload });
    const id = (created.item && created.item.id) || (created.draft && created.draft.id) || created.id;
    if (!id) throw new Error("Vinted n'a pas confirmé la création");
    return { id };
  }

  /* ───────── Plan B : le formulaire « Vendre » de Vinted, pré-rempli ───────── */
  const FORM_KEY = "vintpilot:sellDraft";
  function openInSellForm(draftId) {
    sessionStorage.setItem(FORM_KEY, draftId);
    location.href = "/items/new";
  }
  /** Sur /items/new : remplit le formulaire avec le brouillon demandé (titre, description, prix, photos) */
  async function fillSellFormIfAsked(flash) {
    const id = sessionStorage.getItem(FORM_KEY);
    if (!id || !/\/items\/new/.test(location.pathname)) return;
    sessionStorage.removeItem(FORM_KEY);
    const d = await photos.db.get("items", id);
    if (!d) return;
    let form = null;
    for (let i = 0; i < 40 && !form; i++) {
      form = document.querySelector('input[name="title"], #title');
      if (!form) await new Promise((r) => setTimeout(r, 500));
    }
    if (!form) return flash && flash("Formulaire Vinted introuvable : copie le texte depuis le Studio");
    const set = (sel, v) => {
      const f = document.querySelector(sel);
      if (!f || v == null || v === "") return;
      const proto = f.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(f, String(v));
      f.dispatchEvent(new Event("input", { bubbles: true }));
      f.dispatchEvent(new Event("change", { bubbles: true }));
    };
    set('input[name="title"], #title', d.fields.title);
    set('textarea[name="description"], #description', d.fields.description);
    set('input[name="price"], #price', d.fields.price);
    // Photos : on les dépose dans le sélecteur de fichiers du formulaire
    const input = document.querySelector('input[type="file"]');
    if (input && typeof DataTransfer === "function") {
      try {
        const dt = new DataTransfer();
        for (const pid of d.photoIds.slice(0, 20)) {
          const p = await photos.db.get("photos", pid);
          if (p) dt.items.add(new File([await photos.renderJpeg(p, { enhance: d.enhance !== false })], `photo-${dt.items.length + 1}.jpg`, { type: "image/jpeg" }));
        }
        input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      } catch (_) {}
    }
    d.status = "form";
    await photos.db.put("items", d);
    flash && flash("Annonce pré-remplie : choisis catégorie, taille et état, puis publie");
  }

  root.VP.catalog = {
    CONDITIONS, COLORS, catalogs, matchCatalog, searchCatalogs, findBrand, sizesFor, matchSize, colors, matchColors,
    ownExamples, comparables, publish, missing, openInSellForm, fillSellFormIfAsked, overlap, norm,
  };
})(globalThis);
