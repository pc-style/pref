import { watch } from "fs";
import { relative } from "path";
import { analyzeWithEngine } from "./engine";
import { printFileChanged, printFileAnalysis, printError } from "./reporter";
import type { Analysis, TasteProfile, PrefConfig } from "./types";

function shouldIgnore(filePath: string, patterns: string[]): boolean {
  return patterns.some((pattern) => {
    const cleaned = pattern.replace(/\*\*/g, "").replace(/\*/g, "");
    return filePath.includes(cleaned);
  });
}

function matchesWatch(filePath: string, patterns: string[]): boolean {
  const ext = filePath.split(".").pop() ?? "";
  return patterns.some((pattern) => {
    const extMatch = pattern.match(/\.\{([^}]+)\}/);
    if (extMatch) {
      const exts = extMatch[1].split(",");
      return exts.includes(ext);
    }
    return true;
  });
}

export function startWatcher(
  root: string,
  taste: TasteProfile,
  config: PrefConfig,
  callbacks?: {
    onFileChanged?: (path: string) => void;
    onAnalysis?: (path: string, analysis: Analysis) => void;
    onError?: (path: string, error: string) => void;
  },
) {
  const debounceMap = new Map<string, Timer>();

  const watcher = watch(root, { recursive: true }, async (_event, filename) => {
    if (!filename) return;

    const filePath = relative(root, `${root}/${filename}`);

    if (shouldIgnore(filePath, config.ignorePatterns)) return;
    if (!matchesWatch(filePath, config.watchPatterns)) return;

    const existing = debounceMap.get(filePath);
    if (existing) clearTimeout(existing);

    debounceMap.set(
      filePath,
      setTimeout(async () => {
        debounceMap.delete(filePath);

        try {
          const file = Bun.file(`${root}/${filePath}`);
          if (!(await file.exists())) return;

          const content = await file.text();
          if (!content.trim()) return;

          if (callbacks?.onFileChanged) {
            callbacks.onFileChanged(filePath);
          } else {
            printFileChanged(filePath);
          }

          const analysis = await analyzeWithEngine(
            root,
            { path: filePath, content },
            taste,
            config,
          );

          if (callbacks?.onAnalysis) {
            callbacks.onAnalysis(filePath, analysis);
          } else {
            printFileAnalysis(filePath, analysis);
          }
        } catch (err) {
          const errorMsg = `Failed to analyze ${filePath}: ${err}`;
          if (callbacks?.onError) {
            callbacks.onError(filePath, errorMsg);
          } else {
            printError(errorMsg);
          }
        }
      }, 500),
    );
  });

  process.on("SIGINT", () => {
    watcher.close();
    process.exit(0);
  });

  return watcher;
}
