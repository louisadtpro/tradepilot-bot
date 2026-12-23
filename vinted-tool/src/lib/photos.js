/*
 * VintPilot Studio — photos et brouillons, gardés sur l'appareil (IndexedDB du navigateur).
 *  - import : réduit chaque photo (1600 px pour Vinted, 240 px pour les miniatures), lit la date de prise de vue (EXIF)
 *  - retouche automatique : niveaux étirés canal par canal (photo plus claire et plus nette, couleurs justes)
 *  - affichage dans des <canvas> : ne dépend pas de la politique de sécurité (CSP) de Vinted
 * Rien n'est envoyé ailleurs : les photos partent seulement vers Vinted à la publication,
 * et en petit format vers Claude pour le tri et la rédaction.
 */
(function (root) {
  const DB_NAME = "vintpilot-studio";
  const BIG = 1600, THUMB = 240;

  /* ───────── Base locale ───────── */
  let dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains("photos")) d.createObjectStore("photos", { keyPath: "id" });
          if (!d.objectStoreNames.contains("items")) d.createObjectStore("items", { keyPath: "id" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("Stockage local indisponible"));
      });
    }
    return dbPromise;
  }
  async function tx(store, mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      Promise.resolve(fn(s)).then((v) => { out = v; });
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error("Écriture annulée (stockage plein ?)"));
    });
  }
  const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const getAll = (store) => tx(store, "readonly", (s) => reqP(s.getAll()));
  const get = (store, id) => tx(store, "readonly", (s) => reqP(s.get(id)));
  const put = (store, obj) => tx(store, "readwrite", (s) => { s.put(obj); });
  const putMany = (store, list) => tx(store, "readwrite", (s) => { for (const o of list) s.put(o); });
  const del = (store, ids) => tx(store, "readwrite", (s) => { for (const id of [].concat(ids)) s.delete(id); });

  /* ───────── Date de prise de vue (EXIF) ───────── */
  async function exifDate(file) {
    try {
      const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
      if (v.getUint16(0) !== 0xffd8) return null;
      let off = 2;
      while (off + 10 < v.byteLength) {
        const marker = v.getUint16(off), len = v.getUint16(off + 2);
        if ((marker & 0xff00) !== 0xff00) break;
        if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) return tiffDate(v, off + 10);
        off += 2 + len;
      }
    } catch (_) {}
    return null;
  }
  function tiffDate(v, t) {
    const le = v.getUint16(t) === 0x4949;
    const u16 = (o) => v.getUint16(o, le), u32 = (o) => v.getUint32(o, le);
    const ifd = (o) => { const n = u16(o), tags = {}; for (let i = 0; i < n; i++) { const e = o + 2 + i * 12; tags[u16(e)] = e; } return tags; };
    const str = (e) => { const n = u32(e + 4), o = n > 4 ? t + u32(e + 8) : e + 8; let s = ""; for (let i = 0; i < n - 1; i++) s += String.fromCharCode(v.getUint8(o + i)); return s; };
    const ifd0 = ifd(t + u32(t + 4));
    let d = null;
    if (ifd0[0x8769]) { const ex = ifd(t + u32(ifd0[0x8769] + 8)); if (ex[0x9003]) d = str(ex[0x9003]); }
    if (!d && ifd0[0x0132]) d = str(ifd0[0x0132]);
    const m = d && d.match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null;
  }

  /* ───────── Dessin et compression ───────── */
  function canvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
  }
  const toBlob = (c, q = 0.86) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Compression de la photo impossible"))), "image/jpeg", q));
  async function decode(blob) {
    try {
      return await createImageBitmap(blob, { imageOrientation: "from-image" });
    } catch (_) {
      return createImageBitmap(blob);
    }
  }
  /** Dessine une image dans un canvas d'au plus `max` px, tournée de `rotation` (0, 90, 180, 270) */
  function draw(bmp, max, rotation = 0) {
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
    const turn = rotation % 180 !== 0;
    const c = canvas(turn ? h : w, turn ? w : h);
    const g = c.getContext("2d");
    g.translate(c.width / 2, c.height / 2);
    g.rotate((rotation * Math.PI) / 180);
    g.drawImage(bmp, -w / 2, -h / 2, w, h);
    return c;
  }

  /** Niveaux automatiques : pour chaque canal, les 0,5 % les plus sombres et les plus clairs deviennent le noir et le blanc */
  function measureLevels(c) {
    const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
    const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    for (let i = 0; i < data.length; i += 4) { hist[0][data[i]]++; hist[1][data[i + 1]]++; hist[2][data[i + 2]]++; }
    const total = data.length / 4, cut = total * 0.005;
    return hist.map((h) => {
      let lo = 0, hi = 255, acc = 0;
      while (lo < 255 && (acc += h[lo]) < cut) lo++;
      acc = 0;
      while (hi > 0 && (acc += h[hi]) < cut) hi--;
      // Pas plus de 1,6× de gain : une photo déjà bonne reste telle quelle
      if (hi - lo < 160) { const mid = (hi + lo) / 2; lo = Math.max(0, mid - 80); hi = Math.min(255, mid + 80); }
      return [Math.round(lo), Math.round(hi)];
    });
  }
  function applyLevels(c, levels) {
    if (!levels) return c;
    const g = c.getContext("2d");
    const img = g.getImageData(0, 0, c.width, c.height);
    const lut = levels.map(([lo, hi]) => {
      const t = new Uint8ClampedArray(256);
      for (let i = 0; i < 256; i++) t[i] = ((i - lo) * 255) / Math.max(1, hi - lo);
      return t;
    });
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) { d[i] = lut[0][d[i]]; d[i + 1] = lut[1][d[i + 1]]; d[i + 2] = lut[2][d[i + 2]]; }
    g.putImageData(img, 0, 0);
    return c;
  }

  /* ───────── Import ───────── */
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  /**
   * Importe des fichiers image. onProgress(fait, total). Renvoie { photos, failed: [nom…] }.
   * Les photos sont traitées une par une pour ménager la mémoire de l'iPhone.
   */
  async function importFiles(files, onProgress) {
    const list = [...files].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
    const out = [], failed = [];
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      try {
        const takenAt = (await exifDate(f)) || f.lastModified || Date.now();
        const bmp = await decode(f);
        const big = draw(bmp, BIG);
        const small = draw(bmp, THUMB);
        bmp.close && bmp.close();
        const photo = {
          id: uid(), name: f.name, takenAt, addedAt: Date.now(), order: i,
          w: big.width, h: big.height, rotation: 0,
          levels: measureLevels(small),
          blob: await toBlob(big), thumb: await toBlob(small, 0.8),
          itemId: null,
        };
        await put("photos", photo);
        out.push(photo);
      } catch (e) {
        failed.push(f.name + (/heic|heif/i.test(f.name) ? " (format HEIC : choisis « Plus compatible » dans Réglages > Appareil photo > Formats, ou exporte en JPEG)" : ""));
      }
      onProgress && onProgress(i + 1, list.length);
    }
    return { photos: out, failed };
  }

  /** Photo prête à envoyer : retouchée si demandé, tournée, au format JPEG */
  async function renderJpeg(photo, { enhance = true, max = BIG, quality = 0.88 } = {}) {
    const bmp = await decode(photo.blob);
    const c = draw(bmp, max, photo.rotation || 0);
    bmp.close && bmp.close();
    if (enhance) applyLevels(c, photo.levels);
    return toBlob(c, quality);
  }
  /** Même chose en base64 (pour Claude) */
  async function base64(photo, opts) {
    const blob = await renderJpeg(photo, opts);
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = "";
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /* ───────── Affichage ───────── */
  // Miniatures décodées gardées en mémoire (bornées : l'iPhone a peu de mémoire)
  const cache = new Map();
  async function thumbBitmap(photo, big) {
    const key = photo.id + (big ? ":big" : "") + ":" + (photo.rotation || 0);
    if (cache.has(key)) { const v = cache.get(key); cache.delete(key); cache.set(key, v); return v; }
    const bmp = await decode(big ? photo.blob : photo.thumb);
    const c = draw(bmp, big ? 1100 : THUMB, photo.rotation || 0);
    bmp.close && bmp.close();
    cache.set(key, c);
    while (cache.size > (big ? 160 : 220)) cache.delete(cache.keys().next().value);
    return c;
  }
  /** Canvas qui affiche la photo (retouchée ou non), rempli dès que possible */
  function view(photo, { big = false, enhance = true, className = "ph", label = "" } = {}) {
    const c = canvas(1, 1);
    c.className = className;
    c.setAttribute("role", "img");
    c.setAttribute("aria-label", label || "Photo");
    thumbBitmap(photo, big).then((src) => {
      c.width = src.width; c.height = src.height;
      c.getContext("2d").drawImage(src, 0, 0);
      if (enhance) applyLevels(c, photo.levels);
    }).catch(() => c.classList.add("broken"));
    return c;
  }

  root.VP = root.VP || {};
  root.VP.photos = {
    importFiles, renderJpeg, base64, view, exifDate,
    db: { getAll, get, put, putMany, del },
    newId: uid,
  };
})(globalThis);
