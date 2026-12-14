const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../src/lib/core.js");

test("renderTemplate remplace les variables connues", () => {
  assert.equal(core.renderTemplate("Salut {username}, « {title} » {x}", { username: "lea", title: "Pull" }), "Salut lea, « Pull » {x}");
});

test("decideOffer : accepter, contre-offre, refuser", () => {
  const r = { autoAcceptPct: 90, counterPct: 85, minAcceptPct: 60 };
  assert.deepEqual(core.decideOffer(20, 18, r), { action: "accept", price: 18 });
  assert.deepEqual(core.decideOffer(20, 15, r), { action: "counter", price: 17 });
  assert.deepEqual(core.decideOffer(20, 10, r), { action: "decline" });
  assert.deepEqual(core.decideOffer(0, 10, r), { action: "ignore" });
  // contre-offre inférieure ou égale à l'offre → on accepte l'offre
  assert.equal(core.decideOffer(20, 17.5, { autoAcceptPct: 95, counterPct: 85, minAcceptPct: 60 }).action, "accept");
});

test("quotas journaliers", () => {
  const now = new Date("2026-12-14T10:00:00Z");
  let u = null;
  assert.equal(core.quotaLeft(u, "republish", { republish: 2 }, now), 2);
  u = core.bumpUsage(u, "republish", now);
  u = core.bumpUsage(u, "republish", now);
  assert.equal(core.quotaLeft(u, "republish", { republish: 2 }, now), 0);
  // le lendemain le compteur repart
  assert.equal(core.quotaLeft(u, "republish", { republish: 2 }, new Date("2026-12-15T10:00:00Z")), 2);
  assert.equal(core.quotaLeft(null, "offer", { offer: 0 }, now), 0);
});

test("délai aléatoire borné", () => {
  const s = { minDelaySec: 10, maxDelaySec: 20 };
  assert.equal(core.randomDelayMs(s, () => 0), 10000);
  assert.equal(core.randomDelayMs(s, () => 1), 20000);
});

test("variation de prix et arrondi", () => {
  assert.equal(core.applyPriceChange(20, -5), 19);
  assert.equal(core.applyPriceChange(12.34, 0), 12.3);
  assert.equal(core.applyPriceChange(1, -90), 1);
});

test("deepMerge conserve les valeurs par défaut", () => {
  const m = core.deepMerge(core.DEFAULT_SETTINGS, { favorites: { enabled: true } });
  assert.equal(m.favorites.enabled, true);
  assert.equal(m.favorites.pollMinutes, 10);
  assert.equal(m.quotas.republish, 80);
});

test("daysSince accepte secondes, millisecondes et ISO", () => {
  const now = Date.parse("2026-12-14T00:00:00Z");
  assert.equal(Math.round(core.daysSince(now / 1000 - 86400 * 3, now)), 3);
  assert.equal(Math.round(core.daysSince(now - 86400000, now)), 1);
  assert.equal(Math.round(core.daysSince("2026-12-04T00:00:00Z", now)), 10);
  assert.equal(core.daysSince(null, now), Infinity);
});
