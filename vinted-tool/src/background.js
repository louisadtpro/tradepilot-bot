/* VintPilot — service worker : planification (chrome.alarms), relais tableau de bord ↔ onglet Vinted, notifications */
importScripts("lib/core.js", "lib/store.js", "lib/anthropic.bundle.js", "lib/ai-core.js");
const { store } = globalThis.VP;
const ALARM = "vp-tick";
const SALES_ALARM = "vp-sales";
const VINTED_TABS = ["https://www.vinted.fr/*", "https://www.vinted.be/*", "https://www.vinted.es/*", "https://www.vinted.it/*", "https://www.vinted.de/*", "https://www.vinted.nl/*", "https://www.vinted.co.uk/*"];
const DASHBOARD = "src/dashboard/dashboard.html";

async function syncAlarm() {
  const s = await store.getSettings();
  const active = s.favorites.enabled || s.offers.enabled || s.ai.autoReply;
  await chrome.alarms.clear(ALARM);
  if (active) {
    const period = Math.max(1, Number(s.favorites.pollMinutes) || 10);
    chrome.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: period });
  }
  // Synchro des ventes toutes les 30 min (notifications « Article vendu ! »)
  if (!(await chrome.alarms.get(SALES_ALARM))) chrome.alarms.create(SALES_ALARM, { delayInMinutes: 2, periodInMinutes: 30 });
  chrome.action.setBadgeText({ text: active ? "ON" : "" });
  chrome.action.setBadgeBackgroundColor({ color: "#0b7a75" });
}

chrome.runtime.onInstalled.addListener(syncAlarm);
chrome.runtime.onStartup.addListener(syncAlarm);

async function vintedTab() {
  const tabs = await chrome.tabs.query({ url: VINTED_TABS });
  return tabs[0] || null;
}

async function sendToVinted(message) {
  const tab = await vintedTab();
  if (!tab) throw new Error("Aucun onglet Vinted ouvert : ouvre vinted.fr (connecté) puis réessaie.");
  try {
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch (e) {
    throw new Error("Onglet Vinted injoignable : recharge la page vinted.fr. (" + e.message + ")");
  }
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM) {
    try { await sendToVinted({ type: "vp:tick" }); } catch (e) { await store.log("warn", e.message); }
  }
  if (alarm.name === SALES_ALARM) {
    // silencieux si aucun onglet : la synchro se fera à la prochaine occasion
    if (await vintedTab()) sendToVinted({ type: "vp:syncSales" }).catch(() => {});
  }
});

const euro = (v) => Number(v).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg) return false;
  switch (msg.type) {
    case "vp:syncAlarm":
      syncAlarm().then(() => reply({ ok: true }));
      return true;
    case "vp:openOptions":
      chrome.runtime.openOptionsPage();
      reply({ ok: true });
      return false;
    case "vp:openDashboard":
      chrome.tabs.create({ url: chrome.runtime.getURL(DASHBOARD) });
      reply({ ok: true });
      return false;
    case "vp:ai": // assistant IA : l'appel à Claude part du service worker (la clé ne passe jamais par la page)
      store.get("aiKey", "")
        .then((key) => globalThis.VP.aiCore.run(msg.req, key))
        .then((result) => reply({ ok: true, result }), (e) => reply({ ok: false, error: globalThis.VP.aiCore.describeError(e) }));
      return true;
    case "vp:syncSales": // demandé par le tableau de bord
      sendToVinted({ type: "vp:syncSales" }).then(reply, (e) => reply({ ok: false, error: e.message }));
      return true;
    case "vp:newSales":
      msg.sales.forEach((s, i) => {
        chrome.notifications.create("sale-" + s.id, {
          type: "basic",
          iconUrl: chrome.runtime.getURL("icons/icon128.png"),
          title: "Article vendu ! 🎉",
          message: `« ${s.title} » pour ${euro(s.price)}` + (i === 0 ? ` — ${msg.monthCount}e vente du mois` : ""),
        });
      });
      reply({ ok: true });
      return false;
  }
  return false;
});

chrome.notifications.onClicked.addListener((id) => {
  if (id.startsWith("sale-")) chrome.tabs.create({ url: chrome.runtime.getURL(DASHBOARD) });
});

// Alerte quand les automatisations tournent sans onglet Vinted
chrome.storage.onChanged.addListener((changes) => {
  if (!changes.logs || !changes.logs.newValue) return;
  const last = changes.logs.newValue[0];
  const prev = changes.logs.oldValue && changes.logs.oldValue[0];
  if (last && last.level === "warn" && /aucun onglet|limite les requêtes/i.test(last.text) && (!prev || prev.t !== last.t)) {
    chrome.notifications.create({ type: "basic", iconUrl: chrome.runtime.getURL("icons/icon128.png"), title: "VintPilot", message: last.text });
  }
});
