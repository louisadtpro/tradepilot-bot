const { store } = globalThis.VP;
const VINTED = /^https:\/\/www\.vinted\.(fr|be|es|it|de|nl|co\.uk)\//;

async function init() {
  const [q, s] = await Promise.all([store.today(), store.getSettings()]);
  const box = document.getElementById("quotas");
  for (const [k, label] of [["republish", "republiées"], ["favMessage", "messages"], ["offer", "offres"]]) {
    const d = document.createElement("div");
    d.className = "q";
    d.innerHTML = `<b>${Number(q[k]) || 0}</b><small>${label}</small>`;
    box.append(d);
  }
  const fav = document.getElementById("fav");
  const off = document.getElementById("off");
  fav.checked = s.favorites.enabled;
  off.checked = s.offers.enabled;
  fav.onchange = () => store.saveSettings({ favorites: { enabled: fav.checked } }).then(sync);
  off.onchange = () => store.saveSettings({ offers: { enabled: off.checked } }).then(sync);

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && VINTED.test(tab.url || "")) {
    chrome.tabs.sendMessage(tab.id, { type: "vp:status" }).then((st) => {
      if (st && st.running) {
        const r = document.getElementById("running");
        r.style.display = "block";
        r.textContent = `${st.running} : ${st.progress.done} sur ${st.progress.total}`;
      }
    }).catch(() => {});
  }
  document.getElementById("open").onclick = async () => {
    if (tab && VINTED.test(tab.url || "")) {
      chrome.tabs.sendMessage(tab.id, { type: "vp:openPanel" }).catch(() => chrome.tabs.reload(tab.id));
    } else {
      chrome.tabs.create({ url: "https://www.vinted.fr/" });
    }
    window.close();
  };
  document.getElementById("studio").onclick = async () => {
    if (tab && VINTED.test(tab.url || "")) {
      chrome.tabs.sendMessage(tab.id, { type: "vp:openStudio" }).catch(() => chrome.tabs.update(tab.id, { url: "https://www.vinted.fr/#vintpilot-studio" }));
    } else {
      chrome.tabs.create({ url: "https://www.vinted.fr/#vintpilot-studio" });
    }
    window.close();
  };
  document.getElementById("dashboard").onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL("src/dashboard/dashboard.html") });
  document.getElementById("options").onclick = () => chrome.runtime.openOptionsPage();
}

const sync = () => chrome.runtime.sendMessage({ type: "vp:syncAlarm" });
init();
