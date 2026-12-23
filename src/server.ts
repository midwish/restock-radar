// Dashboard and small API. Run it, then open http://127.0.0.1:5052
// This is a local demo with no login, so do not put it on the public internet.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { sum } from "./forecast.ts";
import { toCsv } from "./csv.ts";
import { addDays } from "./dates.ts";
import { openDb, ROOT } from "./db.ts";
import { countUrgent, loadEnv, makeEmail, runReport, type SavedReport } from "./run.ts";

const PAGES: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
};

type Order = { sku: string; quantity: number; report_date: string; approved_at: string };

function latestReport(): SavedReport | null {
  const db = openDb();
  const row = db.prepare("SELECT body FROM reports ORDER BY report_date DESC LIMIT 1").get() as { body: string } | undefined;
  db.close();
  return row === undefined ? null : (JSON.parse(row.body) as SavedReport);
}

function ordersFor(date: string): Order[] {
  const db = openDb();
  const rows = db.prepare("SELECT * FROM purchase_orders WHERE report_date = ? ORDER BY id").all(date) as Order[];
  db.close();
  return rows;
}

// Adds daily numbers up into weeks, so the chart is easy to read.
function toWeeks(daily: number[]): number[] {
  const weeks: number[] = [];
  for (let day = 0; day < daily.length; day = day + 7) {
    weeks.push(Math.round(sum(daily.slice(day, day + 7))));
  }
  return weeks;
}

// Only what the page needs, not every daily number.
function makeView(saved: SavedReport) {
  const report = saved.report;
  const allPast: number[] = new Array(Object.values(report.dailyUnits)[0].length).fill(0);
  const allFuture: number[] = new Array(Object.values(report.dailyForecast)[0].length).fill(0);
  const series: { sku: string; name: string; past: number[]; future: number[] }[] = [];
  for (const item of report.stock) {
    const past = report.dailyUnits[item.sku];
    const future = report.dailyForecast[item.sku];
    for (let day = 0; day < past.length; day++) {
      allPast[day] = allPast[day] + past[day];
    }
    for (let day = 0; day < future.length; day++) {
      allFuture[day] = allFuture[day] + future[day];
    }
    series.push({ sku: item.sku, name: item.name, past: toWeeks(past).slice(-52), future: toWeeks(future) });
  }
  series.sort((a, b) => a.name.localeCompare(b.name));
  series.unshift({ sku: "", name: "All products", past: toWeeks(allPast).slice(-52), future: toWeeks(allFuture) });
  return {
    today: report.today, chartStart: addDays(report.today, -52 * 7 + 1), urgent: countUrgent(report), brief: saved.brief,
    stock: report.stock, ads: report.ads, channels: report.channels, weekly: report.weekly, ranks: report.ranks,
    problems: report.problems, forecastTest: { best: report.forecastTest.best, scores: report.forecastTest.scores },
    settings: report.settings, series: series, orders: ordersFor(report.today),
  };
}

// A person clicked Approve. The quantity comes from the report, not from the browser.
function approveOrder(sku: string) {
  const saved = latestReport();
  const item = saved?.report.stock.find((row) => row.sku === sku);
  if (!saved || !item || item.orderQuantity === 0) {
    throw new Error("There is no suggested order for this product.");
  }
  const db = openDb();
  db.prepare("INSERT OR IGNORE INTO purchase_orders (sku, quantity, report_date, approved_at) VALUES (?, ?, ?, ?)")
    .run(sku, item.orderQuantity, saved.report.today, new Date().toISOString());
  db.close();
  mkdirSync(ROOT + "out", { recursive: true });
  writeFileSync(ROOT + "out/purchase-orders-" + saved.report.today + ".csv", ordersCsv(saved.report.today));
}

function ordersCsv(date: string): string {
  const rows: (string | number)[][] = [];
  for (const order of ordersFor(date)) {
    rows.push([order.sku, order.quantity, order.report_date, order.approved_at]);
  }
  return toCsv(["sku", "quantity", "report_date", "approved_at"], rows);
}

function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  let text = "";
  for await (const part of request) {
    text = text + part;
    if (text.length > 10_000) {
      throw new Error("The request is too long.");
    }
  }
  return text === "" ? {} : JSON.parse(text);
}

let running: Promise<SavedReport> | null = null; // so two clicks do not run it twice

export function runOnce(): Promise<SavedReport> {
  if (running === null) {
    running = runReport().finally(() => { running = null; });
  }
  return running;
}

export const server = createServer(async (request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  try {
    if (request.method === "GET" && PAGES[path] !== undefined) {
      const [file, type] = PAGES[path];
      response.writeHead(200, { "content-type": type });
      response.end(readFileSync(ROOT + "public/" + file));
      return;
    }
    if (request.method === "GET" && path === "/api/report") {
      const saved = latestReport() ?? (await runOnce());
      sendJson(response, 200, makeView(saved));
      return;
    }
    if (request.method === "GET" && path === "/api/orders.csv") {
      const saved = latestReport();
      response.writeHead(200, {
        "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=purchase-orders.csv",
      });
      response.end(ordersCsv(saved === null ? "" : saved.report.today));
      return;
    }
    if (request.method === "POST") {
      // Other websites cannot send JSON here without permission, so this blocks them.
      if (!(request.headers["content-type"] ?? "").startsWith("application/json")) {
        sendJson(response, 415, { error: "Send JSON." });
        return;
      }
      const body = await readBody(request);
      if (path === "/api/run") {
        // n8n calls this every morning.
        sendJson(response, 200, makeEmail(await runOnce()));
        return;
      }
      if (path === "/api/orders") {
        approveOrder(String(body.sku));
        sendJson(response, 200, { ok: true });
        return;
      }
    }
    sendJson(response, 404, { error: "Not found." });
  } catch (error) {
    console.error(error);
    sendJson(response, 500, { error: (error as Error).message });
  }
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadEnv();
  if (!existsSync(ROOT + "data/raw/products.csv")) {
    console.log("No data files found. Run: npm run make-data");
    process.exit(1);
  }
  const port = Number(process.env.PORT ?? 5052);
  server.listen(port, "127.0.0.1", () => {
    console.log("Restock Radar is running. Open http://127.0.0.1:" + port);
  });
}
