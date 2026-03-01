import { resolve, isAbsolute } from "node:path";
import { analyzeFile } from "./analyzer";
import { buildCacheKey, getCached, setCache } from "./cache";
import { buildContext, formatContext } from "./context";
import { DEFAULT_MODELS } from "./providers";
import type { Analysis, FileChange, TasteProfile, PrefConfig } from "./types";

function resolveCacheDir(root: string, config: PrefConfig): string {
  const dir = config.cache.dir ?? ".pref/cache";
  return isAbsolute(dir) ? dir : resolve(root, dir);
}

export async function analyzeWithEngine(
  root: string,
  change: FileChange,
  taste: TasteProfile,
  config: PrefConfig,
): Promise<Analysis> {
  const model = config.model ?? DEFAULT_MODELS[config.provider] ?? DEFAULT_MODELS.anthropic;
  const cacheDir = resolveCacheDir(root, config);

  // Check cache first
  if (config.cache.enabled) {
    const key = buildCacheKey(change.content, taste.raw, config.provider, model);
    const cached = await getCached(cacheDir, key);
    if (cached) return cached;
  }

  // Build multi-file context
  const bundle = await buildContext(root, change);
  const contextExtra = formatContext(bundle);

  // Analyze
  const analysis = await analyzeFile(change, taste, config, contextExtra || undefined);

  // Cache the result
  if (config.cache.enabled) {
    const key = buildCacheKey(change.content, taste.raw, config.provider, model);
    await setCache(cacheDir, key, analysis, config.provider, model);
  }

  return analysis;
}

export async function analyzeFilesWithEngine(
  root: string,
  changes: FileChange[],
  taste: TasteProfile,
  config: PrefConfig,
): Promise<Map<string, Analysis>> {
  const results = new Map<string, Analysis>();
  const model = config.model ?? DEFAULT_MODELS[config.provider] ?? DEFAULT_MODELS.anthropic;
  const cacheDir = resolveCacheDir(root, config);

  // Separate cached from uncached
  const uncached: FileChange[] = [];

  if (config.cache.enabled) {
    for (const change of changes) {
      const key = buildCacheKey(change.content, taste.raw, config.provider, model);
      const cached = await getCached(cacheDir, key);
      if (cached) {
        results.set(change.path, cached);
      } else {
        uncached.push(change);
      }
    }
  } else {
    uncached.push(...changes);
  }

  // Semaphore-based concurrency control
  const concurrency = config.concurrency;
  const running: Promise<void>[] = [];

  for (const change of uncached) {
    const task = (async () => {
      const analysis = await analyzeWithEngine(root, change, taste, config);
      results.set(change.path, analysis);
    })();

    running.push(task);

    if (running.length >= concurrency) {
      await Promise.race(running);
      // Remove settled promises
      for (let i = running.length - 1; i >= 0; i--) {
        const settled = await Promise.race([
          running[i].then(() => true),
          Promise.resolve(false),
        ]);
        if (settled) running.splice(i, 1);
      }
    }
  }

  await Promise.all(running);
  return results;
}

const SEVERITY_ORDER: Record<string, number> = {
  info: 0,
  warn: 1,
  error: 2,
};

export function checkThresholds(
  results: Map<string, Analysis>,
  config: PrefConfig,
): { pass: boolean; reason?: string } {
  // Check failOn threshold
  if (config.failOn !== "none") {
    const threshold = SEVERITY_ORDER[config.failOn];

    for (const [path, analysis] of results) {
      for (const v of analysis.violations) {
        if (SEVERITY_ORDER[v.severity] >= threshold) {
          return {
            pass: false,
            reason: `${path}: ${v.severity} violation "${v.rule}" — ${v.message}`,
          };
        }
      }
    }
  }

  // Check minScore threshold
  if (config.minScore !== undefined) {
    for (const [path, analysis] of results) {
      if (analysis.score < config.minScore) {
        return {
          pass: false,
          reason: `${path}: score ${analysis.score} is below minimum ${config.minScore}`,
        };
      }
    }
  }

  return { pass: true };
}
