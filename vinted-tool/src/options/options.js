const { store } = globalThis.VP;
const $ = (id) => document.getElementById(id);

function tplRow(t = { name: "", body: "" }) {
  const row = document.createElement("div");
  row.className = "tpl";
  const name = Object.assign(document.createElement("input"), { value: t.name, placeholder: "Nom" });
  const body = Object.assign(document.createElement("textarea"), { value: t.body, rows: 2, placeholder: "Texte du message" });
  const del = Object.assign(document.createElement("button"), { textContent: "✕", title: "Supprimer", onclick: () => row.remove() });
  row.append(name, body, del);
  return row;
}

async function load() {
  const s = await store.getSettings();
  $("minDelaySec").value = s.minDelaySec;
  $("maxDelaySec").value = s.maxDelaySec;
  for (const k of ["republish", "favMessage", "offer"]) $("q_" + k).value = s.quotas[k];
  $("manualUserId").value = (await store.get("manualUserId", "")) || "";
  $("templates").replaceChildren(...s.templates.map(tplRow));
}

$("addTpl").onclick = () => $("templates").append(tplRow());

$("save").onclick = async () => {
  const min = Math.max(5, Number($("minDelaySec").value) || 5);
  const max = Math.max(min, Number($("maxDelaySec").value) || min);
  const templates = [...$("templates").children]
    .map((r) => ({ name: r.children[0].value.trim(), body: r.children[1].value.trim() }))
    .filter((t) => t.name && t.body);
  await store.saveSettings({
    minDelaySec: min,
    maxDelaySec: max,
    quotas: {
      republish: Number($("q_republish").value) || 0,
      favMessage: Number($("q_favMessage").value) || 0,
      offer: Number($("q_offer").value) || 0,
    },
    templates,
  });
  const uid = $("manualUserId").value.trim();
  await store.set("manualUserId", /^\d+$/.test(uid) ? uid : null);
  $("saved").textContent = "✓ Enregistré";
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
