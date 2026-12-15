const { store } = globalThis.VP;
const $ = (id) => document.getElementById(id);

function tplRow(t = { name: "", body: "" }) {
  const row = document.createElement("div");
  row.className = "tpl";
  const name = Object.assign(document.createElement("input"), { value: t.name, placeholder: "Nom" });
  const body = Object.assign(document.createElement("textarea"), { value: t.body, rows: 2, placeholder: "Texte du message" });
  const del = Object.assign(document.createElement("button"), { textContent: "✕", title: "Supprimer", ariaLabel: "Supprimer", onclick: () => row.remove() });
  row.append(name, body, del);
  return row;
}

async function load() {
  const s = await store.getSettings();
  $("minDelaySec").value = s.minDelaySec;
  $("maxDelaySec").value = s.maxDelaySec;
  $("manualUserId").value = (await store.get("manualUserId", "")) || "";
  $("templates").replaceChildren(...s.templates.map(tplRow));
  $("listingTemplates").replaceChildren(...s.listingTemplates.map(tplRow));
  $("aiKey").value = (await store.get("aiKey", "")) || "";
  $("aiModel").value = s.ai.model;
  $("aiProfile").value = s.ai.profile;
}

const readRows = (id) => [...$(id).children]
  .map((r) => ({ name: r.children[0].value.trim(), body: r.children[1].value.trim() }))
  .filter((t) => t.name && t.body);

$("addTpl").onclick = () => $("templates").append(tplRow());
$("addListingTpl").onclick = () => $("listingTemplates").append(tplRow());

$("save").onclick = async () => {
  const min = Math.max(1, Number($("minDelaySec").value) || 1);
  const max = Math.max(min, Number($("maxDelaySec").value) || min);
  await store.saveSettings({
    minDelaySec: min,
    maxDelaySec: max,
    templates: readRows("templates"),
    listingTemplates: readRows("listingTemplates"),
    ai: { model: $("aiModel").value, profile: $("aiProfile").value.trim() },
  });
  await store.set("aiKey", $("aiKey").value.trim());
  const uid = $("manualUserId").value.trim();
  await store.set("manualUserId", /^\d+$/.test(uid) ? uid : null);
  $("saved").textContent = "Enregistré";
  setTimeout(() => ($("saved").textContent = ""), 2000);
  load();
};

$("export").onclick = async () => {
  const logs = await store.get("logs", []);
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = ["date;niveau;message", ...logs.map((l) => [new Date(l.t).toISOString(), l.level, l.text].map(esc).join(";"))].join("\n");
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" })),
    download: "vintpilot-journal.csv",
  });
  a.click();
};

$("resetSeen").onclick = async () => {
  if (!confirm("Les favoris et offres déjà traités pourront recevoir un nouveau message. Continuer ?")) return;
  await store.set("seen_fav", []);
  await store.set("seen_offer", []);
  alert("Réinitialisé.");
};

load();
