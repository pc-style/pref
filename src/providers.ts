import { createProviderRegistry } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { openai } from "@ai-sdk/openai";
import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import { mistral } from "@ai-sdk/mistral";
import type { PrefConfig } from "./types";

const registry = createProviderRegistry({
  anthropic,
  openai,
  google,
  groq,
  mistral,
});

const DEFAULT_MODELS: Record<string, string> = {
  anthropic: "claude-sonnet-4-20250514",
  openai: "gpt-4o",
  google: "gemini-2.5-pro",
  groq: "llama-3.3-70b-versatile",
  mistral: "mistral-large-latest",
};

export function getModel(config: PrefConfig) {
  const provider = config.provider;
  const model = config.model ?? DEFAULT_MODELS[provider] ?? DEFAULT_MODELS.anthropic;
  return registry.languageModel(`${provider}:${model}` as any);
}

export function listProviders(): string[] {
  return Object.keys(DEFAULT_MODELS);
}

export { DEFAULT_MODELS };
