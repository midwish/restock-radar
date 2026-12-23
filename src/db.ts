import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

export function getDbPath(): string {
  return process.env.RESTOCK_DB ?? ROOT + "restock.db";
}

export function openDb(): DatabaseSync {
  mkdirSync(dirname(getDbPath()), { recursive: true });
  const db = new DatabaseSync(getDbPath());
  // Purchase orders are kept between runs. Everything else is rebuilt from the files.
  db.exec(`
    CREATE TABLE IF NOT EXISTS purchase_orders (
      id INTEGER PRIMARY KEY, sku TEXT, quantity INTEGER, report_date TEXT,
      approved_at TEXT, UNIQUE (sku, report_date)
    );
    CREATE TABLE IF NOT EXISTS reports (report_date TEXT PRIMARY KEY, body TEXT, created_at TEXT);
  `);
  return db;
}

export function rebuildTables(db: DatabaseSync) {
  db.exec(`
    DROP TABLE IF EXISTS products;
    DROP TABLE IF EXISTS sales;
    DROP TABLE IF EXISTS ads;
    DROP TABLE IF EXISTS inventory;
    DROP TABLE IF EXISTS inbound;
    DROP TABLE IF EXISTS data_problems;
    CREATE TABLE products (sku TEXT PRIMARY KEY, name TEXT, price REAL, unit_cost REAL);
    CREATE TABLE sales (
      channel TEXT, source_id TEXT, date TEXT, sku TEXT, units INTEGER, revenue REAL,
      PRIMARY KEY (channel, source_id)
    );
    CREATE INDEX sales_by_date ON sales (date);
    CREATE TABLE ads (
      channel TEXT, date TEXT, sku TEXT, spend REAL, clicks INTEGER, ad_sales REAL,
      PRIMARY KEY (channel, date, sku)
    );
    CREATE TABLE inventory (sku TEXT PRIMARY KEY, on_hand INTEGER);
    CREATE TABLE inbound (sku TEXT, quantity INTEGER, arrives TEXT);
    CREATE TABLE data_problems (file TEXT, line INTEGER, problem TEXT, detail TEXT);
  `);
}

// Runs one of the queries in the sql folder.
export function runSql<T>(db: DatabaseSync, name: string, values: Record<string, string | number>): T[] {
  const query = readFileSync(ROOT + "sql/" + name + ".sql", "utf8");
  return db.prepare(query).all(values) as T[];
}

export function deleteDbFile() {
  rmSync(getDbPath(), { force: true });
}

export { ROOT };
