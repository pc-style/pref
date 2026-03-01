import { generateText, Output } from "ai";
import { z } from "zod";
import { join } from "path";
import { getModel } from "./providers";
import type { TasteProfile, PrefConfig } from "./types";

const MAX_CONTENT_CHARS = 50000;

const SYSTEM_PROMPT = `You are pref — a taste profile learner.
Analyze the developer's actual code to identify consistent patterns, conventions, and style choices.
Compare against their current taste profile and suggest improvements.
Be specific and actionable. Only suggest patterns you see consistently in the code.
Do not suggest patterns that appear only once — look for established conventions.`;

export interface TasteSuggestion {
  additions: string[];
  modifications: string[];
  removals: string[];
  proposedProfile: string;
  reasoning: string;
}

const TasteSuggestionSchema = z.object({
  additions: z.array(z.string()),
  modifications: z.array(z.string()),
  removals: z.array(z.string()),
  proposedProfile: z.string(),
  reasoning: z.string(),
});

function truncateToLimit(content: string, limit: number): string {
  if (content.length <= limit) return content;
  return content.slice(0, limit) + "\n... (truncated)";
}

export async function learnFromFiles(
  root: string,
  filePaths: string[],
  currentTaste: TasteProfile,
  config: PrefConfig,
): Promise<TasteSuggestion> {
  const samples: string[] = [];
  let totalChars = 0;

  for (const filePath of filePaths) {
    if (totalChars >= MAX_CONTENT_CHARS) break;
    const fullPath = join(root, filePath);
    const file = Bun.file(fullPath);
    const exists = await file.exists();
    if (!exists) continue;
    const content = await file.text();
    const remaining = MAX_CONTENT_CHARS - totalChars;
    const truncated = content.length > remaining ? content.slice(0, remaining) + "\n... (truncated)" : content;
    samples.push(`FILE: ${filePath}\n\`\`\`\n${truncated}\n\`\`\``);
    totalChars += truncated.length;
  }

  const prompt = `Analyze these code files and compare against the current taste profile.
Suggest additions, modifications, and removals to better reflect the developer's actual coding style.

CURRENT TASTE PROFILE:
${currentTaste.raw}

CODE SAMPLES:
${samples.join("\n\n")}`;

  const { output } = await generateText({
    model: getModel(config),
    system: SYSTEM_PROMPT,
    output: Output.object({ schema: TasteSuggestionSchema }),
    prompt: truncateToLimit(prompt, MAX_CONTENT_CHARS * 2),
  });

  return output ?? {
    additions: [],
    modifications: [],
    removals: [],
    proposedProfile: currentTaste.raw,
    reasoning: "No patterns detected",
  };
}

export async function learnFromGitHistory(
  root: string,
  currentTaste: TasteProfile,
  config: PrefConfig,
  commitCount: number = 20,
): Promise<TasteSuggestion> {
  const log = await Bun.$`git -C ${root} log --oneline -n ${commitCount}`.text();
  const recentDiff = await Bun.$`git -C ${root} log -p -n 5 --diff-filter=ACMR -- "*.ts" "*.tsx" "*.js" "*.jsx"`.text();

  const truncatedDiff = truncateToLimit(recentDiff, MAX_CONTENT_CHARS);

  const prompt = `Analyze this git history and recent diffs to identify the developer's coding patterns.
Compare against the current taste profile and suggest improvements.

CURRENT TASTE PROFILE:
${currentTaste.raw}

RECENT COMMITS:
${log}

RECENT DIFFS:
\`\`\`
${truncatedDiff}
\`\`\``;

  const { output } = await generateText({
    model: getModel(config),
    system: SYSTEM_PROMPT,
    output: Output.object({ schema: TasteSuggestionSchema }),
    prompt: truncateToLimit(prompt, MAX_CONTENT_CHARS * 2),
  });

  return output ?? {
    additions: [],
    modifications: [],
    removals: [],
    proposedProfile: currentTaste.raw,
    reasoning: "No patterns detected from git history",
  };
}

export async function applyTasteSuggestion(
  tastePath: string,
  suggestion: TasteSuggestion,
): Promise<string> {
  await Bun.write(tastePath, suggestion.proposedProfile);
  return tastePath;
}
