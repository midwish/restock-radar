// Runs everything once: load files, analyze, write the brief, save the report.
//   npm run report

import { pathToFileURL } from "node:url";
import { buildReport, shortName, type Report } from "./analyze.ts";
import { writeBrief, type Brief } from "./brief.ts";
import { shortDate } from "./dates.ts";
import { openDb, ROOT } from "./db.ts";
import { loadAll } from "./load.ts";
import { chooseProvider, getAskAi } from "./llm.ts";

export type SavedReport = { report: Report; brief: Brief };

export function loadEnv() {
  try {
    process.loadEnvFile(ROOT + ".env");
  } catch {
    // No .env file. The report still works without AI.
  }
}

export async function runReport(): Promise<SavedReport> {
  const db = openDb();
  try {
    loadAll(db);
    const report = buildReport(db);
    const names: string[] = [];
    for (const item of report.stock) {
      names.push(shortName(item.name));
    }
    const provider = chooseProvider();
    const askAi = provider === null ? null : getAskAi(provider);
    const brief = await writeBrief(report.facts, names, askAi, provider ?? "template");
    const saved = { report: report, brief: brief };
    db.prepare("INSERT OR REPLACE INTO reports VALUES (?, ?, ?)")
      .run(report.today, JSON.stringify(saved), new Date().toISOString());
    return saved;
  } finally {
    db.close();
  }
}

export function countUrgent(report: Report): number {
  let urgent = 0;
  for (const fact of report.facts) {
    if (fact.priority === "urgent") {
      urgent = urgent + 1;
    }
  }
  return urgent;
}

// The email that the n8n workflow sends
export function makeEmail(saved: SavedReport): { urgentCount: number; subject: string; text: string } {
  const urgentCount = countUrgent(saved.report);
  let text = saved.brief.headline_en + "\n\n";
  for (const item of saved.brief.items) {
    text = text + "- " + item.en + "\n";
  }
  if (saved.brief.leftOut.length > 0) {
    text = text + "\nAlso worth a look:\n";
    for (const fact of saved.brief.leftOut) {
      text = text + "- " + fact.en + "\n";
    }
  }
  text = text + "\n" + saved.brief.headline_zh + "\n\n";
  for (const item of saved.brief.items) {
    text = text + "- " + item.zh + "\n";
  }
  if (saved.brief.leftOut.length > 0) {
    text = text + "\n其他需要留意的事项：\n";
    for (const fact of saved.brief.leftOut) {
      text = text + "- " + fact.zh + "\n";
    }
  }
  return {
    urgentCount: urgentCount,
    subject: `Morning brief, ${shortDate(saved.report.today)}: ${urgentCount} urgent`,
    text: text,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadEnv();
  const saved = await runReport();
  const email = makeEmail(saved);
  console.log(email.subject + "\n\n" + email.text);
  console.log("Written by: " + saved.brief.writtenBy);
  for (const reason of saved.brief.rejected) {
    console.log("Rejected: " + reason);
  }
}
