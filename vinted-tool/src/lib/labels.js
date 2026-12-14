/*
 * VintPilot — bordereaux d'envoi en un clic : récupère le PDF de chaque vente à expédier
 * et les assemble en un seul PDF prêt à imprimer (1, 2 ou 4 bordereaux par feuille A4).
 */
(function (root) {
  const { store, api } = root.VP;

  /** Ventes en attente d'envoi (synchronisées depuis Vinted) */
  async function pendingShipments() {
    const sales = await store.get("sales", []);
    return sales.filter((s) => !s.manual && s.status === "pending");
  }

  /**
   * @param {Array} sales  ventes à traiter
   * @param {{perSheet?: 1|2|4, onProgress?: Function}} opts
   * @returns {Promise<{bytes: Uint8Array|null, ok: Array, failed: Array<{sale, error}>}>}
   */
  async function buildPdf(sales, { perSheet = 1, onProgress } = {}) {
    const { PDFDocument, PageSizes } = root.VP.PDFLib;
    const out = await PDFDocument.create();
    const pages = [];
    const ok = [], failed = [];
    for (let i = 0; i < sales.length; i++) {
      const sale = sales[i];
      onProgress && onProgress(i, sales.length, sale);
      try {
        const url = await api.shippingLabelUrl(sale.id);
        const src = await PDFDocument.load(await api.downloadLabel(url), { ignoreEncryption: true });
        if (perSheet === 1) {
          const copied = await out.copyPages(src, src.getPageIndices());
          copied.forEach((p) => out.addPage(p));
        } else {
          pages.push(...(await out.embedPages(src.getPages())));
        }
        ok.push(sale);
      } catch (e) {
        failed.push({ sale, error: e.message });
      }
      if (i < sales.length - 1) await new Promise((r) => setTimeout(r, 400 + Math.random() * 600));
    }

    if (perSheet !== 1 && pages.length) {
      // Grille sur A4 portrait : 2 = haut/bas, 4 = 2×2. Chaque bordereau garde ses proportions.
      const [W, H] = PageSizes.A4;
      const cols = perSheet === 4 ? 2 : 1, rows = 2, m = 14;
      const cw = (W - m * (cols + 1)) / cols, ch = (H - m * (rows + 1)) / rows;
      for (let i = 0; i < pages.length; i += perSheet) {
        const sheet = out.addPage([W, H]);
        pages.slice(i, i + perSheet).forEach((emb, j) => {
          const col = j % cols, row = Math.floor(j / cols);
          const s = Math.min(cw / emb.width, ch / emb.height);
          const w = emb.width * s, h = emb.height * s;
          const x = m + col * (cw + m) + (cw - w) / 2;
          const y = H - m - (row + 1) * ch - row * m + (ch - h) / 2;
          sheet.drawPage(emb, { x, y, width: w, height: h });
        });
      }
    }

    if (ok.length) {
      // mémorise l'impression sur chaque vente
      const now = Date.now();
      const ids = new Set(ok.map((s) => String(s.id)));
      const all = await store.get("sales", []);
      all.forEach((s) => { if (ids.has(String(s.id))) s.labelPrintedAt = now; });
      await store.set("sales", all);
      await store.count("label", ok.length);
    }
    return { bytes: ok.length ? await out.save() : null, ok, failed };
  }

  root.VP.labels = { pendingShipments, buildPdf };
})(globalThis);
