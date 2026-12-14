/* VintPilot — service worker : planification (chrome.alarms) et réveil de l'onglet Vinted */
importScripts("lib/core.js", "lib/store.js");
const { store } = globalThis.VP;
const ALARM = "vp-tick";
const VINTED_TABS = ["https://www.vinted.fr/*", "https://www.vinted.be/*", "https://www.vinted.es/*", "https://www.vinted.it/*", "https://www.vinted.de/*", "https://www.vinted.nl/*", "https://www.vinted.co.uk/*"];

async function syncAlarm() {
  const s = await store.getSettings();
  const active = s.favorites.enabled || s.offers.enabled;
  await chrome.alarms.clear(ALARM);
  if (active) {
    const period = Math.max(5, Number(s.favorites.pollMinutes) || 10);
    chrome.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: period });
  }
  chrome.action.setBadgeText({ text: active ? "ON" : "" });
  chrome.action.setBadgeBackgroundColor({ color: "#0b7a75" });
}

chrome.runtime.onInstalled.addListener(syncAlarm);
chrome.runtime.onStartup.addListener(syncAlarm);

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM) return;
  const tabs = await chrome.tabs.query({ url: VINTED_TABS });
  if (!tabs.length) {
    await store.log("warn", "Automatisations actives mais aucun onglet Vinted ouvert : garde un onglet vinted.fr ouvert.");
    return;
  }
  try {
    await chrome.tabs.sendMessage(tabs[0].id, { type: "vp:tick" });
  } catch (e) {
    await store.log("error", "Onglet Vinted injoignable (recharge la page) : " + e.message);
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg) return false;
  if (msg.type === "vp:syncAlarm") { syncAlarm().then(() => reply({ ok: true })); return true; }
  if (msg.type === "vp:openOptions") { chrome.runtime.openOptionsPage(); reply({ ok: true }); }
  return false;
});

// Notification lorsqu'une tâche signale une erreur bloquante
chrome.storage.onChanged.addListener((changes) => {
  if (!changes.logs || !changes.logs.newValue) return;
  const last = changes.logs.newValue[0];
  const prev = changes.logs.oldValue && changes.logs.oldValue[0];
  if (last && last.level === "warn" && /quota|limite|aucun onglet/i.test(last.text) && (!prev || prev.t !== last.t)) {
    chrome.notifications.create({ type: "basic", iconUrl: chrome.runtime.getURL("icons/icon128.png"), title: "VintPilot", message: last.text });
  }
});
