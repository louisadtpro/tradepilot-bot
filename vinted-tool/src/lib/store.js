/* VintPilot — stockage chrome.storage.local (réglages, statistiques, journal, ventes, déjà-traités) */
(function (root) {
  const { DEFAULT_SETTINGS, deepMerge, bumpStats, todayKey } = root.VP.core;
  const area = chrome.storage.local;

  async function get(key, fallback) {
    const r = await area.get(key);
    return r[key] === undefined ? fallback : r[key];
  }
  const set = (key, value) => area.set({ [key]: value });

  async function getSettings() {
    return deepMerge(DEFAULT_SETTINGS, await get("settings", {}));
  }
  async function saveSettings(patch) {
    const merged = deepMerge(await getSettings(), patch);
    await set("settings", merged);
    return merged;
  }

  /** Compte une action dans les statistiques (aucune limite) */
  async function count(kind, n = 1) {
    await set("stats", bumpStats(await get("stats", {}), kind, new Date(), n));
  }
  async function today() {
    const stats = await get("stats", {});
    return { republish: 0, favMessage: 0, offer: 0, ...(stats[todayKey()] || {}) };
  }

  async function log(level, text) {
    const logs = await get("logs", []);
    logs.unshift({ t: Date.now(), level, text });
    await set("logs", logs.slice(0, 200));
  }

  /** Ensembles d'identifiants déjà traités (favoris notifiés, offres répondues) — bornés à 5000 */
  async function seen(name, id) {
    return (await get("seen_" + name, [])).includes(String(id));
  }
  async function markSeen(name, id) {
    const list = await get("seen_" + name, []);
    list.push(String(id));
    await set("seen_" + name, list.slice(-5000));
  }

  root.VP.store = { get, set, getSettings, saveSettings, count, today, log, seen, markSeen };
})(globalThis);
