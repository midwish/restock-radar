// Asks the AI for the same brief many times and counts how often the check rejects it.
//   npm run test-ai          (10 briefs, costs a little API credit)
//   npm run test-ai -- 3     (3 briefs)

import { mkdirSync, writeFileSync } from "node:fs";
import { buildReport, shortName } from "./analyze.ts";
import { writeBrief, type Brief } from "./brief.ts";
import { openDb, ROOT } from "./db.ts";
import { loadAll } from "./load.ts";
import { chooseProvider, getAskAi } from "./llm.ts";
import { loadEnv } from "./run.ts";

loadEnv();
const provider = chooseProvider();
if (provider === null) {
  console.log("No API key found. Copy .env.example to .env and add your key.");
  process.exit(1);
}
const howMany = Number(process.argv[2] ?? 10);
const db = openDb();
loadAll(db);
const report = buildReport(db);
db.close();
const names: string[] = [];
for (const item of report.stock) {
  names.push(shortName(item.name));
}

const briefs: Brief[] = [];
let firstTry = 0;
let secondTry = 0;
let template = 0;
for (let i = 0; i < howMany; i++) {
  const brief = await writeBrief(report.facts, names, getAskAi(provider), provider);
  briefs.push(brief);
  if (brief.writtenBy === "template") {
    template = template + 1;
  } else if (brief.attempts === 1) {
    firstTry = firstTry + 1;
  } else {
    secondTry = secondTry + 1;
  }
  console.log(`Brief ${i + 1}: ${brief.writtenBy}, attempts: ${brief.attempts}`);
  for (const reason of brief.rejected) {
    console.log("   rejected: " + reason);
  }
}
console.log(`\nPassed on the first try: ${firstTry} of ${howMany}`);
console.log(`Passed on the second try: ${secondTry}`);
console.log(`Fell back to the template: ${template}`);
mkdirSync(ROOT + "out", { recursive: true });
writeFileSync(ROOT + "out/ai-briefs.json", JSON.stringify(briefs, null, 2));
console.log("Saved to out/ai-briefs.json. Read a few to check they make sense.");
