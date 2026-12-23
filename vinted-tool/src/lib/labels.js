/*
 * VintPilot — bordereaux d'envoi en un clic : récupère le PDF de chaque vente à expédier
 * et les assemble en un seul PDF prêt à imprimer :
 *   - imprimante thermique (étiquette 10×15 cm), un bordereau par étiquette, tourné et agrandi ;
 *   - feuilles A4 (1, 2 ou 4 par feuille) ou format d'origine.
 * Sous chaque bordereau : « 1/3 · article · acheteur · prix » pour savoir quel colis il accompagne.
 */
(function (root) {
  const { store, api } = root.VP;
  const MM = 72 / 25.4;

  const LAYOUTS = {
    thermal: { label: "Thermique 10×15 cm", sheet: [100 * MM, 150 * MM], cols: 1, rows: 1, margin: 2 * MM },
    thermal10: { label: "Thermique 10×10 cm", sheet: [100 * MM, 100 * MM], cols: 1, rows: 1, margin: 2 * MM },
    a4x2: { label: "2 par feuille A4", sheet: [595.28, 841.89], cols: 1, rows: 2, margin: 14 },
    a4x4: { label: "4 par feuille A4", sheet: [595.28, 841.89], cols: 2, rows: 2, margin: 14 },
    original: { label: "Format d'origine" },
  };
  // Zone de la page d'origine à garder (si Vinted fournit une page A4 avec le bordereau dans un coin)
  const REGIONS = {
    full: { label: "Page entière", box: [0, 0, 1, 1] },
    top: { label: "Moitié haute", box: [0, 0.5, 1, 1] },
    bottom: { label: "Moitié basse", box: [0, 0, 1, 0.5] },
    topLeft: { label: "Quart haut gauche", box: [0, 0.5, 0.5, 1] },
    topRight: { label: "Quart haut droit", box: [0.5, 0.5, 1, 1] },
  };

  /** Ventes en attente d'envoi (synchronisées depuis Vinted) */
  async function pendingShipments() {
    const sales = await store.get("sales", []);
    return sales.filter((s) => !s.manual && s.status === "pending");
  }

  /** Texte de repère imprimé sous le bordereau */
  function captionOf(sale, i, n) {
    const price = sale.price ? `${String(sale.price).replace(".", ",")} EUR` : "";
    return [`${i + 1}/${n}`, sale.location && `[${sale.location}]`, sale.title, sale.buyer && `pour ${sale.buyer}`, price].filter(Boolean).join("  ·  ");
  }

  /** Les polices PDF standard ne connaissent que l'alphabet latin : on retire emojis et symboles */
  function safeText(font, text) {
    const ok = (c) => { try { font.encodeText(c); return true; } catch (_) { return false; } };
    return Array.from(String(text).replace(/\u00b7/g, "-"))
      .map((c) => (ok(c) ? c : ok(c.normalize("NFD")[0]) ? c.normalize("NFD")[0] : ""))
      .join("").replace(/\s{2,}/g, " ").trim();
  }

  function fitText(font, text, size, maxWidth) {
    let t = text;
    while (t.length > 4 && font.widthOfTextAtSize(t, size) > maxWidth) t = t.slice(0, -2);
    return t === text ? t : t.replace(/\s*\S?$/, "") + "...";
  }

  /**
   * Place un bordereau dans une case, en le tournant de 90° s'il y tient plus grand.
   * La case est [x, y, w, h] en points ; emb est une page intégrée (embedPage).
   */
  function drawFitted(sheet, emb, [x, y, w, h], degrees) {
    const sStraight = Math.min(w / emb.width, h / emb.height);
    const sRotated = Math.min(w / emb.height, h / emb.width);
    if (sRotated > sStraight * 1.05) {
      const s = sRotated, dw = emb.height * s, dh = emb.width * s; // encombrement une fois tourné
      const ox = x + (w - dw) / 2, oy = y + (h - dh) / 2;
      // rotation de -90° autour du coin bas gauche : le dessin part vers le bas, on le remonte de dh
      sheet.drawPage(emb, { x: ox, y: oy + dh, width: emb.width * s, height: emb.height * s, rotate: degrees(-90) });
    } else {
      const s = sStraight, dw = emb.width * s, dh = emb.height * s;
      sheet.drawPage(emb, { x: x + (w - dw) / 2, y: y + (h - dh) / 2, width: dw, height: dh });
    }
  }

  /**
   * @param {Array} sales  ventes à traiter, dans l'ordre d'impression
   * @param {{layout?: string, region?: string, caption?: boolean, onProgress?: Function}} opts
   * @returns {Promise<{bytes: Uint8Array|null, ok: Array<{sale, n}>, failed: Array<{sale, error}>}>}
   */
  async function buildPdf(sales, { layout = "thermal", region = "full", caption = true, onProgress } = {}) {
    // Emplacement de rangement saisi dans le Studio : imprimé sur la légende pour retrouver l'article vite
    const reg = Object.values((await store.get("skuRegistry", {})) || {});
    const key = (t) => String(t || "").toLowerCase().replace(/\s+/g, " ").trim();
    sales = sales.map((s) => {
      const hit = reg.find((r) => r.location && ((r.vintedId && String(r.vintedId) === String(s.itemId)) || key(r.title) === key(s.title)));
      return hit ? { ...s, location: hit.location } : s;
    });
    const { PDFDocument, StandardFonts, degrees } = root.VP.PDFLib;
    const L = LAYOUTS[layout] || LAYOUTS.thermal;
    const R = (REGIONS[region] || REGIONS.full).box;
    const out = await PDFDocument.create();
    const font = await out.embedFont(StandardFonts.HelveticaBold);

    // 1) téléchargement
    const fetched = [], failed = [];
    for (let i = 0; i < sales.length; i++) {
      const sale = sales[i];
      onProgress && onProgress(i, sales.length, sale);
      try {
        const url = await api.shippingLabelUrl(sale.id);
        const src = await PDFDocument.load(await api.downloadLabel(url), { ignoreEncryption: true });
        fetched.push({ sale, src });
      } catch (e) {
        failed.push({ sale, error: e.message });
      }
      if (i < sales.length - 1) await new Promise((r) => setTimeout(r, 400 + Math.random() * 600));
    }

    // 2) mise en page : un « emplacement » par page de bordereau, avec sa légende
    const n = fetched.length;
    const slots = [];
    for (let k = 0; k < n; k++) {
      const { sale, src } = fetched[k];
      const text = captionOf(sale, k, n);
      if (layout === "original") {
        const copied = await out.copyPages(src, src.getPageIndices());
        copied.forEach((p, j) => {
          out.addPage(p);
          if (caption && j === 0) {
            const t = fitText(font, safeText(font, text), 8, p.getWidth() - 20);
            p.drawText(t, { x: 10, y: 6, size: 8, font });
          }
        });
        continue;
      }
      for (const page of src.getPages()) {
        const { width: pw, height: ph } = page.getSize();
        const box = { left: R[0] * pw, bottom: R[1] * ph, right: R[2] * pw, top: R[3] * ph };
        slots.push({ emb: await out.embedPage(page, box), text });
      }
    }

    if (layout !== "original") {
      const [W, H] = L.sheet;
      const m = L.margin, per = L.cols * L.rows;
      const cw = (W - m * (L.cols + 1)) / L.cols, ch = (H - m * (L.rows + 1)) / L.rows;
      const capSize = layout.startsWith("thermal") ? 9 : 8;
      const capH = caption ? capSize + 6 : 0;
      for (let i = 0; i < slots.length; i += per) {
        const sheet = out.addPage([W, H]);
        slots.slice(i, i + per).forEach((slot, j) => {
          const col = j % L.cols, row = Math.floor(j / L.cols);
          const x = m + col * (cw + m);
          const y = H - m - (row + 1) * ch - row * m;
          drawFitted(sheet, slot.emb, [x, y + capH, cw, ch - capH], degrees);
          if (caption) {
            const t = fitText(font, safeText(font, slot.text), capSize, cw);
            sheet.drawText(t, { x: x + (cw - font.widthOfTextAtSize(t, capSize)) / 2, y: y + 2, size: capSize, font });
          }
        });
      }
    }

    const ok = fetched.map((f, k) => ({ sale: f.sale, n: k + 1 }));
    if (ok.length) {
      // mémorise l'impression sur chaque vente
      const now = Date.now();
      const ids = new Set(ok.map((o) => String(o.sale.id)));
      const all = await store.get("sales", []);
      all.forEach((s) => { if (ids.has(String(s.id))) s.labelPrintedAt = now; });
      await store.set("sales", all);
      await store.count("label", ok.length);
    }
    return { bytes: ok.length ? await out.save() : null, ok, failed };
  }

  root.VP.labels = { pendingShipments, buildPdf, LAYOUTS, REGIONS, captionOf };
})(globalThis);
