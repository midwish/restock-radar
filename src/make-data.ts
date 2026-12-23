// Creates two years of sample data for a made-up fragrance brand (Tidewick).
// Each channel's file has its own columns and date style, like real exports do.
// The file formats here are invented. They are not copies of any real export.
// Problems are planted on purpose. tests/pipeline.test.ts checks we find them.

import { mkdirSync, writeFileSync } from "node:fs";
import { toCsv } from "./csv.ts";
import { addDays } from "./dates.ts";

const RAW = new URL("../data/raw/", import.meta.url);
const FIRST_DAY = "2024-12-23"; // a Monday
const TOTAL_DAYS = 728; // 104 weeks, so the last day is Sunday 2026-12-20

const SCENTS = [
  ["SC", "Salt Cedar", 1.3], ["FH", "Fig Harbor", 0.9], ["PE", "Plum Ember", 1.1], ["WM", "White Moss", 0.6],
  ["CT", "Citrine Tea", 0.8], ["VR", "Velvet Rye", 1.0], ["NO", "Night Orchid", 1.2], ["SL", "Sun Linen", 0.7],
] as const;
const FORMATS = [
  ["30", "Eau de Parfum 30 ml", 36, 8.2, 1.0], ["12", "Travel Spray 12 ml", 24, 5.1, 1.2], ["06", "Roll-On 6 ml", 18, 3.6, 1.5],
] as const;

// ---- repeatable random numbers
let seed = 20261220;
function random(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function randomCount(average: number): number {
  // Poisson: how many sales happen when we expect this many on average
  const limit = Math.exp(-average);
  let count = 0;
  let product = random();
  while (product > limit) {
    count = count + 1;
    product = product * random();
  }
  return count;
}

// ---- how demand moves through the year: Valentine's, Mother's Day, holidays
function season(date: string): number {
  const monthDay = date.slice(5);
  if (monthDay >= "02-01" && monthDay <= "02-13") return 1.5;
  if (monthDay >= "04-26" && monthDay <= "05-09") return 1.35;
  if (monthDay >= "11-10" && monthDay <= "11-24") return 1.4;
  if (monthDay >= "11-25" && monthDay <= "12-20") return 2.2;
  if (monthDay >= "12-21" && monthDay <= "12-26") return 1.3;
  if (monthDay >= "12-27" || monthDay <= "01-20") return 0.75;
  return 1;
}
const WEEKDAY = [1.15, 0.95, 0.9, 0.95, 0.95, 1.0, 1.1]; // Sunday first

const products: (string | number)[][] = [];
const amazon: (string | number)[][] = [];
const tiktok: (string | number)[][] = [];
const faire: (string | number)[][] = [];
const shopify: (string | number)[][] = [];
const recentUnits: Record<string, number> = {};
let orderNumber = 1000;

for (const [scentCode, scent, popularity] of SCENTS) {
  for (const [formatCode, format, price, cost, formatPopularity] of FORMATS) {
    const sku = "TW-" + scentCode + "-" + formatCode;
    products.push([sku, "Tidewick " + scent + " " + format, price, cost]);
    // Each product grows or shrinks at its own speed over the two years.
    const growth = 1 + random() * 0.9 - 0.25;
    let mood = 1;
    recentUnits[sku] = 0;

    for (let day = 0; day < TOTAL_DAYS; day++) {
      const date = addDays(FIRST_DAY, day);
      const weekday = new Date(date + "T00:00:00Z").getUTCDay();
      if (weekday === 1) {
        mood = 1 + (mood - 1) * 0.6 + (random() - 0.5) * 0.25;
      }
      const trend = 1 + (growth - 1) * (day / TOTAL_DAYS);
      const demand = 2.6 * popularity * formatPopularity * trend * season(date) * WEEKDAY[weekday] * mood;

      // Planted: TikTok Shop listing went down for Plum Ember roll-on, Amazon for Sun Linen travel spray.
      const tiktokDown = sku === "TW-PE-06" && date >= "2026-12-15";
      const amazonDown = sku === "TW-SL-12" && date >= "2026-12-14";

      const amazonUnits = amazonDown ? 0 : randomCount(demand * 0.42);
      if (amazonUnits > 0) {
        amazon.push([date, sku, amazonUnits, "$" + (amazonUnits * price).toFixed(2)]);
      }
      const tiktokUnits = tiktokDown ? 0 : randomCount(demand * 0.24);
      // Planted: the TikTok Shop file has no rows at all for Dec 16.
      if (tiktokUnits > 0 && date !== "2026-12-16") {
        const american = Number(date.slice(5, 7)) + "/" + Number(date.slice(8)) + "/" + date.slice(0, 4);
        tiktok.push([american, sku.toLowerCase(), tiktokUnits, (tiktokUnits * price).toFixed(2)]);
      }
      // Faire: shops buy cases of 6 at half price.
      const cases = randomCount((demand * 0.18) / 6);
      if (cases > 0) {
        const words = new Date(date + "T00:00:00Z").toLocaleDateString("en-US",
          { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
        faire.push(["F" + orderNumber, words, sku, cases, 6, cases * 6 * price * 50]);
        orderNumber = orderNumber + 1;
      }
      const shopifyUnits = randomCount(demand * 0.16);
      for (let sale = 0; sale < shopifyUnits; sale++) {
        const hour = String(8 + Math.floor(random() * 15)).padStart(2, "0");
        const refunded = random() < 0.03 ? 1 : 0;
        shopify.push(["S" + orderNumber, date + "T" + hour + ":15:00-08:00", sku, 1, price.toFixed(2), refunded]);
        orderNumber = orderNumber + 1;
      }
      if (day >= TOTAL_DAYS - 28) {
        recentUnits[sku] = recentUnits[sku] + amazonUnits + tiktokUnits + cases * 6 + shopifyUnits;
      }
    }
  }
}

// ---- planted dirt
for (let i = 0; i < 6; i++) {
  amazon.push([...amazon[amazon.length - 40 - i * 90]]); // same row exported twice
}
for (let i = 0; i < 4; i++) {
  tiktok.push(["12/" + (10 + i) + "/2026", "tw-xx-30", 1 + i, "36.00"]); // product does not exist
}
faire.push(["F" + orderNumber, "Dec 32, 2026", "TW-SC-30", 1, 6, 10800]); // date does not exist
shopify.push(["S" + (orderNumber + 1), "2026-12-19T10:15:00-08:00", "TW-FH-30", "", "36.00", 0]); // no quantity

// ---- stock. Most products have plenty. A few are planted as problems.
const daysOfStock: Record<string, number> = {
  "TW-SC-30": 9, "TW-NO-12": 14, "TW-VR-06": 20, // running out
  "TW-PE-30": 10, // low, but a delivery arrives in time (not a problem)
};
const inventory: (string | number)[][] = [];
for (const row of products) {
  const sku = String(row[0]);
  const perDay = recentUnits[sku] / 28;
  let days = 110 + Math.floor(random() * 50);
  if (daysOfStock[sku] !== undefined) {
    days = daysOfStock[sku];
  }
  if (sku === "TW-WM-30" || sku === "TW-SL-06") {
    days = 420; // far too much stock
  }
  // After the holidays demand falls, so plan stock on a calmer day.
  const calmDay = daysOfStock[sku] !== undefined ? perDay * 0.6 : perDay * 0.45;
  inventory.push([sku, Math.max(1, Math.round(calmDay * days))]);
}
const inbound = [["TW-PE-30", 480, "2026-12-26"], ["TW-CT-12", 144, "2027-01-12"]];

// ---- ads, last 56 days
const AMAZON_ADS: Record<string, [number, number]> = {
  // sku: [spend per day, ad spend as a share of ad sales]
  "TW-SC-30": [16, 0.24], "TW-PE-30": [12, 0.29], "TW-VR-30": [10, 0.33], "TW-NO-30": [11, 0.27],
  "TW-FH-12": [9, 1.15], // planted: loses money
  "TW-CT-30": [8, 0.36], "TW-WM-12": [1.4, 1.3], // bad, but tiny spend (not worth flagging)
};
const TIKTOK_ADS: Record<string, [number, number]> = {
  "TW-NO-12": [10, 0.3], "TW-PE-06": [7, 0.34], "TW-SL-30": [8, 0.95], // planted: loses money
  "TW-VR-12": [6, 0.31],
};
const amazonAds: (string | number)[][] = [];
const tiktokAds: (string | number)[][] = [];
function makeAds(plan: Record<string, [number, number]>, rows: (string | number)[][], american: boolean) {
  for (const sku of Object.keys(plan)) {
    for (let day = TOTAL_DAYS - 56; day < TOTAL_DAYS; day++) {
      const date = addDays(FIRST_DAY, day);
      const spend = plan[sku][0] * (0.8 + random() * 0.4);
      let sales = (spend / plan[sku][1]) * (0.6 + random() * 0.8);
      if (american && sku === "TW-PE-06" && date >= "2026-12-15") {
        sales = 0; // planted: the listing is down but the ads keep running
      }
      const clicks = Math.round(spend / 0.7);
      if (american) {
        rows.push([Number(date.slice(5, 7)) + "/" + Number(date.slice(8)) + "/" + date.slice(0, 4),
          sku.toLowerCase(), spend.toFixed(2), clicks, sales.toFixed(2)]);
      } else {
        rows.push([date, sku, "$" + spend.toFixed(2), clicks, "$" + sales.toFixed(2)]);
      }
    }
  }
}
makeAds(AMAZON_ADS, amazonAds, false);
makeAds(TIKTOK_ADS, tiktokAds, true);

mkdirSync(RAW, { recursive: true });
function save(name: string, columns: string[], rows: (string | number)[][]) {
  writeFileSync(new URL(name, RAW), toCsv(columns, rows));
  console.log(name.padEnd(20), rows.length, "rows");
}
save("products.csv", ["sku", "name", "price", "unit_cost"], products);
save("amazon_sales.csv", ["date", "seller_sku", "units_ordered", "ordered_product_sales"], amazon);
save("tiktok_sales.csv", ["Order Date", "SKU ID", "Qty", "GMV"], tiktok);
save("faire_orders.csv", ["order_id", "order_date", "product_code", "cases", "units_per_case", "total_cents"], faire);
save("shopify_orders.csv", ["order_id", "created_at", "sku", "quantity", "price", "refunded_quantity"], shopify);
save("inventory.csv", ["sku", "on_hand"], inventory);
save("inbound.csv", ["sku", "quantity", "arrives"], inbound);
save("amazon_ads.csv", ["date", "sku", "spend", "clicks", "ad_sales"], amazonAds);
save("tiktok_ads.csv", ["Date", "SKU ID", "Cost", "Clicks", "Revenue"], tiktokAds);
