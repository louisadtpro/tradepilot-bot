/* VintPilot — stockage chrome.storage.local (réglages, quotas, journal, déjà-traités) */
(function (root) {
  const { DEFAULT_SETTINGS, deepMerge, bumpUsage, quotaLeft } = root.VP.core;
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

  async function canDo(kind) {
    const [usage, s] = await Promise.all([get("usage", null), getSettings()]);
    return quotaLeft(usage, kind, s.quotas) > 0;
  }
  async function consume(kind) {
    await set("usage", bumpUsage(await get("usage", null), kind));
  }
  async function quotas() {
    const [usage, s] = await Promise.all([get("usage", null), getSettings()]);
    const out = {};
    for (const k of Object.keys(s.quotas)) out[k] = { left: quotaLeft(usage, k, s.quotas), limit: s.quotas[k] };
    return out;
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

  root.VP.store = { get, set, getSettings, saveSettings, canDo, consume, quotas, log, seen, markSeen };
})(globalThis);
