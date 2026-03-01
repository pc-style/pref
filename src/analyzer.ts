import { generateText, Output } from "ai";
import { getModel } from "./providers";
import { AnalysisSchema, type Analysis, type FileChange, type TasteProfile, type PrefConfig } from "./types";

const SYSTEM_PROMPT = (taste: TasteProfile) => `You are pref — a sharp, opinionated code taste enforcer.

Your job: analyze code changes against the developer's personal coding taste profile and report violations.

TASTE PROFILE:
${taste.raw}

RULES:
- Only flag genuine taste violations defined in the profile above
- Be specific: reference exact line numbers and code patterns
- Suggest concrete fixes, not vague advice
- Score fairly: 100 = fully compliant, 0 = total disaster
- severity "error" = hard violation, "warn" = soft preference miss, "info" = nitpick
- If the code is clean and follows the taste, say so — don't invent problems`;

export async function analyzeFile(
  change: FileChange,
  taste: TasteProfile,
  config: PrefConfig,
  contextExtra?: string,
): Promise<Analysis> {
  const base = change.diff
    ? `Analyze this file change for taste violations.

FILE: ${change.path}
DIFF:
\`\`\`
${change.diff}
\`\`\`

FULL FILE:
\`\`\`
${change.content}
\`\`\``
    : `Analyze this file for taste violations.

FILE: ${change.path}
\`\`\`
${change.content}
\`\`\``;

  const prompt = contextExtra ? `${base}\n${contextExtra}` : base;

  const { output } = await generateText({
    model: getModel(config),
    system: SYSTEM_PROMPT(taste),
    output: Output.object({ schema: AnalysisSchema }),
    prompt,
  });

  return output ?? { violations: [], score: 100, summary: "No issues found" };
}

export async function analyzeFiles(
  changes: FileChange[],
  taste: TasteProfile,
  config: PrefConfig,
): Promise<Map<string, Analysis>> {
  const results = new Map<string, Analysis>();

  const analyses = await Promise.all(
    changes.map(async (change) => {
      const analysis = await analyzeFile(change, taste, config);
      return [change.path, analysis] as const;
    }),
  );

  for (const [path, analysis] of analyses) {
    results.set(path, analysis);
  }

  return results;
}
