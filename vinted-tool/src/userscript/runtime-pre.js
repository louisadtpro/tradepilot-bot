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
// La clé API ne va pas dans le localStorage de vinted.fr (lisible par les scripts du site) :
// elle reste dans le stockage privé de l'app Userscripts (GM.getValue / GM.setValue).
const VP_SECRET_KEYS = new Set(["aiKey"]);
const vpGM = typeof GM !== "undefined" && GM && typeof GM.getValue === "function" && typeof GM.setValue === "function" ? GM : null;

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
          const v = vpGM && VP_SECRET_KEYS.has(k) ? await vpGM.getValue(k) : vpRead(k);
          if (v !== undefined) out[k] = v;
        }
        return out;
      },
      async set(obj) {
        const changes = {};
        for (const [k, v] of Object.entries(obj)) {
          if (vpGM && VP_SECRET_KEYS.has(k)) {
            await vpGM.setValue(k, v);
            localStorage.removeItem(VP_PREFIX + k);
            continue; // pas de notification : la valeur ne doit pas circuler
          }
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

/**
 * fetch() de l'assistant IA via GM.xmlHttpRequest : la requête vers api.anthropic.com part de l'app
 * Userscripts, hors de la page, donc sans être bloquée par la politique de sécurité (CSP) de Vinted.
 * Sans GM (tests, autre gestionnaire), le SDK utilise le fetch normal.
 */
if (typeof GM !== "undefined" && GM && typeof GM.xmlHttpRequest === "function") {
  /** Télécharge une image d'un autre domaine (photos Vinted) pour l'aide à la rédaction */
  globalThis.VP.fetchBlob = (url) => new Promise((resolve, reject) => {
    GM.xmlHttpRequest({
      method: "GET", url, responseType: "blob",
      onload: (r) => (r.status >= 200 && r.status < 300 && r.response instanceof Blob ? resolve(r.response) : reject(new Error("image " + r.status))),
      onerror: () => reject(new Error("image inaccessible")),
    });
  });
  globalThis.VP.aiFetch = function (input, init = {}) {
    return new Promise((resolve, reject) => {
      const url = typeof input === "string" ? input : input.url || String(input);
      const headers = {};
      new Headers(init.headers || {}).forEach((v, k) => (headers[k] = v));
      const signal = init.signal;
      if (signal && signal.aborted) return reject(new DOMException("Requête annulée", "AbortError"));
      const req = GM.xmlHttpRequest({
        method: init.method || "GET",
        url,
        headers,
        data: init.body,
        onload: (r) => {
          const h = new Headers();
          String(r.responseHeaders || "").trim().split(/\r?\n/).forEach((line) => {
            const i = line.indexOf(":");
            if (i > 0) try { h.append(line.slice(0, i).trim(), line.slice(i + 1).trim()); } catch (_) {}
          });
          const noBody = r.status === 204 || r.status === 304;
          resolve(new Response(noBody ? null : r.responseText, { status: r.status || 200, statusText: r.statusText || "", headers: h }));
        },
        onerror: () => reject(new TypeError("Connexion à api.anthropic.com impossible")),
        ontimeout: () => reject(new TypeError("Délai dépassé (api.anthropic.com)")),
        onabort: () => reject(new DOMException("Requête annulée", "AbortError")),
      });
      if (signal) signal.addEventListener("abort", () => { try { req && req.abort && req.abort(); } catch (_) {} reject(new DOMException("Requête annulée", "AbortError")); });
    });
  };
}
