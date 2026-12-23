// A fake AI is used here, so these tests are free and need no API key.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Fact } from "../src/analyze.ts";
import { checkBrief, writeBrief, type BriefText } from "../src/brief.ts";

const NAMES = ["Salt Cedar Roll-On 6 ml", "Plum Ember Roll-On 6 ml"];
const FACTS: Fact[] = [
  { id: "stock-1", priority: "urgent", en: "Salt Cedar Roll-On 6 ml has 35 units left and should run out around Jan 2.", zh: "Salt Cedar Roll-On 6 ml 剩余 35 件，预计1月2日左右售罄。" },
  { id: "ad-1", priority: "watch", en: "Amazon ads for Plum Ember Roll-On 6 ml spent $1,232.", zh: "Plum Ember Roll-On 6 ml 的 Amazon 广告花费 $1,232。" },
];

function good(): BriefText {
  return {
    headline_en: "Salt Cedar is about to run out.", headline_zh: "Salt Cedar 即将售罄。",
    items: [{ fact_ids: ["stock-1"], en: "Order Salt Cedar Roll-On 6 ml: 35 units left, gone by Jan 2.", zh: "请订购 Salt Cedar Roll-On 6 ml，剩余 35 件，1月2日售罄。" }],
  };
}

test("accepts a correct brief", () => {
  assert.deepEqual(checkBrief(good(), FACTS, NAMES), []);
});

test("catches wrong numbers in either language", () => {
  const english = good();
  english.items[0].en = "Only 53 units left.";
  assert.match(checkBrief(english, FACTS, NAMES)[0], /number 53/);
  const chinese = good();
  chinese.items[0].zh = "剩余 53 件。";
  assert.match(checkBrief(chinese, FACTS, NAMES)[0], /number 53/);
});

test("catches a number that belongs to a different fact", () => {
  const brief = good();
  brief.items[0].en = "Salt Cedar Roll-On 6 ml lost $1,232.";
  assert.match(checkBrief(brief, FACTS, NAMES)[0], /number 1232/);
});

test("catches number words, wrong months, wrong products and wrong channels", () => {
  const brief = good();
  brief.items[0].en = "Half of the Plum Ember Roll-On 6 ml on Shopify is gone by Feb 2.";
  const problems = checkBrief(brief, FACTS, NAMES).join(" ");
  assert.match(problems, /"Half"/);
  assert.match(problems, /Feb 2/);
  assert.match(problems, /mentions Plum Ember/);
  assert.match(problems, /mentions Shopify/);
});

test("catches a missing urgent fact and an invented fact", () => {
  const brief = good();
  brief.items[0].fact_ids = ["ad-1", "made-up"];
  const problems = checkBrief(brief, FACTS, NAMES).join(" ");
  assert.match(problems, /no fact called made-up/);
  assert.match(problems, /urgent fact stock-1 is missing/);
});

test("tells the AI what was wrong and accepts a fixed second draft", async () => {
  const bad = good();
  bad.items[0].en = "Only 99 units left.";
  const drafts = [bad, good()];
  const questions: string[] = [];
  const brief = await writeBrief(FACTS, NAMES, async (_instructions, question) => {
    questions.push(question);
    return drafts.shift();
  }, "fake");
  assert.equal(brief.writtenBy, "fake");
  assert.equal(brief.attempts, 2);
  assert.match(questions[1], /number 99/);
  // The brief skipped the ad fact, so it must be listed as left out.
  assert.equal(brief.leftOut.length, 1);
  assert.equal(brief.leftOut[0].id, "ad-1");
});

test("uses the template after two bad drafts or a failed call", async () => {
  const bad = good();
  bad.items[0].en = "Only 99 units left.";
  const twice = await writeBrief(FACTS, NAMES, async () => bad, "fake");
  assert.equal(twice.writtenBy, "template");
  assert.equal(twice.attempts, 2);
  const failed = await writeBrief(FACTS, NAMES, async () => { throw new Error("no internet"); }, "fake");
  assert.equal(failed.writtenBy, "template");
  assert.match(failed.rejected[0], /no internet/);
});
