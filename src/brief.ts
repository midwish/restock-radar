// Writes the morning brief. The AI may only rewrite and combine facts that the
// code worked out. checkBrief compares its text with those facts. If a draft
// fails twice, we use a plain template, so a wrong number never goes out.

import type { Fact } from "./analyze.ts";
import type { AskAi } from "./llm.ts";

export type BriefItem = { fact_ids: string[]; en: string; zh: string };
export type BriefText = { headline_en: string; headline_zh: string; items: BriefItem[] };
export type Brief = BriefText & { writtenBy: string; attempts: number; rejected: string[]; leftOut: Fact[] };

const MAX_ITEMS = 7;

const SCHEMA = {
  type: "object",
  properties: {
    headline_en: { type: "string" },
    headline_zh: { type: "string" },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          fact_ids: { type: "array", items: { type: "string" } },
          en: { type: "string" },
          zh: { type: "string" },
        },
        required: ["fact_ids", "en", "zh"],
        additionalProperties: false,
      },
    },
  },
  required: ["headline_en", "headline_zh", "items"],
  additionalProperties: false,
};

const INSTRUCTIONS = `You write the morning brief for the owner of a small fragrance brand. She has two minutes.
You get a list of facts. Each has an id, a priority, and the same sentence in English and Simplified Chinese.

Rules:
- Cover every fact with priority "urgent". Then add the most useful "watch" facts. Use at most ${MAX_ITEMS} items.
- Combine facts about the same product into one item, and say what to do first. For example, a product that is running out and still has ads.
- Put the most costly or time-sensitive item first.
- List the id of every fact you used in fact_ids.
- Only use numbers, dates, product names and channels that are in the facts you list for that item. Do not add, round, or calculate numbers.
- Write numbers as digits, never as words.
- Each item is 1 or 2 short sentences. The English and the Chinese must say the same thing. Keep product names in English.
- Keep suggestions as suggestions. If a fact says "consider", do not turn it into an order.
- The headline is one short sentence about what matters most today. Do not count anything in it: write "Some products" or name the product, not "Two products".`;

// ---------------------------------------------------------------- checking

function numbersIn(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    found.push(String(Number(match[0].replaceAll(",", ""))));
  }
  return found;
}

const NUMBER_WORDS = /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|half|double|twice|triple)\b/i;
const MONTH_WORDS = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d/g;
const CHANNELS = ["Amazon", "TikTok Shop", "Faire", "Shopify"];

function checkText(text: string, source: string, label: string, productNames: string[]): string[] {
  const problems: string[] = [];
  const allowed = numbersIn(source);
  for (const number of numbersIn(text)) {
    if (!allowed.includes(number)) {
      problems.push(`${label}: the number ${number} is not in the facts it lists.`);
    }
  }
  const word = text.match(NUMBER_WORDS);
  if (word) {
    problems.push(`${label}: write "${word[0]}" as digits, or leave it out.`);
  }
  for (const match of text.matchAll(MONTH_WORDS)) {
    if (!source.includes(match[1] + " ")) {
      problems.push(`${label}: the month in "${match[0]}" is not in the facts it lists.`);
    }
  }
  for (const name of [...CHANNELS, ...productNames]) {
    if (text.includes(name) && !source.includes(name)) {
      problems.push(`${label}: it mentions ${name}, but the facts it lists do not.`);
    }
  }
  return problems;
}

export function checkBrief(brief: BriefText, facts: Fact[], productNames: string[]): string[] {
  const problems: string[] = [];
  const byId = new Map<string, Fact>();
  let allFacts = "";
  for (const fact of facts) {
    byId.set(fact.id, fact);
    allFacts = allFacts + fact.en + " " + fact.zh + " ";
  }

  if (brief.items.length === 0 || brief.items.length > MAX_ITEMS) {
    problems.push(`Use between 1 and ${MAX_ITEMS} items.`);
  }
  problems.push(...checkText(brief.headline_en, allFacts, "English headline", productNames));
  problems.push(...checkText(brief.headline_zh, allFacts, "Chinese headline", productNames));

  const used = new Set<string>();
  for (let i = 0; i < brief.items.length; i++) {
    const item = brief.items[i];
    let source = "";
    for (const id of item.fact_ids) {
      const fact = byId.get(id);
      if (fact === undefined) {
        problems.push(`Item ${i + 1}: there is no fact called ${id}.`);
      } else {
        used.add(id);
        source = source + fact.en + " " + fact.zh + " ";
      }
    }
    if (item.en.trim() === "" || item.zh.trim() === "") {
      problems.push(`Item ${i + 1}: the English or Chinese text is empty.`);
    }
    if (!/[\u4e00-\u9fff]/.test(item.zh)) {
      problems.push(`Item ${i + 1}: the Chinese text is not in Chinese.`);
    }
    problems.push(...checkText(item.en, source, `Item ${i + 1} English`, productNames));
    problems.push(...checkText(item.zh, source, `Item ${i + 1} Chinese`, productNames));
  }
  for (const fact of facts) {
    if (fact.priority === "urgent" && !used.has(fact.id)) {
      problems.push(`The urgent fact ${fact.id} is missing.`);
    }
  }
  return problems;
}

// The AI picks what matters most, so it skips some facts. Code lists the skipped
// ones under the brief, so nothing disappears without the reader knowing.
export function findLeftOut(brief: BriefText, facts: Fact[]): Fact[] {
  const used = new Set<string>();
  for (const item of brief.items) {
    for (const id of item.fact_ids) {
      used.add(id);
    }
  }
  const leftOut: Fact[] = [];
  for (const fact of facts) {
    if (fact.priority !== "info" && !used.has(fact.id)) {
      leftOut.push(fact);
    }
  }
  return leftOut;
}

// ----------------------------------------------------------------- writing

export function templateBrief(facts: Fact[]): BriefText {
  const items: BriefItem[] = [];
  let urgent = 0;
  for (const fact of facts) {
    if (fact.priority === "urgent") {
      urgent = urgent + 1;
    }
    if (fact.priority !== "info") {
      items.push({ fact_ids: [fact.id], en: fact.en, zh: fact.zh });
    }
  }
  if (urgent === 0) {
    return { headline_en: "Nothing urgent today.", headline_zh: "今天没有紧急事项。", items: items };
  }
  return {
    headline_en: `Urgent items today: ${urgent}.`,
    headline_zh: `今日紧急事项：${urgent} 项。`,
    items: items,
  };
}

export async function writeBrief(
  facts: Fact[], productNames: string[], askAi: AskAi | null, providerName: string,
): Promise<Brief> {
  const rejected: string[] = [];
  let attempts = 0;
  if (askAi !== null) {
    let question = "Facts:\n" + JSON.stringify(facts, null, 1);
    while (attempts < 2) {
      attempts = attempts + 1;
      let draft: BriefText;
      try {
        draft = (await askAi(INSTRUCTIONS, question, SCHEMA)) as BriefText;
      } catch (error) {
        rejected.push("The AI call failed: " + (error as Error).message);
        continue; // one more try, then the template
      }
      const problems = checkBrief(draft, facts, productNames);
      if (problems.length === 0) {
        return {
          ...draft, writtenBy: providerName, attempts: attempts, rejected: rejected, leftOut: findLeftOut(draft, facts),
        };
      }
      rejected.push(...problems);
      question = "Facts:\n" + JSON.stringify(facts, null, 1)
        + "\n\nYour last draft:\n" + JSON.stringify(draft)
        + "\n\nIt was rejected for these reasons. Fix them and write the whole brief again:\n- " + problems.join("\n- ");
    }
  }
  return { ...templateBrief(facts), writtenBy: "template", attempts: attempts, rejected: rejected, leftOut: [] };
}
