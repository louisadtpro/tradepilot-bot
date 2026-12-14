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

test("statistiques par jour, sans limite", () => {
  const now = new Date("2026-12-14T10:00:00Z");
  let st = {};
  for (let i = 0; i < 500; i++) st = core.bumpStats(st, "republish", now);
  st = core.bumpStats(st, "offer", now, 3);
  assert.deepEqual(st["2026-12-14"], { republish: 500, offer: 3 });
  st = core.bumpStats(st, "republish", new Date("2026-12-15T10:00:00Z"));
  assert.equal(st["2026-12-15"].republish, 1);
});

test("compta : KPIs, marge et ventes annulées", () => {
  const d = (s) => Date.parse(s);
  const sales = [
    { id: 1, date: d("2026-12-02"), price: 30, purchasePrice: 10, extraCosts: 2 },
    { id: 2, date: d("2026-12-05"), price: 20, purchasePrice: null },
    { id: 3, date: d("2026-11-20"), price: 50, purchasePrice: 20 },
    { id: 4, date: d("2026-12-06"), price: 99, purchasePrice: 0, status: "cancelled" },
  ];
  const dec = core.computeKpis(sales, d("2026-12-01"), d("2027-01-01"));
  assert.deepEqual(dec, { count: 2, revenue: 50, costs: 12, margin: 18, avgBasket: 25, marginRate: 60, missingCost: 1 });
  assert.equal(core.saleMargin(sales[0]), 18);
  const series = core.monthlySeries(sales, 2, new Date("2026-12-14T12:00:00"));
  assert.deepEqual(series.map((m) => [m.key, m.revenue, m.margin]), [["2026-11", 50, 30], ["2026-12", 50, 18]]);
});

test("mergeSales garde les prix d'achat saisis", () => {
  const { sales, added } = core.mergeSales(
    [{ id: "1", date: 2, title: "A", price: 10, purchasePrice: 4, note: "x" }],
    [{ id: "1", date: 2, title: "A", price: 10, status: "completed" }, { id: "2", date: 3, title: "B", price: 5 }]
  );
  assert.equal(added, 1);
  assert.equal(sales[0].id, "2");
  assert.equal(sales[1].purchasePrice, 4);
  assert.equal(sales[1].note, "x");
  assert.equal(sales[1].status, "completed");
});

test("export CSV échappe les guillemets", () => {
  const csv = core.toCsv([{ t: 'Pull "rayé"', p: 12 }], [{ label: "Article", get: (r) => r.t }, { label: "Prix", get: (r) => r.p }]);
  assert.equal(csv, '"Article";"Prix"\n"Pull ""rayé""";"12"');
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
});

test("daysSince accepte secondes, millisecondes et ISO", () => {
  const now = Date.parse("2026-12-14T00:00:00Z");
  assert.equal(Math.round(core.daysSince(now / 1000 - 86400 * 3, now)), 3);
  assert.equal(Math.round(core.daysSince(now - 86400000, now)), 1);
  assert.equal(Math.round(core.daysSince("2026-12-04T00:00:00Z", now)), 10);
  assert.equal(core.daysSince(null, now), Infinity);
});

test("fillMessage : pas d'espace en trop quand le pseudo est inconnu", () => {
  assert.equal(core.fillMessage("Merci {username} !", { username: "" }), "Merci !");
  assert.equal(core.fillMessage("Merci {username}, à bientôt", { username: "" }), "Merci, à bientôt");
  assert.equal(core.fillMessage("Merci {username} !", { username: "lea" }), "Merci lea !");
});

test("mergeSales garde l'état des messages après vente", () => {
  const prev = [{ id: "1", title: "a", price: 10, thanked: 111, reviewAsked: 222, completedSeenAt: 150 }];
  const [merged] = core.mergeSales(prev, [{ id: "1", title: "a", price: 10, status: "completed" }]).sales;
  assert.equal(merged.thanked, 111);
  assert.equal(merged.reviewAsked, 222);
  assert.equal(merged.completedSeenAt, 150);
});
