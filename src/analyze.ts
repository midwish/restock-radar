// Turns the clean data into stock advice, ad results and a list of facts.
// Every number in the report is worked out here, by code. The AI only writes sentences.

import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { addDays, chineseDate, daysBetween, shortDate } from "./dates.ts";
import { ROOT, runSql } from "./db.ts";
import { METHODS, sum, testForecasts, type ForecastTest } from "./forecast.ts";

export type Settings = {
  leadTimeDays: number; coverDays: number; casePack: number; safetyFactor: number;
  overstockDays: number; adWindowDays: number; minAdSpendToFlag: number;
  channelFees: Record<string, number>;
};

export type StockStatus = "too_late" | "order_now" | "ok" | "too_much";
export type StockAdvice = {
  sku: string; name: string; onHand: number; inbound: number; status: StockStatus;
  runsOutOn: string | null; daysLeft: number | null; daysWithoutStock: number;
  forecastUnits: number; safetyStock: number; orderQuantity: number; orderCost: number;
};
export type AdResult = {
  channel: string; sku: string; name: string; spend: number; adSales: number; clicks: number;
  acos: number | null; breakEvenAcos: number; profit: number; losing: boolean;
};
export type Priority = "urgent" | "watch" | "info";
export type Fact = { id: string; priority: Priority; en: string; zh: string };

export type WeeklySale = { week: string; channel: string; units: number; revenue: number };
export type ChannelChange = {
  channel: string; revenue_now: number; revenue_before: number; units_now: number; units_before: number;
};
export type ProductRank = {
  sku: string; name: string; units: number; units_before: number; revenue: number;
  place: number; place_before: number | null;
};
export type DataProblem = { file: string; line: number; problem: string; detail: string };

export type Report = {
  today: string; stock: StockAdvice[]; ads: AdResult[]; facts: Fact[];
  weekly: WeeklySale[]; channels: ChannelChange[]; ranks: ProductRank[]; problems: DataProblem[];
  forecastTest: ForecastTest; dailyUnits: Record<string, number[]>; dailyForecast: Record<string, number[]>;
  firstDay: string; settings: Settings;
};

export function loadSettings(): Settings {
  return JSON.parse(readFileSync(ROOT + "data/settings.json", "utf8")) as Settings;
}

function money(value: number): string {
  return "$" + Math.round(value).toLocaleString("en-US");
}

function percent(value: number): string {
  return Math.round(value * 100) + "%";
}

export function shortName(name: string): string {
  return name.replace("Tidewick ", "");
}

// ------------------------------------------------------------------ stock

export type StockInput = {
  onHand: number; deliveries: { quantity: number; arrives: string }[];
  forecast: number[]; relativeError: number; today: string; settings: Settings; unitCost: number;
};

export function adviseStock(input: StockInput): Omit<StockAdvice, "sku" | "name"> {
  const { settings, forecast, today } = input;

  // Walk forward one day at a time until the shelf is empty.
  let shelf = input.onHand;
  let inbound = 0;
  for (const delivery of input.deliveries) {
    inbound = inbound + delivery.quantity;
  }
  let runsOutOn: string | null = null;
  let daysWithoutStock = 0;
  let lostUnits = 0;
  for (let day = 0; day < forecast.length; day++) {
    const date = addDays(today, day + 1);
    for (const delivery of input.deliveries) {
      if (delivery.arrives === date) {
        shelf = shelf + delivery.quantity;
      }
    }
    if (shelf < forecast[day]) {
      if (runsOutOn === null) {
        runsOutOn = date;
      }
      // Days with nothing to sell before an order placed today could arrive
      if (day + 1 <= settings.leadTimeDays) {
        daysWithoutStock = daysWithoutStock + 1;
        lostUnits = lostUnits + forecast[day] - shelf;
      }
      shelf = 0;
    } else {
      shelf = shelf - forecast[day];
    }
  }
  let daysLeft: number | null = null;
  if (runsOutOn !== null) {
    daysLeft = daysBetween(today, runsOutOn) - 1;
  }

  const untilArrival = sum(forecast.slice(0, settings.leadTimeDays));
  const wholePeriod = sum(forecast.slice(0, settings.leadTimeDays + settings.coverDays));
  // Extra units for weeks that sell better than expected, based on past misses.
  const safetyStock = Math.ceil(settings.safetyFactor * input.relativeError * wholePeriod);
  const available = input.onHand + inbound;

  let status: StockStatus = "ok";
  let orderQuantity = 0;
  if (daysWithoutStock > 0) {
    status = "too_late";
  } else if (available < untilArrival + safetyStock) {
    status = "order_now";
  } else if (daysLeft === null || daysLeft > settings.overstockDays) {
    status = "too_much";
  }
  if (status === "too_late" || status === "order_now") {
    // Sales lost while the shelf is empty do not use up stock, so do not order for them.
    const needed = Math.max(wholePeriod + safetyStock - available - lostUnits, 1);
    orderQuantity = Math.ceil(needed / settings.casePack) * settings.casePack;
  }
  return {
    onHand: input.onHand, inbound: inbound, status: status, runsOutOn: runsOutOn, daysLeft: daysLeft,
    daysWithoutStock: daysWithoutStock, forecastUnits: Math.round(wholePeriod), safetyStock: safetyStock,
    orderQuantity: orderQuantity, orderCost: orderQuantity * input.unitCost,
  };
}

// -------------------------------------------------------------------- ads

export function judgeAd(
  ad: { channel: string; sku: string; name: string; price: number; unit_cost: number; spend: number; ad_sales: number; clicks: number },
  settings: Settings,
): AdResult {
  // What is left from $1 of sales after the product and the channel's fee.
  // If ads cost more than that share of sales, every ad sale loses money.
  const fee = settings.channelFees[ad.channel];
  const breakEven = (ad.price - ad.unit_cost - ad.price * fee) / ad.price;
  let acos: number | null = null;
  if (ad.ad_sales > 0) {
    acos = ad.spend / ad.ad_sales;
  }
  const profit = ad.ad_sales * breakEven - ad.spend;
  return {
    channel: ad.channel, sku: ad.sku, name: ad.name, spend: ad.spend, adSales: ad.ad_sales, clicks: ad.clicks,
    acos: acos, breakEvenAcos: breakEven, profit: profit,
    losing: profit < 0 && ad.spend >= settings.minAdSpendToFlag,
  };
}

// ------------------------------------------------------------ sudden drops

// The chance of selling this few units (or fewer) if nothing were wrong.
export function chanceOfSoFew(units: number, expected: number): number {
  let chance = 0;
  let term = Math.exp(-expected);
  for (let count = 0; count <= units; count++) {
    chance = chance + term;
    term = (term * expected) / (count + 1);
  }
  return chance;
}

// ----------------------------------------------------------- the full report

export function buildReport(db: DatabaseSync): Report {
  const settings = loadSettings();
  const limits = db.prepare("SELECT MIN(date) AS first, MAX(date) AS last FROM sales").get() as { first: string; last: string };
  const firstDay = limits.first;
  const today = limits.last;
  const totalDays = daysBetween(firstDay, today) + 1;

  // Daily units per product, with 0 on days without sales
  type Product = { sku: string; name: string; price: number; unit_cost: number };
  const products = db.prepare("SELECT * FROM products ORDER BY sku").all() as Product[];
  const dailyUnits: Record<string, number[]> = {};
  const brand: number[] = new Array(totalDays).fill(0);
  for (const product of products) {
    dailyUnits[product.sku] = new Array(totalDays).fill(0);
  }
  for (const row of runSql<{ date: string; sku: string; units: number }>(db, "daily_units", {})) {
    const day = daysBetween(firstDay, row.date);
    dailyUnits[row.sku][day] = row.units;
    brand[day] = brand[day] + row.units;
  }

  // Forecast
  const horizon = settings.leadTimeDays + settings.coverDays;
  const forecastTest = testForecasts(dailyUnits, brand, horizon);
  const dailyForecast: Record<string, number[]> = {};
  const longForecast: Record<string, number[]> = {};
  for (const product of products) {
    // Look a bit past the overstock limit, so "too much stock" can be seen.
    longForecast[product.sku] = METHODS[forecastTest.best](dailyUnits[product.sku], brand, settings.overstockDays + 20);
    dailyForecast[product.sku] = longForecast[product.sku].slice(0, horizon);
  }

  // Stock
  const stock: StockAdvice[] = [];
  for (const product of products) {
    const shelf = db.prepare("SELECT on_hand FROM inventory WHERE sku = ?").get(product.sku) as { on_hand: number };
    const deliveries = db.prepare("SELECT quantity, arrives FROM inbound WHERE sku = ?")
      .all(product.sku) as { quantity: number; arrives: string }[];
    const advice = adviseStock({
      onHand: shelf.on_hand, deliveries: deliveries, forecast: longForecast[product.sku],
      relativeError: forecastTest.relativeErrors[product.sku], today: today, settings: settings, unitCost: product.unit_cost,
    });
    stock.push({ sku: product.sku, name: product.name, ...advice });
  }
  const order: StockStatus[] = ["too_late", "order_now", "ok", "too_much"];
  stock.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)
    || (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999));

  // Ads
  const ads: AdResult[] = [];
  const adRows = runSql<Parameters<typeof judgeAd>[0]>(db, "ad_results", { today: today, days: settings.adWindowDays });
  for (const row of adRows) {
    ads.push(judgeAd(row, settings));
  }
  ads.sort((a, b) => a.profit - b.profit);

  const channels = runSql<ChannelChange>(db, "channel_change", { today: today });
  const missing = runSql<{ channel: string; day: string }>(db, "missing_days", { today: today, days: 14 });
  const problems = db.prepare("SELECT * FROM data_problems").all() as DataProblem[];

  // ---------------------------------------------------------------- facts
  const facts: Fact[] = [];

  let now = 0;
  let before = 0;
  for (const channel of channels) {
    now = now + channel.revenue_now;
    before = before + channel.revenue_before;
  }
  const change = (now - before) / before;
  const upDown = change >= 0 ? ["up", "增长"] : ["down", "下降"];
  facts.push({
    id: "sales-total", priority: "info",
    en: `Sales in the last 7 days were ${money(now)}, ${upDown[0]} ${percent(Math.abs(change))} from the 7 days before.`,
    zh: `最近7天销售额为 ${money(now)}，比前7天${upDown[1]} ${percent(Math.abs(change))}。`,
  });

  for (const gap of missing) {
    facts.push({
      id: "gap-" + gap.channel.replace(" ", "-") + "-" + gap.day, priority: "watch",
      en: `The ${gap.channel} file has no sales for ${shortDate(gap.day)}, so last week's ${gap.channel} total is probably too low.`,
      zh: `${gap.channel} 文件缺少${chineseDate(gap.day)}的销售数据，因此上周该渠道的总额可能偏低。`,
    });
  }

  // Sudden drops. Faire is skipped because shops buy whole cases now and then.
  type Recent = { sku: string; name: string; channel: string; units_now: number; units_before: number };
  const recent = runSql<Recent>(db, "recent_by_product_channel", { today: today });
  const brandChange = sum(brand.slice(-7)) / 7 / (sum(brand.slice(-35, -7)) / 28);
  const stopped = new Set<string>();
  for (const row of recent) {
    if (row.channel === "Faire") {
      continue;
    }
    let daysWithData = 7;
    for (const gap of missing) {
      if (gap.channel === row.channel && daysBetween(gap.day, today) < 7) {
        daysWithData = daysWithData - 1;
      }
    }
    const expected = (row.units_before / 28) * daysWithData * brandChange;
    // 1 in 1,000, because we check about 70 product and channel pairs every day
    if (chanceOfSoFew(row.units_now, expected) < 0.001) {
      stopped.add(row.channel + "|" + row.sku);
      facts.push({
        id: "drop-" + row.sku, priority: "urgent",
        en: `${shortName(row.name)} sold ${row.units_now} units on ${row.channel} in the last 7 days, when about ${Math.round(expected)} were expected. Check if the listing is down.`,
        zh: `${shortName(row.name)} 最近7天在 ${row.channel} 只售出 ${row.units_now} 件，预计约 ${Math.round(expected)} 件。请检查商品页面是否已下架。`,
      });
    }
  }

  const running = new Map<string, StockAdvice>();
  for (const item of stock) {
    if (item.status === "too_late" && item.runsOutOn !== null) {
      running.set(item.sku, item);
      facts.push({
        id: "stock-" + item.sku, priority: "urgent",
        en: `${shortName(item.name)} has ${item.onHand} units left and should run out around ${shortDate(item.runsOutOn)}. A new order takes ${settings.leadTimeDays} days, so expect about ${item.daysWithoutStock} days without stock. Suggested order: ${item.orderQuantity} units.`,
        zh: `${shortName(item.name)} 剩余 ${item.onHand} 件，预计${chineseDate(item.runsOutOn)}左右售罄。新订单需要 ${settings.leadTimeDays} 天到货，预计缺货约 ${item.daysWithoutStock} 天。建议订购 ${item.orderQuantity} 件。`,
      });
    } else if (item.status === "order_now") {
      facts.push({
        id: "stock-" + item.sku, priority: "watch",
        en: `Order ${item.orderQuantity} units of ${shortName(item.name)} now to stay in stock. It has ${item.onHand} units left.`,
        zh: `请现在订购 ${item.orderQuantity} 件 ${shortName(item.name)}，以免缺货。目前剩余 ${item.onHand} 件。`,
      });
    } else if (item.status === "too_much") {
      facts.push({
        id: "stock-" + item.sku, priority: "info",
        en: `${shortName(item.name)} has ${item.onHand} units, more than ${settings.overstockDays} days of sales. Do not reorder.`,
        zh: `${shortName(item.name)} 有 ${item.onHand} 件库存，超过 ${settings.overstockDays} 天的销量。请勿补货。`,
      });
    }
  }

  for (const ad of ads) {
    if (stopped.has(ad.channel + "|" + ad.sku)) {
      facts.push({
        id: "ad-" + ad.sku + "-" + ad.channel.replace(" ", "-"), priority: "urgent",
        en: `${ad.channel} ads for ${shortName(ad.name)} are still running even though its sales have almost stopped. They cost ${money(ad.spend)} in the last ${settings.adWindowDays} days.`,
        zh: `${shortName(ad.name)} 在 ${ad.channel} 几乎停止出单，但广告仍在投放，最近${settings.adWindowDays}天花费 ${money(ad.spend)}。`,
      });
    } else if (ad.losing && ad.acos !== null) {
      facts.push({
        id: "ad-" + ad.sku + "-" + ad.channel.replace(" ", "-"), priority: "watch",
        en: `${ad.channel} ads for ${shortName(ad.name)} lost ${money(-ad.profit)} in the last ${settings.adWindowDays} days. Ads cost ${percent(ad.acos)} of ad sales, and break-even is ${percent(ad.breakEvenAcos)}.`,
        zh: `${shortName(ad.name)} 的 ${ad.channel} 广告最近${settings.adWindowDays}天亏损 ${money(-ad.profit)}。广告费占广告销售额的 ${percent(ad.acos)}，盈亏平衡点为 ${percent(ad.breakEvenAcos)}。`,
      });
    } else if (running.has(ad.sku)) {
      facts.push({
        id: "ad-" + ad.sku + "-" + ad.channel.replace(" ", "-"), priority: "watch",
        en: `${ad.channel} ads for ${shortName(ad.name)} spent ${money(ad.spend)} in the last ${settings.adWindowDays} days while it is about to run out. Consider pausing them.`,
        zh: `${shortName(ad.name)} 即将售罄，但 ${ad.channel} 广告最近${settings.adWindowDays}天仍花费 ${money(ad.spend)}。建议考虑暂停。`,
      });
    }
  }

  if (problems.length > 0) {
    facts.push({
      id: "bad-rows", priority: "info",
      en: `${problems.length} rows in the sales files were skipped because they had errors.`,
      zh: `销售文件中有 ${problems.length} 行数据因错误被跳过。`,
    });
  }

  const priorities: Priority[] = ["urgent", "watch", "info"];
  facts.sort((a, b) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority));

  return {
    today: today, firstDay: firstDay, stock: stock, ads: ads, facts: facts, channels: channels,
    weekly: runSql<WeeklySale>(db, "weekly_sales", { today: today, weeks: 26 }),
    ranks: runSql<ProductRank>(db, "product_rank", { today: today }),
    problems: problems, forecastTest: forecastTest, dailyUnits: dailyUnits, dailyForecast: dailyForecast, settings: settings,
  };
}
