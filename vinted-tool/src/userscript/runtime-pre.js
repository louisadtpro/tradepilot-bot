/*
 * VintPilot — version userscript (iPad / Safari via l'app « Userscripts »).
 * Remplace les API d'extension Chrome par des équivalents de page :
 *   chrome.storage.local → localStorage de vinted.fr
 *   chrome.runtime messages → bus d'événements interne
 * Ce fichier est inséré en tête du script généré (tools/build-userscript.js).
 */
const VP_PREFIX = "vintpilot:";
const vpStorageListeners = new Set();
const vpBus = new Set();

function vpRead(k) {
  const raw = localStorage.getItem(VP_PREFIX + k);
  if (raw === null) return undefined;
  try { return JSON.parse(raw); } catch (_) { return undefined; }
}

function vpNotify(changes) {
  vpStorageListeners.forEach((f) => { try { f(changes, "local"); } catch (e) { console.error(e); } });
}

// Les autres onglets Vinted voient aussi les changements
window.addEventListener("storage", (e) => {
  if (!e.key || !e.key.startsWith(VP_PREFIX)) return;
  const k = e.key.slice(VP_PREFIX.length);
  const parse = (v) => { try { return v === null ? undefined : JSON.parse(v); } catch (_) { return undefined; } };
  vpNotify({ [k]: { oldValue: parse(e.oldValue), newValue: parse(e.newValue) } });
});

const chrome = {
  storage: {
    local: {
      async get(keys) {
        const list = typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys || {});
        const out = {};
        for (const k of list) {
          const v = vpRead(k);
          if (v !== undefined) out[k] = v;
        }
        return out;
      },
      async set(obj) {
        const changes = {};
        for (const [k, v] of Object.entries(obj)) {
          const old = vpRead(k);
          try {
            localStorage.setItem(VP_PREFIX + k, JSON.stringify(v));
          } catch (e) {
            console.error("VintPilot : stockage plein", e);
            throw e;
          }
          changes[k] = { oldValue: old, newValue: v };
        }
        vpNotify(changes);
      },
    },
    onChanged: {
      addListener: (f) => vpStorageListeners.add(f),
      removeListener: (f) => vpStorageListeners.delete(f),
    },
  },
  runtime: {
    getURL: (p) => p,
    onMessage: { addListener: (f) => vpBus.add(f) },
    /** Même contrat que chrome.runtime.sendMessage : renvoie une promesse avec la réponse */
    sendMessage(msg) {
      return new Promise((resolve) => {
        let async = false, done = false;
        const reply = (r) => { if (!done) { done = true; resolve(r); } };
        for (const f of vpBus) {
          try { if (f(msg, {}, reply) === true) async = true; } catch (e) { console.error(e); }
        }
        if (!async && !done) resolve(undefined);
      });
    },
    openOptionsPage: () => chrome.runtime.sendMessage({ type: "vp:openOptions" }),
  },
};

globalThis.VP = globalThis.VP || {};
/** Applique une feuille de style dans un shadow root (constructable stylesheet si possible, pour passer la CSP) */
globalThis.VP.adoptCss = function (shadow, cssText) {
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(cssText);
    shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
  } catch (_) {
    const st = document.createElement("style");
    st.textContent = cssText;
    shadow.appendChild(st);
  }
};
