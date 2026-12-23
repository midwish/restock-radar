// Draws the dashboard. All text goes in with textContent, never as HTML.

const CHANNELS = ["Amazon", "TikTok Shop", "Faire", "Shopify"];
const COLORS = { "Amazon": "var(--s1)", "TikTok Shop": "var(--s2)", "Faire": "var(--s3)", "Shopify": "var(--s4)" };
const STATUS = {
  too_late: ["bad", "Will run out"], order_now: ["warn", "Order now"], ok: ["good", "OK"], too_much: ["", "Too much stock"],
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

let data = null;
let language = "en";
let showAll = false;

const byId = (id) => document.getElementById(id);
const money = (value) => (value < 0 ? "-" : "") + "$" + Math.abs(Math.round(value)).toLocaleString("en-US");
const percent = (value) => Math.round(value * 100) + "%";
const shortName = (name) => name.replace("Tidewick ", "");

function shortDate(date) {
  return MONTHS[Number(date.slice(5, 7)) - 1] + " " + Number(date.slice(8, 10));
}

function addDays(date, days) {
  return new Date(Date.parse(date + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
}

function make(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function makeSvg(tag, attributes, text) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const name of Object.keys(attributes)) element.setAttribute(name, attributes[name]);
  if (text !== undefined) element.textContent = text;
  return element;
}

// columns: list of [title, is it a number?]. Cells are text or an element.
function fillTable(id, columns, rows) {
  const table = byId(id);
  table.replaceChildren();
  const head = make("tr");
  for (const [title, isNumber] of columns) head.append(make("th", title, isNumber ? "number" : ""));
  const thead = make("thead");
  thead.append(head);
  const tbody = make("tbody");
  for (const row of rows) {
    const line = make("tr");
    for (let i = 0; i < row.length; i++) {
      const cell = make("td", undefined, columns[i][1] ? "number" : "");
      cell.append(row[i]);
      line.append(cell);
    }
    tbody.append(line);
  }
  table.append(thead, tbody);
}

function statusCell(kind, label) {
  const cell = make("span", undefined, "status");
  cell.append(make("span", undefined, "dot " + kind), label);
  return cell;
}

// ------------------------------------------------------------- tooltip

function showTooltip(event, title, lines) {
  const box = byId("tooltip");
  box.replaceChildren(make("div", title));
  for (const [value, label, color] of lines) {
    const line = make("div");
    const key = make("i");
    key.style.setProperty("--key", color);
    line.append(key, make("b", value), " " + label);
    box.append(line);
  }
  box.hidden = false;
  const left = Math.min(event.clientX + 14, window.innerWidth - box.offsetWidth - 8);
  box.style.left = Math.max(8, left) + "px";
  box.style.top = Math.max(8, event.clientY - box.offsetHeight - 12) + "px";
}

function hideTooltip() {
  byId("tooltip").hidden = true;
}

// -------------------------------------------------------------- charts

// Rounds the top of the axis up to a tidy number.
function niceTop(value) {
  const size = Math.pow(10, Math.floor(Math.log10(Math.max(value, 1))));
  for (const step of [1, 2, 4, 5, 8, 10]) {
    if (step * size >= value) return step * size;
  }
  return 10 * size;
}

function startChart(id, label, top, format) {
  const box = byId(id);
  const width = Math.max(320, box.clientWidth);
  const area = { width: width, height: 260, left: 50, right: 14, top: 22, bottom: 28 };
  const svg = makeSvg("svg", { viewBox: `0 0 ${area.width} ${area.height}`, role: "img", "aria-label": label });
  const y = (value) => area.height - area.bottom - (value / top) * (area.height - area.top - area.bottom);
  for (let i = 0; i <= 4; i++) {
    const value = (top / 4) * i;
    svg.append(makeSvg("line", { class: "grid", x1: area.left, x2: area.width - area.right, y1: y(value), y2: y(value) }));
    svg.append(makeSvg("text", { x: area.left - 8, y: y(value) + 4, "text-anchor": "end" }, format(value)));
  }
  box.replaceChildren(svg);
  return { svg, area, y };
}

function drawForecast() {
  const item = data.series.find((row) => row.sku === byId("product").value);
  const all = item.past.concat(item.future);
  const { svg, area, y } = startChart("forecast-chart", "Units sold per week for " + item.name + ", with a 6 week forecast",
    niceTop(Math.max(...all) * 1.08), (value) => Math.round(value).toLocaleString("en-US"));
  const step = (area.width - area.left - area.right) / (all.length - 1);
  const x = (index) => area.left + index * step;
  const week = (index) => addDays(data.chartStart, index * 7);

  let lastMonth = "";
  let lastX = -100;
  for (let i = 0; i < all.length; i++) {
    const month = MONTHS[Number(week(i).slice(5, 7)) - 1];
    if (month !== lastMonth && x(i) - lastX > 44 && x(i) < area.width - 24) {
      svg.append(makeSvg("text", { x: x(i), y: area.height - 8 }, month));
      lastX = x(i);
    }
    lastMonth = month;
  }
  let past = "";
  let future = "";
  for (let i = 0; i < all.length; i++) {
    const point = x(i).toFixed(1) + "," + y(all[i]).toFixed(1) + " ";
    if (i < item.past.length) past = past + point;
    if (i >= item.past.length - 1) future = future + point;
  }
  const line = { fill: "none", stroke: "var(--s1)", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" };
  svg.append(makeSvg("polyline", { ...line, points: past }));
  svg.append(makeSvg("polyline", { ...line, points: future, "stroke-dasharray": "2 5" }));
  const middle = x(item.past.length + item.future.length / 2 - 0.5);
  svg.append(makeSvg("text", { class: "label", x: middle, y: 14, "text-anchor": "middle" }, "Forecast"));

  const cross = makeSvg("line", { class: "cross", y1: area.top, y2: area.height - area.bottom, visibility: "hidden" });
  const dot = makeSvg("circle", { r: 4.5, fill: "var(--s1)", stroke: "var(--surface)", "stroke-width": 2, visibility: "hidden" });
  svg.append(cross, dot);
  svg.addEventListener("pointermove", (event) => {
    const box = svg.getBoundingClientRect();
    const position = ((event.clientX - box.left) / box.width) * area.width;
    const index = Math.max(0, Math.min(all.length - 1, Math.round((position - area.left) / step)));
    cross.setAttribute("x1", x(index));
    cross.setAttribute("x2", x(index));
    dot.setAttribute("cx", x(index));
    dot.setAttribute("cy", y(all[index]));
    cross.setAttribute("visibility", "visible");
    dot.setAttribute("visibility", "visible");
    showTooltip(event, "Week of " + shortDate(week(index)),
      [[all[index].toLocaleString("en-US"), index < item.past.length ? "units sold" : "units expected", "var(--s1)"]]);
  });
  svg.addEventListener("pointerleave", () => {
    cross.setAttribute("visibility", "hidden");
    dot.setAttribute("visibility", "hidden");
    hideTooltip();
  });

  let expected = 0;
  for (const value of item.future) expected = expected + value;
  byId("forecast-note").textContent = "Expected in the next 6 weeks: " + expected.toLocaleString("en-US")
    + " units. Method: " + data.forecastTest.best.toLowerCase() + ".";
}

function drawRevenue() {
  const weeks = [];
  for (const row of data.weekly) {
    let week = weeks.find((entry) => entry.week === row.week);
    if (!week) {
      week = { week: row.week, total: 0 };
      weeks.push(week);
    }
    week[row.channel] = row.revenue;
    week.total = week.total + row.revenue;
  }
  let highest = 0;
  for (const week of weeks) highest = Math.max(highest, week.total);

  const { svg, area, y } = startChart("revenue-chart", "Revenue per week by channel, last 26 weeks", niceTop(highest),
    (value) => "$" + (value >= 1000 ? value / 1000 + "K" : value));
  const band = (area.width - area.left - area.right) / weeks.length;
  const barWidth = Math.min(24, band * 0.7);
  let lastLabel = -100;
  for (let i = 0; i < weeks.length; i++) {
    const center = area.left + band * (i + 0.5);
    const group = makeSvg("g", {});
    let bottom = 0;
    for (const channel of CHANNELS) {
      const value = weeks[i][channel] ?? 0;
      const topY = y(bottom + value);
      const height = Math.max(0, y(bottom) - topY - 2); // 2px gap between parts
      group.append(makeSvg("rect", { x: center - barWidth / 2, y: topY, width: barWidth, height: height, fill: COLORS[channel] }));
      bottom = bottom + value;
    }
    group.append(makeSvg("rect", { x: center - band / 2, y: area.top, width: band, height: area.height - area.top - area.bottom, fill: "transparent" }));
    group.addEventListener("pointermove", (event) => {
      const lines = [];
      for (const channel of [...CHANNELS].reverse()) lines.push([money(weeks[i][channel] ?? 0), channel, COLORS[channel]]);
      showTooltip(event, "Week of " + shortDate(weeks[i].week) + ": " + money(weeks[i].total), lines);
    });
    group.addEventListener("pointerleave", hideTooltip);
    svg.append(group);
    if (center - lastLabel > 62 && center < area.width - 26) {
      svg.append(makeSvg("text", { x: center, y: area.height - 8, "text-anchor": "middle" }, shortDate(weeks[i].week)));
      lastLabel = center;
    }
  }

  const legend = byId("channel-legend");
  legend.replaceChildren();
  for (const channel of CHANNELS) {
    const entry = make("span", channel);
    entry.style.setProperty("--key", COLORS[channel]);
    legend.append(entry);
  }
  const rows = [];
  for (const week of [...weeks].reverse()) {
    const row = [shortDate(week.week)];
    for (const channel of CHANNELS) row.push(money(week[channel] ?? 0));
    row.push(money(week.total));
    rows.push(row);
  }
  fillTable("revenue-table", [["Week of", false], ["Amazon", true], ["TikTok Shop", true], ["Faire", true], ["Shopify", true], ["Total", true]], rows);
}

// ------------------------------------------------------------ sections

function drawBrief() {
  const chinese = language === "zh";
  const section = document.querySelector(".brief");
  section.lang = chinese ? "zh-CN" : "en";
  byId("headline").textContent = chinese ? data.brief.headline_zh : data.brief.headline_en;
  byId("language").textContent = chinese ? "English" : "中文";
  byId("language").lang = chinese ? "en" : "zh-CN";
  const list = byId("brief-items");
  list.replaceChildren();
  for (const item of data.brief.items) list.append(make("li", chinese ? item.zh : item.en));
  const leftOut = byId("left-out");
  leftOut.hidden = data.brief.leftOut.length === 0;
  leftOut.querySelector("h3").textContent = chinese ? "其他需要留意的事项" : "Also worth a look";
  leftOut.querySelector("ul").replaceChildren();
  for (const fact of data.brief.leftOut) leftOut.querySelector("ul").append(make("li", chinese ? fact.zh : fact.en));
  let note = "Written from a template. Add an API key to .env to have AI write it.";
  if (data.brief.writtenBy !== "template") {
    note = "Written by AI (" + data.brief.writtenBy + "). Its numbers, dates and product names were checked against the data.";
  } else if (data.brief.attempts > 0) {
    note = "Written from a template, because the AI draft did not pass the fact check or the AI call failed.";
  }
  byId("written-by").textContent = note;
}

function drawTiles() {
  let now = 0;
  let before = 0;
  for (const channel of data.channels) {
    now = now + channel.revenue_now;
    before = before + channel.revenue_before;
  }
  let toOrder = 0;
  let orderCost = 0;
  for (const item of data.stock) {
    if (item.orderQuantity > 0) {
      toOrder = toOrder + 1;
      orderCost = orderCost + item.orderCost;
    }
  }
  let adLoss = 0;
  for (const ad of data.ads) {
    if (ad.losing) adLoss = adLoss - ad.profit;
  }
  const change = (now - before) / before;
  const tiles = [
    ["Sales, last 7 days", money(now), (change >= 0 ? "Up " : "Down ") + percent(Math.abs(change)) + " from the week before"],
    ["Urgent items", String(data.urgent), "See the brief above"],
    ["Products to reorder", String(toOrder), money(orderCost) + " at cost"],
    ["Lost on ads", money(adLoss), "In the last " + data.settings.adWindowDays + " days"],
  ];
  const box = byId("tiles");
  box.replaceChildren();
  for (const [label, value, extra] of tiles) {
    const tile = make("div");
    const number = make("dd", value);
    tile.append(make("dt", label), number, make("dd", extra, "extra"));
    box.append(tile);
  }
}

function drawStock() {
  const approved = new Map();
  for (const order of data.orders) approved.set(order.sku, order.quantity);
  const rows = [];
  for (const item of data.stock) {
    if (!showAll && item.orderQuantity === 0) continue;
    const [kind, label] = STATUS[item.status];
    let action = "";
    if (approved.has(item.sku)) {
      action = "Approved: " + approved.get(item.sku);
    } else if (item.orderQuantity > 0) {
      action = make("button", "Approve " + item.orderQuantity, "primary");
      action.addEventListener("click", () => approve(item.sku));
    }
    let left = item.onHand.toLocaleString("en-US");
    if (item.inbound > 0) left = left + " (+" + item.inbound + " coming)";
    rows.push([shortName(item.name), statusCell(kind, label), left,
      item.runsOutOn === null ? "-" : shortDate(item.runsOutOn), item.forecastUnits.toLocaleString("en-US"),
      String(item.safetyStock), item.orderQuantity === 0 ? "-" : String(item.orderQuantity), action]);
  }
  fillTable("stock", [["Product", false], ["Status", false], ["In stock", true], ["Runs out", true],
    ["Next 6 weeks", true], ["Safety stock", true], ["Order", true], ["", true]], rows);
  byId("show-all").textContent = showAll ? "Show only products to reorder" : "Show all products";
  byId("download").hidden = data.orders.length === 0;
}

function drawTables() {
  byId("ad-days").textContent = data.settings.adWindowDays;
  const ads = [];
  for (const ad of data.ads) {
    let status = statusCell("good", "Making money");
    if (ad.losing) status = statusCell("bad", "Losing money");
    else if (ad.profit < 0) status = statusCell("", "Losing, but tiny spend");
    ads.push([shortName(ad.name), ad.channel, status, money(ad.spend), money(ad.adSales),
      ad.acos === null ? "-" : percent(ad.acos), percent(ad.breakEvenAcos), money(ad.profit)]);
  }
  fillTable("ads", [["Product", false], ["Channel", false], ["Status", false], ["Spend", true], ["Ad sales", true],
    ["Ad cost share", true], ["Break-even", true], ["Profit after ads", true]], ads);

  const methods = [];
  for (const score of data.forecastTest.scores) {
    const used = score.method === data.forecastTest.best ? " (used)" : "";
    methods.push([score.method + used, percent(score.error), percent(score.olderError), percent(score.newestError)]);
  }
  fillTable("methods", [["Method", false], ["All periods", true], ["Older periods", true], ["Newest 3", true]], methods);

  const ranks = [];
  for (const rank of data.ranks.slice(0, 10)) {
    ranks.push([String(rank.place), shortName(rank.name), String(rank.units), String(rank.units_before), String(rank.place_before ?? "-")]);
  }
  fillTable("ranks", [["Place", true], ["Product", false], ["Units", true], ["28 days before", true], ["Place before", true]], ranks);

  byId("problem-count").textContent = data.problems.length;
  const problems = [];
  for (const problem of data.problems) problems.push([problem.file, String(problem.line), problem.problem, problem.detail]);
  fillTable("problems", [["File", false], ["Line", true], ["Problem", false], ["Row", false]], problems);
}

// -------------------------------------------------------------- actions

async function askServer(path, body) {
  const options = body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  const response = await fetch(path, options);
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

async function refresh() {
  data = await askServer("/api/report");
  byId("main").hidden = false;
  byId("date").textContent = "Report for " + shortDate(data.today) + ", " + data.today.slice(0, 4);
  const select = byId("product");
  const chosen = select.value;
  select.replaceChildren();
  for (const item of data.series) {
    const option = make("option", shortName(item.name));
    option.value = item.sku;
    select.append(option);
  }
  select.value = chosen;
  drawBrief();
  drawTiles();
  drawStock();
  drawTables();
  drawForecast();
  drawRevenue();
}

async function attempt(message, work) {
  byId("message").textContent = message;
  try {
    await work();
    byId("message").textContent = "";
  } catch (error) {
    byId("message").textContent = "Something went wrong: " + error.message;
  }
}

function approve(sku) {
  attempt("", async () => {
    await askServer("/api/orders", { sku: sku });
    await refresh();
  });
}

byId("run").addEventListener("click", async () => {
  byId("run").disabled = true;
  await attempt("Running the report...", async () => {
    await askServer("/api/run", {});
    await refresh();
  });
  byId("run").disabled = false;
});
byId("language").addEventListener("click", () => {
  language = language === "en" ? "zh" : "en";
  drawBrief();
});
byId("show-all").addEventListener("click", () => {
  showAll = !showAll;
  drawStock();
});
byId("product").addEventListener("change", drawForecast);
window.addEventListener("resize", () => {
  if (data !== null) {
    drawForecast();
    drawRevenue();
  }
});
attempt("Loading...", refresh);
