// Reads the channel files, cleans them, and puts them in one database.
// A bad row is never dropped silently. It is written to data_problems.

import type { DatabaseSync } from "node:sqlite";
import { readCsv, type Row } from "./csv.ts";
import { readDate } from "./dates.ts";
import { rebuildTables, ROOT } from "./db.ts";

const RAW = ROOT + "data/raw/";

// "$1,234.50" -> 1234.5. Returns null if it is not a number.
export function readNumber(text: string): number | null {
  const clean = text.replaceAll("$", "").replaceAll(",", "").trim();
  if (clean === "" || Number.isNaN(Number(clean))) {
    return null;
  }
  return Number(clean);
}

type CleanSale = {
  sourceId: string; date: string | null; sku: string; units: number | null; revenue: number | null;
};

// One small function per channel turns its own columns into the shared shape.
function readAmazon(row: Row): CleanSale {
  return {
    sourceId: row["date"] + "|" + row["seller_sku"], date: readDate(row["date"]), sku: row["seller_sku"],
    units: readNumber(row["units_ordered"]), revenue: readNumber(row["ordered_product_sales"]),
  };
}

function readTikTok(row: Row): CleanSale {
  const sku = row["SKU ID"].toUpperCase();
  return {
    sourceId: row["Order Date"] + "|" + sku, date: readDate(row["Order Date"]), sku: sku,
    units: readNumber(row["Qty"]), revenue: readNumber(row["GMV"]),
  };
}

function readFaire(row: Row): CleanSale {
  const cases = readNumber(row["cases"]);
  const perCase = readNumber(row["units_per_case"]);
  const cents = readNumber(row["total_cents"]);
  return {
    sourceId: row["order_id"], date: readDate(row["order_date"]), sku: row["product_code"],
    units: cases === null || perCase === null ? null : cases * perCase,
    revenue: cents === null ? null : cents / 100,
  };
}

function readShopify(row: Row): CleanSale {
  const quantity = readNumber(row["quantity"]);
  const refunded = readNumber(row["refunded_quantity"]);
  const price = readNumber(row["price"]);
  let units: number | null = null;
  let revenue: number | null = null;
  if (quantity !== null && refunded !== null && price !== null) {
    units = quantity - refunded;
    revenue = units * price;
  }
  return {
    sourceId: row["order_id"] + "|" + row["sku"], date: readDate(row["created_at"]), sku: row["sku"],
    units: units, revenue: revenue,
  };
}

const SALES_FILES = [
  { file: "amazon_sales.csv", channel: "Amazon", read: readAmazon },
  { file: "tiktok_sales.csv", channel: "TikTok Shop", read: readTikTok },
  { file: "faire_orders.csv", channel: "Faire", read: readFaire },
  { file: "shopify_orders.csv", channel: "Shopify", read: readShopify },
];

export function loadAll(db: DatabaseSync) {
  db.exec("BEGIN");
  try {
    rebuildTables(db);
    const saveProblem = db.prepare("INSERT INTO data_problems VALUES (?, ?, ?, ?)");

    const knownSkus = new Set<string>();
    const saveProduct = db.prepare("INSERT INTO products VALUES (?, ?, ?, ?)");
    for (const row of readCsv(RAW + "products.csv")) {
      knownSkus.add(row["sku"]);
      saveProduct.run(row["sku"], row["name"], Number(row["price"]), Number(row["unit_cost"]));
    }

    const saveSale = db.prepare("INSERT INTO sales VALUES (?, ?, ?, ?, ?, ?)");
    for (const source of SALES_FILES) {
      const seen = new Set<string>();
      const rows = readCsv(RAW + source.file);
      for (let i = 0; i < rows.length; i++) {
        const sale = source.read(rows[i]);
        let problem = "";
        if (sale.date === null) {
          problem = "bad date";
        } else if (!knownSkus.has(sale.sku)) {
          problem = "unknown product";
        } else if (sale.units === null || sale.revenue === null) {
          problem = "missing number";
        } else if (seen.has(sale.sourceId)) {
          problem = "duplicate row";
        }
        if (problem !== "") {
          // + 2 because line 1 is the header and we count from 0
          saveProblem.run(source.file, i + 2, problem, Object.values(rows[i]).join(", "));
          continue;
        }
        seen.add(sale.sourceId);
        saveSale.run(source.channel, sale.sourceId, sale.date, sale.sku, sale.units, sale.revenue);
      }
    }

    const saveAd = db.prepare("INSERT INTO ads VALUES (?, ?, ?, ?, ?, ?)");
    for (const row of readCsv(RAW + "amazon_ads.csv")) {
      saveAd.run("Amazon", readDate(row["date"]), row["sku"], readNumber(row["spend"]),
        readNumber(row["clicks"]), readNumber(row["ad_sales"]));
    }
    for (const row of readCsv(RAW + "tiktok_ads.csv")) {
      saveAd.run("TikTok Shop", readDate(row["Date"]), row["SKU ID"].toUpperCase(), readNumber(row["Cost"]),
        readNumber(row["Clicks"]), readNumber(row["Revenue"]));
    }

    const saveStock = db.prepare("INSERT INTO inventory VALUES (?, ?)");
    for (const row of readCsv(RAW + "inventory.csv")) {
      saveStock.run(row["sku"], Number(row["on_hand"]));
    }
    const saveInbound = db.prepare("INSERT INTO inbound VALUES (?, ?, ?)");
    for (const row of readCsv(RAW + "inbound.csv")) {
      saveInbound.run(row["sku"], Number(row["quantity"]), row["arrives"]);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK"); // keep the old data if anything goes wrong
    throw error;
  }
}
