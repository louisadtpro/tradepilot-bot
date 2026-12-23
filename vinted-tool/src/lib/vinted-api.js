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
    notifications: (page) => learnedPath("notifications", page) || `/api/v2/notifications?page=${page}&per_page=30`,
    createConversation: () => `/api/v2/conversations`,
    conversation: (id) => `/api/v2/conversations/${id}`,
    reply: (id) => `/api/v2/conversations/${id}/replies`,
    inbox: (page) => `/api/v2/inbox?page=${page}&per_page=20`,
    sendOffer: (tid) => `/api/v2/transactions/${tid}/offers`,
    acceptOfferRequest: (tid, oid) => `/api/v2/transactions/${tid}/offer_requests/${oid}/accept`,
    rejectOfferRequest: (tid, oid) => `/api/v2/transactions/${tid}/offer_requests/${oid}/reject`,
    transaction: (tid) => `/api/v2/transactions/${tid}`,
    labelUrl: (sid) => `/api/v2/shipments/${sid}/label_url`,
    soldOrders: (page) => learnedPath("soldOrders", page) || `/api/v2/my_orders?type=sold&status=all&per_page=50&page=${page}`,
  };

  /* ───────── Apprentissage des adresses ─────────
   * L'API de Vinted n'est pas documentée et change. Quand tu ouvres une page de Vinted,
   * le site appelle lui-même son API : VintPilot regarde ces adresses (Resource Timing)
   * et retient celles des notifications et des ventes pour les réutiliser. */
  const LEARN = {
    notifications: /\/api\/[^?]*notification/i,
    label: /\/api\/[^?]*label/i,
    soldOrders: /(my_orders|orders|transactions)[^?]*\?(.*&)?(type|status|filter|kind|role)=(sold|sell|seller)|\/(sold|sales)[^a-z]|(my_orders|orders)\/(sold|sales)/i,
  };
  let learned = {};
  const ownCalls = new Set(); // nos propres requêtes ne doivent pas être « apprises »
  const seenApi = []; // adresses d'API appelées par la page (pour le diagnostic)
  function learnedPath(kind, page) {
    const t = learned[kind];
    return t ? t.replace("{page}", page) : null;
  }
  function scanEntries(entries) {
    for (const e of entries) {
      let u;
      try { u = new URL(e.name); } catch (_) { continue; }
      const external = /^api\./.test(u.hostname) && u.hostname.endsWith(location.hostname.replace(/^www\./, ""));
      if (external) {
        const short = u.host + u.pathname.replace(/\d{3,}/g, "…");
        if (!seenApi.includes(short)) { seenApi.unshift(short); seenApi.length = Math.min(seenApi.length, 40); }
      } else if (u.origin !== location.origin || !u.pathname.includes("/api/")) continue;
      // Les adresses sur api.vinted.fr sont retenues en entier (autre domaine)
      const path = external ? u.href : u.pathname + u.search;
      if (ownCalls.has(path)) continue;
      if (!external && !seenApi.includes(u.pathname)) { seenApi.unshift(u.pathname); seenApi.length = Math.min(seenApi.length, 40); }
      for (const [kind, re] of Object.entries(LEARN)) {
        if (!re.test(external ? u.pathname + u.search : path)) continue;
        if (kind === "notifications" && /unread|count/i.test(u.pathname)) continue;
        const tpl = path.replace(/([?&]page=)\d+/, "$1{page}")
          .replace(/(shipments\/)\d+/, "$1{sid}").replace(/(transactions\/)\d+/, "$1{tid}");
        if (kind === "label" && !/\{(sid|tid)\}/.test(tpl)) continue;
        if (learned[kind] === tpl) continue;
        learned[kind] = tpl;
        root.VP.store.set("learnedEndpoints", learned);
        root.VP.store.log("ok", `Adresse apprise (${({ notifications: "notifications", soldOrders: "ventes", label: "bordereaux" })[kind]}) : ${tpl}`);
      }
    }
  }
  root.VP.store.get("learnedEndpoints", {}).then((v) => {
    learned = v || {};
    try {
      scanEntries(performance.getEntriesByType("resource"));
      new PerformanceObserver((list) => scanEntries(list.getEntries())).observe({ type: "resource", buffered: true });
    } catch (_) {}
  });
  /* ───────── Lecture d'une page de Vinted (quand l'API répond 404) ─────────
   * Certaines pages arrivent toutes faites dans le HTML (Next.js) : les données sont
   * dans __NEXT_DATA__ ou dans les blocs self.__next_f.push([1,"..."]). On les décode
   * puis on récupère les objets JSON qui contiennent une clé donnée. */
  async function fetchPageText(path) {
    ownCalls.add(path);
    const res = await fetch(path, { credentials: "include", headers: { Accept: "text/html" } });
    const html = await res.text();
    return { status: res.status, html, text: decodePagePayload(html) };
  }
  function decodePagePayload(html) {
    let out = "";
    const nd = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (nd) out += nd[1] + "\n";
    const re = /self\.__next_f\.push\(\[\d+,("(?:[^"\\]|\\[\s\S])*")\]\)/g;
    let m;
    while ((m = re.exec(html))) { try { out += JSON.parse(m[1]); } catch (_) {} }
    return out || html;
  }
  function matchBrace(t, s) {
    let depth = 0, inStr = false;
    for (let i = s; i < t.length && i - s < 20000; i++) {
      const c = t[i];
      if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) return i;
    }
    return -1;
  }
  /** Objets JSON du texte qui ont `key` au premier niveau */
  function extractObjects(text, key, max = 200) {
    const out = [], starts = new Set(), needle = `"${key}"`;
    let idx = text.indexOf(needle);
    while (idx !== -1 && out.length < max) {
      let start = idx;
      for (let tries = 0; tries < 6; tries++) {
        start = text.lastIndexOf("{", start - 1);
        if (start < 0 || idx - start > 4000) break;
        const end = matchBrace(text, start);
        if (end <= idx) continue;
        try {
          const o = JSON.parse(text.slice(start, end + 1));
          if (o && typeof o === "object" && key in o) {
            if (!starts.has(start)) { starts.add(start); out.push(o); }
            break;
          }
        } catch (_) {}
      }
      idx = text.indexOf(needle, idx + needle.length);
    }
    return out;
  }
  /* La vraie page Notifications n'est pas forcément /notifications : on retient celle
   * où des notifications de favoris ont été vues à l'écran. */
  const FAV_LINE = /^\s*(\S+)\s+a ajouté ton article\s+([\s\S]+?)\s+à ses favoris/i;
  let notifPagePath = null;
  root.VP.store.get("notifPagePath", null).then((v) => { if (v) notifPagePath = v; });
  function pageCandidates() {
    return [...new Set([notifPagePath, "/member/notifications", "/notifications"].filter(Boolean))];
  }
  async function fetchNotifPage() {
    let last;
    for (const path of pageCandidates()) {
      last = await fetchPageText(path).catch(() => null);
      if (last && last.status < 400) return { path, ...last };
    }
    return { path: pageCandidates().pop(), ...(last || { status: 0, html: "", text: "" }) };
  }
  function objectsIn(text) {
    for (const key of ["entry_type", "subject_id", "notification_type"]) {
      const objs = extractObjects(text, key);
      if (objs.length) return objs;
    }
    return [];
  }
  async function notificationsFromPage() {
    for (const path of pageCandidates()) {
      const r = await fetchPageText(path).catch(() => null);
      if (!r || r.status >= 400) continue;
      const objs = objectsIn(r.text);
      if (objs.length) return objs;
    }
    return [];
  }

  /** Favoris lus directement dans l'affichage d'une page de notifications */
  function favoritesFromDom(doc) {
    const out = [], rows = new Set();
    if (!doc || !doc.body) return out;
    const walker = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */);
    let node;
    while ((node = walker.nextNode())) {
      if (!/a ajouté ton article/i.test(node.nodeValue || "")) continue;
      // Remonte jusqu'à la ligne : le plus grand bloc qui ne contient qu'une notification
      let row = node.parentElement;
      for (let up = 0; up < 8 && row.parentElement; up++) {
        const parentText = row.parentElement.textContent || "";
        if ((parentText.match(/a ajouté ton article/gi) || []).length > 1) break;
        row = row.parentElement;
      }
      if (rows.has(row)) continue;
      rows.add(row);
      const text = (row.textContent || "").replace(/\s+/g, " ").trim();
      const m = text.match(FAV_LINE);
      if (!m) continue;
      const hrefs = [row, ...row.querySelectorAll("a[href]")].map((a) => a.getAttribute && a.getAttribute("href")).filter(Boolean);
      const find = (re) => { for (const h of hrefs) { const x = h.match(re); if (x) return x[1] || x[2]; } return null; };
      out.push({
        username: m[1].replace(/[^\w.\-]/g, ""),
        title: m[2].trim(),
        itemId: find(/items\/(\d+)|[?&]item_id=(\d+)/),
        userId: find(/member\/(\d+)|[?&]receiver_id=(\d+)/),
        hrefs,
        body: text.slice(0, 300),
      });
    }
    return out;
  }
  // Quand la page de notifications est ouverte, on garde ce qu'elle affiche
  async function captureDomFavorites() {
    const found = favoritesFromDom(document);
    if (!found.length) return found;
    if (/notif/i.test(location.pathname) && notifPagePath !== location.pathname) {
      notifPagePath = location.pathname;
      await root.VP.store.set("notifPagePath", notifPagePath);
      root.VP.store.log("ok", `Page des notifications reconnue : ${notifPagePath}`);
    }
    const prev = (await root.VP.store.get("domFavorites", null)) || { list: [] };
    const key = (f) => `${f.username}|${f.itemId || f.title}`;
    const fresh = found.map(({ hrefs, ...f }) => ({ ...f, hrefs: hrefs.slice(0, 6), at: Date.now() }));
    const merged = [...fresh, ...(prev.list || []).filter((f) => !fresh.some((n) => key(n) === key(f)) && Date.now() - (f.at || 0) < 3 * 24 * 3600e3)].slice(0, 100);
    await root.VP.store.set("domFavorites", { at: Date.now(), list: merged });
    return found;
  }
  if (typeof document !== "undefined") {
    for (const ms of [2500, 8000, 20000]) setTimeout(() => captureDomFavorites().catch(() => {}), ms);
    // La cloche 🔔 ouvre une liste sur n'importe quelle page : on la lit dès qu'elle apparaît
    let pending = null;
    const watch = () => {
      try {
        new MutationObserver(() => {
          if (pending) return;
          pending = setTimeout(() => { pending = null; captureDomFavorites().catch(() => {}); }, 1500);
        }).observe(document.body, { childList: true, subtree: true });
      } catch (_) {}
    };
    if (document.body) watch(); else document.addEventListener("DOMContentLoaded", watch);
  }
  // Retrouve l'identifiant d'un membre à partir de son pseudo (/member/pseudo redirige vers /member/123-pseudo)
  const userIdCache = {};
  async function userIdFromName(name) {
    if (!name) return null;
    if (userIdCache[name] !== undefined) return userIdCache[name];
    const esc = name.replace(/[.\-]/g, "\\$&");
    const inHtml = (html) => { const x = html.match(new RegExp(`member\\/(\\d+)-${esc}(?![\\w.\\-])`, "i")); return x && x[1]; };
    let id = null;
    // 1) l'API de recherche de membres
    try {
      const data = await call("GET", `/api/v2/users?page=1&per_page=20&search_text=${encodeURIComponent(name)}`);
      const u = firstArray(data, ["users"]).find((x) => String(x.login || "").toLowerCase() === name.toLowerCase());
      if (u) id = String(u.id);
    } catch (_) {}
    // 2) les pages du site (profil par pseudo, recherche de membres)
    for (const path of [`/member/${encodeURIComponent(name)}`, `/member/general/search?search_text=${encodeURIComponent(name)}`]) {
      if (id) break;
      try {
        ownCalls.add(path);
        const res = await fetch(path, { credentials: "include", headers: { Accept: "text/html" } });
        const m = (res.url || "").match(/member\/(\d+)/);
        if (m && !/general/.test(res.url)) id = m[1];
        else if (res.ok) { const html = await res.text(); id = inHtml(html) || inHtml(decodePagePayload(html)); }
      } catch (_) {}
    }
    return (userIdCache[name] = id);
  }

  /** Rapport sur la page Notifications, à copier pour me l'envoyer si les favoris ne marchent pas */
  async function analyzeNotificationsPage() {
    const lines = [`Page ouverte : ${location.pathname}`];
    const dom = favoritesFromDom(document);
    lines.push(`Favoris visibles à l'écran : ${dom.length}`);
    if (dom[0]) lines.push("1er favori : " + JSON.stringify(dom[0]).slice(0, 600));
    if (dom.length) await captureDomFavorites();
    const res = performance.getEntriesByType("resource").map((e) => e.name).filter((n) => /notif/i.test(n));
    lines.push(`Appels « notif » vus : ${res.length ? [...new Set(res.map((n) => n.split("?")[0]))].slice(0, 8).join(" · ") : "aucun"}`);
    const { path, status, html, text } = await fetchNotifPage();
    lines.push(`Page ${path} → ${status}, HTML ${html.length} car., données décodées ${text.length} car.`);
    lines.push(`__NEXT_DATA__ : ${/__NEXT_DATA__/.test(html) ? "oui" : "non"} · blocs next_f : ${(html.match(/self\.__next_f\.push/g) || []).length}`);
    const objs = await notificationsFromPage().catch(() => []);
    lines.push(`Objets de notification trouvés : ${objs.length}`);
    if (objs[0]) lines.push("Exemple : " + JSON.stringify(objs[0]).slice(0, 700));
    if (!dom.length && !objs.length) lines.push("→ Ouvre la page Notifications de Vinted (la cloche 🔔 puis « Voir tout »), attends qu'elle s'affiche, puis relance l'analyse.");
    return lines.join("\n");
  }

  /** Premier tableau trouvé dans une réponse (le nom de la clé change selon les versions de l'API) */
  function firstArray(data, keys) {
    for (const k of keys) if (data && Array.isArray(data[k])) return data[k];
    for (const v of Object.values(data || {})) if (Array.isArray(v)) return v;
    return [];
  }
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
    const external = /^https?:\/\//.test(path) && !path.startsWith(location.origin);
    if (!external) {
      const csrf = csrfToken();
      if (csrf) headers["X-CSRF-Token"] = csrf;
      const anon = readCookie("anon_id");
      if (anon) headers["X-Anon-Id"] = anon;
    } else {
      const tok = readCookie("access_token_web");
      if (tok) headers.Authorization = `Bearer ${tok}`;
    }
    if (body && !isForm) headers["Content-Type"] = "application/json";
    ownCalls.add(path);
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

  /** Télécharge une photo d'annonce, avec nouvelles tentatives (« Load failed » sur iPad) */
  async function downloadPhoto(url) {
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, { credentials: "omit", cache: attempt ? "reload" : "default" });
        if (!res.ok) throw new Error(`photo → ${res.status}`);
        return await res.blob();
      } catch (e) {
        lastErr = e;
        if (root.VP.fetchBlob) {
          try { return await root.VP.fetchBlob(url); } catch (e2) { lastErr = e2; }
        }
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
    throw new Error(`Téléchargement d'une photo impossible (${lastErr && lastErr.message})`);
  }

  async function reuploadPhoto(url, tempUuid) {
    return uploadPhotoBlob(await downloadPhoto(url), tempUuid);
  }
  /** Envoie une photo (Blob JPEG) à Vinted ; renvoie son identifiant */
  async function uploadPhotoBlob(blob, tempUuid) {
    const fd = new FormData();
    fd.append("photo[type]", "item");
    fd.append("photo[temp_uuid]", tempUuid);
    fd.append("photo[file]", blob, "photo.jpg");
    let data;
    try {
      data = await call("POST", ENDPOINTS.uploadPhoto(), fd, true);
    } catch (e) {
      if (e.status) throw e; // vraie erreur de Vinted
      await new Promise((r) => setTimeout(r, 3000)); // coupure réseau : on réessaie une fois
      data = await call("POST", ENDPOINTS.uploadPhoto(), fd, true);
    }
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
    let list, apiError = null;
    try {
      list = firstArray(await call("GET", ENDPOINTS.notifications(1)), ["notifications"]);
    } catch (e) {
      if (!(e.status === 404 || e.status === 401 || e.status === 403)) throw e;
      apiError = e;
      // Plan B : lire les notifications dans la page de Vinted
      list = await notificationsFromPage().catch(() => []);
    }
    const favs = list
      .map((n) => (n && !n.body ? { ...n, body: n.message || n.text || n.title || "" } : n))
      .filter((n) => n && (FAVORITE_ENTRY_TYPES.includes(n.entry_type) || FAVORITE_TEXT.test(n.body || "")))
      .map((n) => {
        const link = n.link || n.url || n.path || "";
        const itemMatch = link.match(/items\/(\d+)|[?&]item_id=(\d+)/);
        const userMatch = link.match(/(?:member|user)[s]?\/(\d+)|[?&]receiver_id=(\d+)/);
        return {
          id: n.id,
          userId: n.user_id || (n.user && n.user.id) || (userMatch && (userMatch[1] || userMatch[2])),
          itemId: n.subject_id || n.item_id || (itemMatch && (itemMatch[1] || itemMatch[2])),
          username: (n.body || "").split(/\s/)[0].replace(/[^\w.\-]/g, "") || "",
          body: n.body,
        };
      });
    if (!favs.length) {
      // Plan C : ce que la page Notifications affiche (à l'écran, ou gardé de la dernière visite)
      let dom = favoritesFromDom(document);
      if (dom.length) await captureDomFavorites();
      else {
        const saved = await root.VP.store.get("domFavorites", null);
        if (saved && Date.now() - saved.at < 3 * 24 * 3600e3) dom = saved.list || [];
      }
      if (!dom.length && !apiError) return [];
      if (!dom.length) {
        apiError.message += " — et rien trouvé dans la page Notifications. Ouvre la page Notifications de Vinted (cloche 🔔 > Voir tout), puis relance. Sinon : Journal > 🔧 Diagnostic > « Analyser la page Notifications », et envoie le résultat.";
        throw apiError;
      }
      for (const f of dom) favs.push({ ...f, userId: f.userId || (await userIdFromName(f.username)) });
    }
    return favs.filter((f) => f.itemId || f.title);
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
    try {
      return await call("POST", ENDPOINTS.reply(conversationId), {
        reply: { body, photo_temp_uuids: null, is_personal_data_sharing_check_skipped: false },
      });
    } catch (e) {
      if (e.status !== 404) throw e;
      // L'adresse a changé : on passe par la page de la conversation de Vinted
      return sendViaPage(`/inbox/${conversationId}`, body);
    }
  }

  /* ───────── Envoi par les pages de Vinted ─────────
   * Quand l'API ne répond plus (adresses changées), on ouvre la page de Vinted dans un cadre
   * invisible, on écrit le message dans sa zone de texte et on clique sur son bouton
   * « Envoyer » : c'est le site lui-même qui envoie, avec ses adresses du moment. */
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  /** Bouton « Envoyer » voisin de la zone de texte (on remonte de quelques niveaux, pas toute la page) */
  function findSendButton(doc, ta) {
    const label = (b) => `${b.getAttribute("aria-label") || ""} ${b.getAttribute("title") || ""} ${b.getAttribute("data-testid") || ""} ${b.textContent || ""}`;
    for (let el = ta.parentElement, i = 0; el && i < 6 && el !== doc.body; el = el.parentElement, i++) {
      const buttons = [...el.querySelectorAll("button, [role=button]")];
      const hit = buttons.find((b) => /envoyer|send|submit/i.test(label(b))) || (el.tagName === "FORM" && el.querySelector("button[type=submit]"));
      if (hit) return hit;
    }
    return null;
  }
  async function sendViaPage(path, body, { timeout = 30000 } = {}) {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;left:-12000px;top:0;width:1024px;height:900px;opacity:0;pointer-events:none;border:0";
    frame.src = path;
    document.body.appendChild(frame);
    try {
      let doc, ta, btn = null;
      // On attend une zone de texte accompagnée de son bouton « Envoyer »
      for (const t0 = Date.now(); Date.now() - t0 < timeout; ) {
        await wait(500);
        try { doc = frame.contentDocument; } catch (_) { doc = null; }
        if (!doc) throw new Error("Vinted refuse d'ouvrir sa messagerie en arrière-plan");
        const areas = [...doc.querySelectorAll("textarea:not([disabled])")];
        const withBtn = areas.find((a) => findSendButton(doc, a));
        ta = withBtn || areas[0];
        if (withBtn || (ta && Date.now() - t0 > 8000)) break;
      }
      if (!ta) throw new Error(`zone de message introuvable dans la page ${path}`);
      await wait(800);
      const win = frame.contentWindow;
      ta.focus();
      Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, "value").set.call(ta, body);
      ta.dispatchEvent(new win.Event("input", { bubbles: true }));
      ta.dispatchEvent(new win.Event("change", { bubbles: true }));
      await wait(700);
      btn = findSendButton(doc, ta);
      for (let i = 0; btn && btn.disabled && i < 10; i++) { await wait(300); btn = findSendButton(doc, ta); }
      if (btn && btn.disabled) throw new Error("le bouton Envoyer de Vinted reste grisé");
      if (btn) btn.click();
      else ta.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
      const probe = body.slice(0, 40);
      for (const t0 = Date.now(); Date.now() - t0 < 15000; ) {
        await wait(500);
        const cur = doc.querySelector("textarea");
        const shown = (doc.body.innerText || "").includes(probe);
        if (shown || (cur && cur.value.trim() === "")) {
          const m = (win.location.pathname || "").match(/inbox\/(\d+)/);
          await wait(1000); // laisse partir la requête avant de fermer le cadre
          return { viaPage: true, conversationId: m ? m[1] : null };
        }
      }
      throw new Error(`envoi non confirmé par la page ${path}${btn ? "" : " (bouton Envoyer introuvable)"}`);
    } finally {
      frame.remove();
    }
  }

  /** Écrit à un membre au sujet d'un article : API, sinon page « Je le veux » de Vinted */
  async function messageAboutItem(itemId, userId, body) {
    try {
      const conv = await openConversation(itemId, userId);
      await sendMessage(conv.id, body);
      return { conversation: conv };
    } catch (e) {
      if (e.status !== 404) throw e;
      await sendViaPage(`/inbox/want_it?receiver_id=${encodeURIComponent(userId)}&item_id=${encodeURIComponent(itemId)}`, body);
      return { conversation: null, viaPage: true };
    }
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

  /** Toutes les ventes du compte : [{id, date, title, price, currency, status, thumb, itemId}]
   * 1) l'API (adresse connue ou apprise) ; 2) sinon on ouvre la page « Vendus » en arrière-plan :
   * Vinted y appelle sa propre API (VintPilot apprend l'adresse et la réutilise) et, à défaut,
   * on lit les ventes affichées. */
  async function listSoldOrders(maxPages = 40) {
    let apiErr;
    try {
      return await soldOrdersFromApi(maxPages);
    } catch (e) {
      if (e.status === 429) throw e;
      apiErr = e;
    }
    const before = learned.soldOrders;
    const fromPage = await soldOrdersFromPage().catch((e) => ({ rows: [], error: e }));
    if (learned.soldOrders && learned.soldOrders !== before) {
      try { return await soldOrdersFromApi(maxPages); } catch (_) { /* on garde la lecture de la page */ }
    }
    if (fromPage.rows.length) return fromPage.rows;
    apiErr.message += " — et la page « Vendus » de Vinted n'a rien donné" + (fromPage.error ? ` (${fromPage.error.message})` : "")
      + ". Journal > Diagnostic > « Analyser la page Vendus », puis envoie le résultat.";
    throw apiErr;
  }

  async function soldOrdersFromApi(maxPages) {
    const out = [];
    for (let page = 1; page <= maxPages; page++) {
      const data = await call("GET", ENDPOINTS.soldOrders(page));
      const orders = firstArray(data, ["my_orders", "orders", "transactions"]);
      for (const o of orders) {
        const priceObj = o.price && typeof o.price === "object" ? o.price : null;
        const statusText = String(o.status || o.transaction_user_status || "").toLowerCase();
        out.push({
          id: String(o.transaction_id || o.id),
          date: parseDate(o.date || o.created_at || o.updated_at),
          title: o.title || (o.item && o.item.title) || "Article",
          price: Number(priceObj ? priceObj.amount : o.price) || 0,
          currency: (priceObj && priceObj.currency_code) || "EUR",
          status: saleStatus(statusText),
          statusText: o.status || "",
          thumb: (o.photo && (o.photo.url || (o.photo.thumbnails && o.photo.thumbnails[0] && o.photo.thumbnails[0].url))) || "",
          itemId: o.item_id || (o.item && o.item.id) || null,
          conversationId: o.conversation_id || null,
          buyer: (o.opposite_user && o.opposite_user.login) || (o.user && o.user.login) || o.buyer_login || "",
        });
      }
      const pag = data && data.pagination;
      if (!orders.length || (pag && page >= pag.total_pages)) break;
      if (!/\{page\}/.test(learned.soldOrders || "{page}")) break; // adresse apprise sans pagination
    }
    return out;
  }
  function saleStatus(text) {
    const t = String(text || "").toLowerCase();
    return /annul|cancel|rembours|refund/.test(t) ? "cancelled" : /termin|complet|finalis/.test(t) ? "completed" : "pending";
  }

  /* ── Ventes lues dans l'affichage de la page « Vendus » ── */
  const SOLD_PAGES = ["/my_orders/sold", "/my_orders?type=sold", "/my_orders"];
  const PRICE_RE = /(\d[\d   .]*(?:,\d{1,2})?|\d+\.\d{1,2})\s*(?:€|EUR)/i;
  const STATUS_RE = /termin|finalis|annul|rembours|envoy|expédi|livr|bordereau|en cours|en attente|colis|paiement|commande|vendu/i;
  const DATE_RE = /(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4})/;

  function soldFromDom(doc) {
    if (!doc || !doc.body) return [];
    const rows = [];
    const walker = doc.createTreeWalker(doc.body, 4 /* texte */);
    let node;
    while ((node = walker.nextNode())) {
      if (!PRICE_RE.test(node.nodeValue || "")) continue;
      // On remonte jusqu'à la ligne de la commande : un lien ou un bloc avec une photo
      let row = node.parentElement;
      for (let i = 0; row && i < 8; i++, row = row.parentElement) {
        if (row.matches("a[href], li, [role=listitem], [data-testid*=order], [data-testid*=transaction]")) break;
        if (row.querySelector("img") && (row.innerText || row.textContent || "").length < 400) break;
      }
      if (!row || row === doc.body || rows.includes(row)) continue;
      if (row.closest("header, nav, footer")) continue;
      if (!row.querySelector("img") && !row.closest("a[href]") && !row.querySelector("a[href]")) continue;
      rows.push(row);
    }
    // Un bloc qui en contient un autre n'est pas une ligne
    const leaves = rows.filter((r) => !rows.some((o) => o !== r && r.contains(o)));
    const out = [], seen = new Set();
    for (const row of leaves) {
      const text = (row.innerText || row.textContent || "").trim();
      if (!text || text.length > 600) continue;
      const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
      const priceLine = lines.find((l) => PRICE_RE.test(l));
      const pm = priceLine && priceLine.match(PRICE_RE);
      const price = pm ? Number(pm[1].replace(/[   ]/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", ".")) || 0 : 0;
      const a = row.closest("a[href]") || row.querySelector("a[href]");
      const href = a ? a.getAttribute("href") || "" : "";
      const img = row.querySelector("img");
      const statusText = lines.find((l) => l !== priceLine && STATUS_RE.test(l) && l.length < 90) || "";
      const title = (img && img.alt && img.alt.trim().length > 1 && img.alt.trim())
        || lines.find((l) => l !== priceLine && l !== statusText && !DATE_RE.test(l) && l.length > 1) || "Article";
      const dm = text.match(DATE_RE);
      const date = dm ? new Date(+(dm[3].length === 2 ? "20" + dm[3] : dm[3]), +dm[2] - 1, +dm[1]).getTime() : null;
      const tm = href.match(/transactions?\/(\d+)/), cm = href.match(/inbox\/(\d+)/), im = href.match(/items\/(\d+)/);
      const id = tm ? tm[1] : cm ? "conv-" + cm[1] : "page-" + (title + "|" + price).toLowerCase().replace(/\s+/g, " ");
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        id, date: date || Date.now(), dateGuessed: !date, title: title.slice(0, 120), price, currency: "EUR",
        status: saleStatus(statusText), statusText, thumb: (img && img.src) || "",
        itemId: im ? im[1] : null, conversationId: cm ? cm[1] : null, buyer: "", fromPage: true,
      });
    }
    return out;
  }

  /** Ouvre une page de Vinted dans un cadre caché ; `check(doc, win)` dit quand c'est prêt */
  async function loadInFrame(path, check, { timeout = 25000 } = {}) {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;left:-12000px;top:0;width:1024px;height:1400px;opacity:0;pointer-events:none;border:0";
    frame.src = path;
    document.body.appendChild(frame);
    const calls = new Set();
    try {
      let doc, win, res;
      for (const t0 = Date.now(); Date.now() - t0 < timeout; ) {
        await wait(800);
        try { doc = frame.contentDocument; win = frame.contentWindow; } catch (_) { doc = null; }
        if (!doc) throw new Error("Vinted refuse d'ouvrir la page en arrière-plan");
        try {
          const entries = win.performance.getEntriesByType("resource");
          scanEntries(entries);
          for (const e of entries) if (/\/api\/|^https:\/\/api\./.test(e.name)) calls.add(e.name.replace(/\?.*/, "").replace(/\d{3,}/g, "…"));
        } catch (_) {}
        res = check(doc, win, false);
        if (res) break;
      }
      if (!res) res = check(doc, win, true);
      return { ...res, path: (win && win.location.pathname + win.location.search) || path, calls: [...calls] };
    } finally {
      frame.remove();
    }
  }

  async function soldOrdersFromPage() {
    let last = { rows: [] };
    for (const path of SOLD_PAGES) {
      let prevCount = -1, stable = 0;
      const before = learned.soldOrders;
      last = await loadInFrame(path, (doc, win, final) => {
        const rows = soldFromDom(doc);
        if (learned.soldOrders !== before) return { rows, learnedApi: true };
        if (final) return { rows };
        if (rows.length && rows.length === prevCount) stable++; else stable = 0;
        prevCount = rows.length;
        try { win.scrollTo(0, doc.body.scrollHeight); } catch (_) {} // charge la suite de la liste
        return stable >= 3 ? { rows } : null;
      });
      if (last.rows.length || last.learnedApi) break;
    }
    return last;
  }

  /** Rapport sur la page « Vendus », à copier si la synchro des ventes ne marche pas */
  async function analyzeSoldPage() {
    const lines = [];
    try {
      await soldOrdersFromApi(1);
      lines.push(`API des ventes : OK (${learned.soldOrders || "adresse par défaut"})`);
    } catch (e) { lines.push(`API des ventes : ${e.message}`); }
    const r = await soldOrdersFromPage().catch((e) => ({ rows: [], calls: [], error: e }));
    if (r.error) lines.push(`Page Vendus : ${r.error.message}`);
    else {
      lines.push(`Page ouverte : ${r.path}`);
      lines.push(`Ventes lues à l'écran : ${r.rows.length}`);
      if (r.rows[0]) lines.push("1re vente : " + JSON.stringify({ ...r.rows[0], thumb: undefined }).slice(0, 500));
      const interesting = (r.calls || []).filter((c) => /order|sold|transaction|sale/i.test(c));
      lines.push(`Appels de la page (ventes) : ${interesting.length ? interesting.slice(0, 8).join(" · ") : "aucun"}`);
      lines.push(`Tous les appels de la page : ${(r.calls || []).slice(0, 14).join(" · ") || "aucun"}`);
    }
    lines.push(`Adresse apprise : ${learned.soldOrders || "aucune"}`);
    return lines.join("\n");
  }

  /* ───────── Bordereaux d'envoi ───────── */

  /** Cherche dans une réponse l'adresse d'un bordereau (clé contenant « label », ou lien .pdf) */
  function findLabelUrl(obj, depth = 0) {
    if (!obj || typeof obj !== "object" || depth > 4) return null;
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === "string" && /^(https?:\/\/|\/)/.test(v) && (/label|bordereau/i.test(k) || /\.pdf(\?|$)/i.test(v))) return v;
    }
    for (const v of Object.values(obj)) {
      const found = findLabelUrl(v, depth + 1);
      if (found) return found;
    }
    return null;
  }

  /** Adresse du bordereau d'une vente (id de transaction) */
  async function shippingLabelUrl(tid) {
    const data = await call("GET", ENDPOINTS.transaction(tid));
    const t = (data && (data.transaction || data)) || {};
    const sh = t.shipment || {};
    const sid = sh.id || t.shipment_id || null;
    let url = findLabelUrl(sh);
    const candidates = [];
    if (learned.label && (sid || !learned.label.includes("{sid}"))) candidates.push(learned.label.replace("{sid}", sid).replace("{tid}", tid));
    if (sid) candidates.push(ENDPOINTS.labelUrl(sid));
    candidates.push(`/api/v2/transactions/${tid}/shipment`);
    let lastErr = null;
    for (const c of candidates) {
      if (url) break;
      try {
        url = findLabelUrl(await call("GET", c));
      } catch (e) {
        if (e.status !== 404) lastErr = e;
      }
    }
    if (!url) {
      throw new Error(lastErr ? lastErr.message
        : "bordereau pas encore disponible (choisis le mode d'envoi sur Vinted) ou adresse inconnue : ouvre une fois un bordereau sur Vinted pour que VintPilot l'apprenne");
    }
    return url;
  }

  /** Télécharge le PDF d'un bordereau (suit un éventuel JSON intermédiaire) */
  async function downloadLabel(url) {
    for (let hop = 0; hop < 2; hop++) {
      const sameOrigin = url.startsWith("/") || url.startsWith(location.origin);
      let blob;
      try {
        const res = await fetch(url, { credentials: sameOrigin ? "include" : "omit" });
        if (!res.ok) throw Object.assign(new Error(`bordereau → ${res.status}`), { status: res.status });
        blob = await res.blob();
      } catch (e) {
        if (sameOrigin || !root.VP.fetchBlob || e.status) throw e;
        blob = await root.VP.fetchBlob(url);
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-") return bytes;
      let next = null;
      try { next = findLabelUrl(JSON.parse(new TextDecoder().decode(bytes))); } catch (_) {}
      if (!next) throw new Error("le fichier reçu n'est pas un PDF");
      url = next;
    }
    throw new Error("bordereau introuvable");
  }

  /* ───────── Conversations (assistant IA) ───────── */

  /** Conversation normalisée : messages texte avec leur auteur (acheteur / vendeur) */
  async function getConversation(id) {
    const c = (await call("GET", ENDPOINTS.conversation(id))).conversation;
    if (!c) throw new Error("Conversation introuvable");
    const buyerId = c.opposite_user && String(c.opposite_user.id);
    const t = c.transaction || {};
    const messages = [];
    let pendingOffer = false;
    for (const m of c.messages || []) {
      if (m.entity_type === "offer_request_message") {
        const st = String((m.entity && (m.entity.status || m.entity.status_title)) || "").toLowerCase();
        if (!st || /pending|attente/.test(st)) pendingOffer = true;
        continue;
      }
      if (m.entity_type !== "message" || !m.entity || !m.entity.body) continue;
      messages.push({
        id: String(m.id || m.entity.id || messages.length),
        from: String(m.entity.user_id) === buyerId ? "buyer" : "seller",
        text: m.entity.body,
      });
    }
    return {
      id: c.id,
      transactionId: t.id || null,
      itemId: t.item_id || (c.item && c.item.id) || null,
      itemTitle: t.item_title || (c.item && c.item.title) || "",
      itemPrice: Number((t.item_price && t.item_price.amount) || (t.offer && t.offer.price) || 0) || null,
      buyerId,
      buyer: (c.opposite_user && c.opposite_user.login) || "",
      messages,
      pendingOffer,
    };
  }

  /** Conversations récentes : [{id, unread}] */
  async function inboxConversations() {
    const inbox = await call("GET", ENDPOINTS.inbox(1));
    return ((inbox && inbox.conversations) || []).map((c) => ({ id: c.id, unread: !!c.unread }));
  }

  /** Description d'une de tes annonces (pour donner le contexte à l'IA) */
  async function itemDetails(itemId) {
    try {
      const it = (await call("GET", ENDPOINTS.itemUpload(itemId))).item || {};
      const price = it.price && typeof it.price === "object" ? it.price.amount : it.price;
      return { title: it.title || "", description: it.description || "", price: Number(price) || null };
    } catch (_) {
      return null;
    }
  }

  const acceptOffer = (tid, oid) => call("PUT", ENDPOINTS.acceptOfferRequest(tid, oid));
  const rejectOffer = (tid, oid) => call("PUT", ENDPOINTS.rejectOfferRequest(tid, oid));

  root.VP.api = {
    ENDPOINTS, call, currentUserId, listMyItems, republishItem,
    recentFavorites, openConversation, sendMessage, sendOffer, messageAboutItem, sendViaPage,
    pendingOffers, acceptOffer, rejectOffer, listSoldOrders,
    getConversation, inboxConversations, itemDetails, uploadPhotoBlob,
    itemRaw: async (id) => (await call("GET", ENDPOINTS.itemUpload(id))).item || null,
    shippingLabelUrl, downloadLabel,
    analyzeNotificationsPage, analyzeSoldPage, soldFromDom,
    learned: () => ({ ...learned }), seenApi: () => seenApi.slice(),
    forget: async () => { learned = {}; await root.VP.store.set("learnedEndpoints", {}); },
  };
})(globalThis);
