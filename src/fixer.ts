import { generateText, Output } from "ai";
import { createPatch } from "diff";
import { getModel } from "./providers";
import {
  FixPlanSchema,
  type Analysis,
  type FileChange,
  type FixPlan,
  type PrefConfig,
  type TasteProfile,
} from "./types";

const SYSTEM_PROMPT = (taste: TasteProfile, analysis: Analysis) =>
  `You are pref — a code taste fixer.
Given code violations against a taste profile, generate precise patches to fix them.
Each patch must specify the exact original code to find and its replacement.
Only fix taste violations — do not change functionality.

TASTE PROFILE:
${taste.raw}

VIOLATIONS FOUND:
${analysis.violations.map((v) => `- [${v.severity}] line ${v.line}: ${v.rule} — ${v.message} (suggestion: ${v.suggestion})`).join("\n")}`;

export async function generateFixes(
  change: FileChange,
  taste: TasteProfile,
  analysis: Analysis,
  config: PrefConfig,
): Promise<FixPlan> {
  const prompt = `Generate patches to fix the taste violations in this file.

FILE: ${change.path}
\`\`\`
${change.content}
\`\`\``;

  const { output } = await generateText({
    model: getModel(config),
    system: SYSTEM_PROMPT(taste, analysis),
    output: Output.object({ schema: FixPlanSchema }),
    prompt,
  });

  return output ?? { patches: [], summary: "No fixes generated" };
}

export async function applyFixes(
  root: string,
  plan: FixPlan,
): Promise<{ applied: number; failed: number; errors: string[] }> {
  let applied = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const patch of plan.patches) {
    const fullPath = `${root}/${patch.path}`;
    try {
      const file = Bun.file(fullPath);
      const content = await file.text();

      if (!content.includes(patch.original)) {
        failed++;
        errors.push(`${patch.path}: original snippet not found`);
        continue;
      }

      const updated = content.replace(patch.original, patch.replacement);
      await Bun.write(fullPath, updated);
      applied++;
    } catch (err) {
      failed++;
      errors.push(
        `${patch.path}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  return { applied, failed, errors };
}

export function previewFixes(plan: FixPlan): string {
  if (plan.patches.length === 0) return "No fixes to apply.";

  const sections = plan.patches.map((patch) => {
    const diff = createPatch(
      patch.path,
      patch.original,
      patch.replacement,
      "original",
      "fixed",
    );
    return `── ${patch.path} ──\n${patch.rationale}\n\n${diff}`;
  });

  return `${plan.summary}\n\n${sections.join("\n")}`;
}
