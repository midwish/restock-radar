import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.RESTOCK_DB = join(mkdtempSync(join(tmpdir(), "restock-")), "test.db");

import { adviseStock, buildReport, chanceOfSoFew, judgeAd, loadSettings } from "../src/analyze.ts";
import { readDate } from "../src/dates.ts";
import { openDb } from "../src/db.ts";
import { METHODS, sum } from "../src/forecast.ts";
import { loadAll, readNumber } from "../src/load.ts";

const db = openDb();
loadAll(db);
const report = buildReport(db);

function idsWith(start: string): string[] {
  const ids: string[] = [];
  for (const fact of report.facts) {
    if (fact.id.startsWith(start)) {
      ids.push(fact.id);
    }
  }
  return ids.sort();
}

test("reads every date style and refuses impossible dates", () => {
  assert.equal(readDate("2026-12-03"), "2026-12-03");
  assert.equal(readDate("12/3/2026"), "2026-12-03");
  assert.equal(readDate("Dec 3, 2026"), "2026-12-03");
  assert.equal(readDate("2026-12-03T23:30:00-08:00"), "2026-12-03"); // already Dec 4 in London
  assert.equal(readDate("Dec 32, 2026"), null);
  assert.equal(readDate("2/31/2026"), null);
  assert.equal(readDate("soon"), null);
});

test("reads money and refuses text", () => {
  assert.equal(readNumber("$1,234.50"), 1234.5);
  assert.equal(readNumber(""), null);
  assert.equal(readNumber("abc"), null);
});

test("finds all 12 planted bad rows and keeps them for review", () => {
  const counts: Record<string, number> = {};
  for (const problem of report.problems) {
    counts[problem.problem] = (counts[problem.problem] ?? 0) + 1;
  }
  assert.deepEqual(counts, { "duplicate row": 6, "unknown product": 4, "bad date": 1, "missing number": 1 });
});

test("loading twice gives the same totals", () => {
  const before = db.prepare("SELECT SUM(units) AS units FROM sales").get();
  loadAll(db);
  assert.deepEqual(db.prepare("SELECT SUM(units) AS units FROM sales").get(), before);
});

test("finds the planted problems and nothing else", () => {
  assert.deepEqual(idsWith("drop-"), ["drop-TW-PE-06", "drop-TW-SL-12"]);
  assert.deepEqual(idsWith("gap-"), ["gap-TikTok-Shop-2026-12-16"]);
  assert.deepEqual(idsWith("stock-"), [
    "stock-TW-NO-12", "stock-TW-SC-30", "stock-TW-SL-06", "stock-TW-VR-06", "stock-TW-WM-30",
  ]);
  const losing: string[] = [];
  for (const ad of report.ads) {
    if (ad.losing) {
      losing.push(ad.sku);
    }
  }
  assert.deepEqual(losing.sort(), ["TW-FH-12", "TW-SL-30"]);
});

test("low stock with a delivery on the way is not an alarm", () => {
  const plumEmber = report.stock.find((item) => item.sku === "TW-PE-30");
  assert.equal(plumEmber?.status, "ok");
});

const settings = { ...loadSettings(), leadTimeDays: 10, coverDays: 10, casePack: 12, safetyFactor: 0 };
const flat = new Array(200).fill(2); // sells 2 a day

test("stock advice matches a sum done by hand", () => {
  // 10 units last 5 days. Order arrives after 10 days, so 5 days are empty (10 lost sales).
  // Need 20 days x 2 = 40, minus 10 in stock, minus 10 lost = 20, rounded up to 2 cases = 24.
  const advice = adviseStock({
    onHand: 10, deliveries: [], forecast: flat, relativeError: 0, today: "2026-12-20", settings: settings, unitCost: 3,
  });
  assert.equal(advice.status, "too_late");
  assert.equal(advice.runsOutOn, "2026-12-26");
  assert.equal(advice.daysLeft, 5);
  assert.equal(advice.daysWithoutStock, 5);
  assert.equal(advice.orderQuantity, 24);
  assert.equal(advice.orderCost, 72);
});

test("a delivery that comes too late still counts as running out", () => {
  const advice = adviseStock({
    onHand: 10, deliveries: [{ quantity: 500, arrives: "2026-12-29" }], forecast: flat, relativeError: 0,
    today: "2026-12-20", settings: settings, unitCost: 3,
  });
  assert.equal(advice.status, "too_late");
  assert.equal(advice.daysWithoutStock, 3); // Dec 26, 27 and 28
});

test("ad profit matches a sum done by hand", () => {
  // $20 product, $5 cost, 15% fee leaves $12 of $20, so break-even is 60%.
  const ad = judgeAd({ channel: "Amazon", sku: "A", name: "A", price: 20, unit_cost: 5, spend: 90, ad_sales: 100, clicks: 9 }, settings);
  assert.equal(ad.breakEvenAcos, 0.6);
  assert.equal(ad.acos, 0.9);
  assert.equal(Math.round(ad.profit), -30);
  assert.equal(ad.losing, true);
});

test("chance of few sales", () => {
  assert.ok(Math.abs(chanceOfSoFew(0, 10) - Math.exp(-10)) < 1e-12);
  assert.ok(Math.abs(chanceOfSoFew(3, 3) - 0.6472) < 0.0001); // from a Poisson table
});

test("last year's pattern follows a yearly jump", () => {
  const brand: number[] = [];
  for (let day = 0; day < 392; day++) {
    brand.push(day >= 28 && day < 70 ? 20 : 10); // doubled in these 6 weeks last year
  }
  const forecast = METHODS["Last year's pattern"](brand, brand, 42);
  assert.ok(sum(forecast) / 42 > 18 && sum(forecast) / 42 < 21);
});
