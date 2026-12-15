/*
 * VintPilot userscript — ce que fait le service worker dans la version Chrome :
 * ouvre le tableau de bord / les options en plein écran sur la page Vinted,
 * lance les automatisations à intervalles réguliers tant que la page est ouverte,
 * et affiche les ventes en notification dans la page.
 * Utilise VP_PAGES (insérés par le script de build).
 */
(function () {
  const { store } = globalThis.VP;

  /* ───────── Pages plein écran (tableau de bord, options) ───────── */
  let openHost = null;
  let cleanups = [];

  function closePage() {
    cleanups.forEach((f) => { try { f(); } catch (_) {} });
    cleanups = [];
    if (openHost) openHost.remove();
    openHost = null;
    document.documentElement.style.overflow = "";
  }

  function openPage(name) {
    closePage();
    const page = VP_PAGES[name];
    const host = document.createElement("div");
    host.id = "vintpilot-page";
    host.style.cssText = "position:fixed;inset:0;z-index:2147483647;overflow:auto;-webkit-overflow-scrolling:touch;background:#f7f5f9";
    const shadow = host.attachShadow({ mode: "open" });
    globalThis.VP.adoptCss(shadow, page.css + CLOSE_CSS);
    const rootEl = document.createElement("div");
    rootEl.className = "page-root";
    rootEl.innerHTML = page.html;
    shadow.appendChild(rootEl);

    const close = document.createElement("button");
    close.className = "vp-close";
    close.textContent = "Fermer";
    close.onclick = closePage;
    const slot = shadow.querySelector(".sync");
    if (slot) slot.appendChild(close);
    else rootEl.prepend(Object.assign(document.createElement("div"), { className: "vp-closebar" }), close);

    document.documentElement.appendChild(host);
    document.documentElement.style.overflow = "hidden";
    openHost = host;

    // Le code de la page s'exécute avec un « document » limité à son shadow root
    const doc = {
      getElementById: (id) => shadow.getElementById(id),
      querySelector: (s) => shadow.querySelector(s),
      querySelectorAll: (s) => shadow.querySelectorAll(s),
      createElement: (t) => document.createElement(t),
      get activeElement() { return shadow.activeElement || document.body; },
    };
    const scopedChrome = {
      ...chrome,
      storage: {
        ...chrome.storage,
        onChanged: {
          addListener: (f) => { chrome.storage.onChanged.addListener(f); cleanups.push(() => chrome.storage.onChanged.removeListener(f)); },
        },
      },
    };
    const scopedWindow = {
      innerWidth: window.innerWidth,
      addEventListener: (t, f, o) => { window.addEventListener(t, f, o); cleanups.push(() => window.removeEventListener(t, f, o)); },
    };
    Object.defineProperty(scopedWindow, "innerWidth", { get: () => window.innerWidth });
    page.init(doc, scopedWindow, scopedChrome);
  }

  const CLOSE_CSS = `
    .vp-close { font: 600 14px system-ui, -apple-system, sans-serif; border: 1px solid #e7e2ec; background: #fff; color: #5a2d7a; border-radius: 12px; min-height: 40px; padding: 0 14px; cursor: pointer; box-shadow: 0 2px 8px rgba(33,18,44,.1); }
    .vp-closebar { height: 0; }
    .page-root > .vp-close { position: fixed; top: 12px; right: 16px; z-index: 10; }
    .page-root { min-height: 100%; }
  `;

  /* ───────── Notifications dans la page ───────── */
  const euro = (v) => Number(v).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
  function toast(title, text) {
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647";
    const sh = host.attachShadow({ mode: "open" });
    globalThis.VP.adoptCss(sh, `.t{font:14px -apple-system,sans-serif;background:#211d27;color:#fff;padding:12px 16px;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.3);max-width:90vw}.t b{display:block;margin-bottom:2px}`);
    const t = document.createElement("div");
    t.className = "t";
    t.innerHTML = "<b></b><span></span>";
    t.querySelector("b").textContent = title;
    t.querySelector("span").textContent = text;
    t.onclick = () => { host.remove(); openPage("dashboard"); };
    sh.appendChild(t);
    document.documentElement.appendChild(host);
    setTimeout(() => host.remove(), 8000);
  }

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (!msg) return false;
    if (msg.type === "vp:openDashboard") { openPage("dashboard"); reply({ ok: true }); }
    if (msg.type === "vp:openOptions") { openPage("options"); reply({ ok: true }); }
    if (msg.type === "vp:syncAlarm") reply({ ok: true }); // la minuterie relit les réglages à chaque tour
    if (msg.type === "vp:newSales") {
      const s = msg.sales[0];
      toast("Article vendu ! 🎉", msg.sales.length > 1
        ? `${msg.sales.length} nouvelles ventes, dont « ${s.title} » (${euro(s.price)})`
        : `« ${s.title} » pour ${euro(s.price)} — ${msg.monthCount}e vente du mois`);
      reply({ ok: true });
    }
    return false;
  });

  /* ───────── Minuterie (remplace chrome.alarms) ─────────
   * Un seul onglet Vinted « pilote » fait tourner les automatisations (verrou dans localStorage). */
  const TAB_ID = Math.random().toString(36).slice(2);
  const LOCK = VP_PREFIX + "leader";
  function isLeader() {
    const now = Date.now();
    let cur = null;
    try { cur = JSON.parse(localStorage.getItem(LOCK) || "null"); } catch (_) {}
    if (!cur || cur.id === TAB_ID || now - cur.t > 90000) {
      localStorage.setItem(LOCK, JSON.stringify({ id: TAB_ID, t: now }));
      return true;
    }
    return false;
  }
  window.addEventListener("pagehide", () => {
    try { const cur = JSON.parse(localStorage.getItem(LOCK) || "null"); if (cur && cur.id === TAB_ID) localStorage.removeItem(LOCK); } catch (_) {}
  });

  const started = Date.now();
  let lastTick = Date.now();
  async function heartbeat() {
    if (!isLeader() || document.visibilityState === "hidden") return;
    const s = await store.getSettings();
    const now = Date.now();
    if ((s.favorites.enabled || s.offers.enabled || s.ai.autoReply) && now - lastTick >= Math.max(1, s.favorites.pollMinutes) * 60000) {
      lastTick = now;
      chrome.runtime.sendMessage({ type: "vp:tick" });
    }
    const lastSync = (await store.get("lastSync", 0)) || 0;
    if (now - started > 2 * 60000 && now - lastSync > 30 * 60000) {
      await store.set("lastSync", now); // évite un double lancement pendant la synchro
      chrome.runtime.sendMessage({ type: "vp:syncSales" });
    }
  }
  setInterval(heartbeat, 30000);

  globalThis.VP.openPage = openPage;
})();
