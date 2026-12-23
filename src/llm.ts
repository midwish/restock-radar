// One function that works with Anthropic or OpenAI, so the brief does not care which.

import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

export type Provider = "anthropic" | "openai";
export type AskAi = (instructions: string, question: string, schema: Record<string, unknown>) => Promise<unknown>;

// Returns null if no key is set. Then the report uses the plain template.
export function chooseProvider(): Provider | null {
  const wanted = process.env.AI_PROVIDER || "anthropic";
  if (wanted === "anthropic" && process.env.ANTHROPIC_API_KEY) {
    if (!process.env.ANTHROPIC_MODEL) {
      throw new Error("Set ANTHROPIC_MODEL in .env to a model from your Anthropic account.");
    }
    return "anthropic";
  }
  if (wanted === "openai" && process.env.OPENAI_API_KEY) {
    if (!process.env.OPENAI_MODEL) {
      throw new Error("Set OPENAI_MODEL in .env to a model from your OpenAI account.");
    }
    return "openai";
  }
  if (wanted !== "anthropic" && wanted !== "openai") {
    throw new Error("AI_PROVIDER must be anthropic or openai.");
  }
  return null;
}

async function askAnthropic(instructions: string, question: string, schema: Record<string, unknown>): Promise<unknown> {
  const client = new Anthropic();
  const response = await client.messages.create({
    model: process.env.ANTHROPIC_MODEL!,
    max_tokens: 12000, // the model may think before it writes, and that counts too
    system: instructions,
    messages: [{ role: "user", content: question }],
    output_config: { format: { type: "json_schema", schema: schema } },
  });
  if (response.stop_reason !== "end_turn") {
    throw new Error("The AI stopped early: " + response.stop_reason);
  }
  let text = "";
  for (const block of response.content) {
    if (block.type === "text") {
      text = text + block.text;
    }
  }
  return JSON.parse(text);
}

async function askOpenAi(instructions: string, question: string, schema: Record<string, unknown>): Promise<unknown> {
  const client = new OpenAI();
  const response = await client.responses.create({
    model: process.env.OPENAI_MODEL!,
    instructions: instructions,
    input: question,
    text: { format: { type: "json_schema", name: "brief", strict: true, schema: schema } },
  });
  if (response.status !== "completed") {
    throw new Error("OpenAI stopped early: " + response.status);
  }
  return JSON.parse(response.output_text);
}

export function getAskAi(provider: Provider): AskAi {
  return provider === "anthropic" ? askAnthropic : askOpenAi;
}
