import { z } from "zod";

export const ViolationSchema = z.object({
  line: z.number().describe("Line number where the violation occurs"),
  severity: z
    .enum(["error", "warn", "info"])
    .describe("How severe the taste violation is"),
  rule: z.string().describe("Short rule name, e.g. 'no-else', 'early-return'"),
  message: z.string().describe("Human-readable explanation of the violation"),
  suggestion: z
    .string()
    .describe("Concrete code suggestion to fix the violation"),
});

export const AnalysisSchema = z.object({
  violations: z.array(ViolationSchema),
  score: z
    .number()
    .min(0)
    .max(100)
    .describe("Overall taste compliance score, 100 = perfect"),
  summary: z
    .string()
    .describe("One-line summary of the analysis"),
});

export const FixPatchSchema = z.object({
  path: z.string(),
  original: z.string().describe("Original code to replace"),
  replacement: z.string().describe("Fixed code"),
  rationale: z.string().describe("Why this fix is needed"),
});

export const FixPlanSchema = z.object({
  patches: z.array(FixPatchSchema),
  summary: z.string(),
});

export const PrefConfigSchema = z.object({
  provider: z
    .enum(["anthropic", "openai", "google", "groq", "mistral"])
    .default("anthropic"),
  model: z.string().optional(),
  tasteFile: z.string().default(".pref.md"),
  watchPatterns: z
    .array(z.string())
    .default(["**/*.{ts,tsx,js,jsx,css,md}"]),
  ignorePatterns: z
    .array(z.string())
    .default(["node_modules/**", "dist/**", ".git/**", "bun.lockb", "*.lock"]),
  failOn: z.enum(["error", "warn", "info", "none"]).default("error"),
  minScore: z.number().min(0).max(100).optional(),
  cache: z
    .object({
      enabled: z.boolean().default(true),
      dir: z.string().optional(),
    })
    .default({ enabled: true, dir: ".pref/cache" }),
  concurrency: z.number().int().positive().default(3),
});

export type Violation = z.infer<typeof ViolationSchema>;
export type Analysis = z.infer<typeof AnalysisSchema>;
export type FixPatch = z.infer<typeof FixPatchSchema>;
export type FixPlan = z.infer<typeof FixPlanSchema>;
export type PrefConfig = z.infer<typeof PrefConfigSchema>;

export interface TasteProfile {
  raw: string;
  path: string;
}

export interface FileChange {
  path: string;
  content: string;
  diff?: string;
}

export interface CacheEntry {
  hash: string;
  analysis: Analysis;
  provider: string;
  model: string;
  timestamp: number;
}
