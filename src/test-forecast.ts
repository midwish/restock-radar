// Shows how far off each forecasting method was in the past.
//   npm run test-forecast

import { buildReport } from "./analyze.ts";
import { openDb } from "./db.ts";
import { loadAll } from "./load.ts";

const db = openDb();
loadAll(db);
const report = buildReport(db);
const days = report.settings.leadTimeDays + report.settings.coverDays;
console.log(`Average miss when predicting ${days} days of sales per product:\n`);
console.log("Method".padEnd(22) + "All".padStart(8) + "Older".padStart(8) + "Newest 3".padStart(10));
for (const score of report.forecastTest.scores) {
  const used = score.method === report.forecastTest.best ? "  <- used" : "";
  console.log(score.method.padEnd(22) + (score.error * 100).toFixed(0).padStart(7) + "%"
    + (score.olderError * 100).toFixed(0).padStart(7) + "%" + (score.newestError * 100).toFixed(0).padStart(9) + "%" + used);
}
db.close();
