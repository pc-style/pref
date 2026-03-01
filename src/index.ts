#!/usr/bin/env bun

import { loadTaste, loadConfig, scaffoldTaste, resolveTaste, scanTasteFiles } from "./taste";
import { analyzeWithEngine, analyzeFilesWithEngine, checkThresholds } from "./engine";
import { getStagedFiles, getChangedFiles } from "./git";
import { installHook, removeHook } from "./git";
import { startWatcher } from "./watcher";
import { generateFixes, applyFixes, previewFixes } from "./fixer";
import { learnFromFiles, learnFromGitHistory, applyTasteSuggestion } from "./learner";
import { clearCache } from "./cache";
import { listProviders, DEFAULT_MODELS } from "./providers";
import { renderWatch, renderCheck, renderFix, renderLearn } from "./ui";
import {
  printHeader,
  printFileAnalysis,
  printSummary,
  printError,
  printSuccess,
} from "./reporter";
import type { Analysis } from "./types";

const ROOT = process.cwd();
const args = process.argv.slice(2);
const command = args[0];
const subcommand = args[1];
const flags = new Set(args.filter((a) => a.startsWith("--")));
const useTui = !flags.has("--no-tui");

async function run() {
  switch (command) {
    case "init":
      return cmdInit();
    case "watch":
      return cmdWatch();
    case "check":
      return cmdCheck();
    case "fix":
      return cmdFix();
    case "learn":
      return cmdLearn();
    case "hook":
      return cmdHook(subcommand);
    case "cache":
      return cmdCache(subcommand);
    case "providers":
      return cmdProviders();
    case "taste":
      return cmdTaste(subcommand);
    default:
      return cmdHelp();
  }
}

async function cmdInit() {
  printHeader();
  const existing = await loadTaste(ROOT);
  if (existing) {
    printError(`.pref.md already exists at ${existing.path}`);
    process.exit(1);
  }

  const path = await scaffoldTaste(ROOT);
  printSuccess(`Created taste profile at ${path}`);
  console.log("  Edit .pref.md to define your coding taste.\n");
}

async function cmdWatch() {
  const config = await loadConfig(ROOT);
  const taste = await loadTaste(ROOT);

  if (!taste) {
    printHeader();
    printError("No .pref.md found. Run `pref init` first.");
    process.exit(1);
  }

  if (useTui) {
    const watchResults = new Map<string, Analysis>();
    const queue: string[] = [];
    let analyzing: string | null = null;

    const ui = renderWatch({
      analyzing: null,
      results: watchResults,
      queue,
      patterns: config.watchPatterns,
    });

    startWatcher(ROOT, taste, config, {
      onFileChanged: (path) => {
        analyzing = path;
        ui.update({
          analyzing,
          results: new Map(watchResults),
          queue: [...queue],
          patterns: config.watchPatterns,
        });
      },
      onAnalysis: (path, analysis) => {
        watchResults.set(path, analysis);
        analyzing = null;
        ui.update({
          analyzing: null,
          results: new Map(watchResults),
          queue: [...queue],
          patterns: config.watchPatterns,
        });
      },
      onError: (path, error) => {
        analyzing = null;
        ui.update({
          analyzing: null,
          results: new Map(watchResults),
          queue: [...queue],
          patterns: config.watchPatterns,
        });
      },
    });
  } else {
    printHeader();
    console.log(`  Watching ${config.watchPatterns.join(", ")}\n`);
    startWatcher(ROOT, taste, config);
  }
}

async function cmdCheck() {
  const config = await loadConfig(ROOT);
  const taste = await loadTaste(ROOT);

  if (!taste) {
    printHeader();
    printError("No .pref.md found. Run `pref init` first.");
    process.exit(1);
  }

  const staged = await getStagedFiles(ROOT);

  if (staged.length === 0) {
    printHeader();
    printSuccess("No staged files to check.");
    return;
  }

  if (useTui) {
    const checkResults = new Map<string, Analysis>();
    const ui = renderCheck({
      status: "analyzing",
      total: staged.length,
      completed: 0,
      current: null,
      results: checkResults,
    });

    for (let i = 0; i < staged.length; i++) {
      const change = staged[i];
      ui.update({
        status: "analyzing",
        total: staged.length,
        completed: i,
        current: change.path,
        results: new Map(checkResults),
      });

      const analysis = await analyzeWithEngine(ROOT, change, taste, config);
      checkResults.set(change.path, analysis);
    }

    ui.update({
      status: "done",
      total: staged.length,
      completed: staged.length,
      current: null,
      results: new Map(checkResults),
    });

    const { pass, reason } = checkThresholds(checkResults, config);

    // Let the TUI render the final frame
    await new Promise((r) => setTimeout(r, 100));
    ui.unmount();

    if (!pass) {
      printError(reason ?? "Taste violations found. Fix errors before committing.");
      process.exit(1);
    }

    printSuccess("All files pass taste check.");
  } else {
    printHeader();
    console.log(`  Checking ${staged.length} staged file(s)...\n`);

    const results = await analyzeFilesWithEngine(ROOT, staged, taste, config);

    for (const [filePath, analysis] of results) {
      printFileAnalysis(filePath, analysis);
    }

    const hasErrors = printSummary(results);
    const { pass } = checkThresholds(results, config);

    if (!pass || hasErrors) {
      printError("Taste violations found. Fix errors before committing.");
      process.exit(1);
    }

    printSuccess("All files pass taste check.");
  }
}

async function cmdFix() {
  const config = await loadConfig(ROOT);
  const taste = await loadTaste(ROOT);

  if (!taste) {
    printHeader();
    printError("No .pref.md found. Run `pref init` first.");
    process.exit(1);
  }

  const dryRun = flags.has("--dry-run");
  const staged = await getStagedFiles(ROOT);
  const changes = staged.length > 0 ? staged : await getChangedFiles(ROOT);

  if (changes.length === 0) {
    printHeader();
    printSuccess("No files to fix.");
    return;
  }

  printHeader();
  console.log(`  Analyzing ${changes.length} file(s) for fixes...\n`);

  for (const change of changes) {
    const analysis = await analyzeWithEngine(ROOT, change, taste, config);

    if (analysis.violations.length === 0) {
      printSuccess(`${change.path} — no violations to fix`);
      continue;
    }

    console.log(`  Generating fixes for ${change.path}...`);
    const plan = await generateFixes(change, taste, analysis, config);
    const preview = previewFixes(plan);

    if (useTui) {
      const ui = renderFix(preview);
      await new Promise((r) => setTimeout(r, 50));

      if (!dryRun && plan.patches.length > 0) {
        ui.update({ preview, applying: true });
        const result = await applyFixes(ROOT, plan);
        ui.unmount();

        if (result.applied > 0) {
          printSuccess(`Applied ${result.applied} fix(es) to ${change.path}`);
        }
        if (result.failed > 0) {
          printError(`${result.failed} fix(es) failed: ${result.errors.join(", ")}`);
        }
      } else {
        ui.unmount();
        if (dryRun) console.log("  --dry-run: no changes applied\n");
      }
    } else {
      console.log(preview);

      if (!dryRun && plan.patches.length > 0) {
        const result = await applyFixes(ROOT, plan);
        if (result.applied > 0) {
          printSuccess(`Applied ${result.applied} fix(es) to ${change.path}`);
        }
        if (result.failed > 0) {
          printError(`${result.failed} fix(es) failed: ${result.errors.join(", ")}`);
        }
      } else if (dryRun) {
        console.log("  --dry-run: no changes applied\n");
      }
    }
  }
}

async function cmdLearn() {
  const config = await loadConfig(ROOT);
  const taste = await loadTaste(ROOT);

  if (!taste) {
    printHeader();
    printError("No .pref.md found. Run `pref init` first.");
    process.exit(1);
  }

  const fromGit = flags.has("--git");
  const apply = flags.has("--apply");

  if (useTui) {
    const ui = renderLearn({ status: "scanning", suggestion: null });

    let suggestion;
    if (fromGit) {
      ui.update({ status: "analyzing", suggestion: null });
      suggestion = await learnFromGitHistory(ROOT, taste, config);
    } else {
      ui.update({ status: "scanning", suggestion: null });

      // Scan for source files
      const glob = new Bun.Glob("**/*.{ts,tsx,js,jsx}");
      const files: string[] = [];
      for await (const file of glob.scan({ cwd: ROOT, onlyFiles: true })) {
        if (!file.includes("node_modules") && !file.includes("dist") && !file.includes(".git")) {
          files.push(file);
        }
      }

      ui.update({ status: "analyzing", suggestion: null });
      suggestion = await learnFromFiles(ROOT, files.slice(0, 30), taste, config);
    }

    ui.update({ status: "done", suggestion });

    // Let TUI render
    await new Promise((r) => setTimeout(r, 100));
    ui.unmount();

    if (apply && suggestion) {
      await applyTasteSuggestion(taste.path, suggestion);
      printSuccess(`Updated taste profile at ${taste.path}`);
    } else if (suggestion) {
      console.log("\n  Run with --apply to update .pref.md\n");
    }
  } else {
    printHeader();

    let suggestion;
    if (fromGit) {
      console.log("  Learning from git history...\n");
      suggestion = await learnFromGitHistory(ROOT, taste, config);
    } else {
      console.log("  Scanning files...\n");
      const glob = new Bun.Glob("**/*.{ts,tsx,js,jsx}");
      const files: string[] = [];
      for await (const file of glob.scan({ cwd: ROOT, onlyFiles: true })) {
        if (!file.includes("node_modules") && !file.includes("dist") && !file.includes(".git")) {
          files.push(file);
        }
      }

      console.log(`  Analyzing ${Math.min(files.length, 30)} file(s)...\n`);
      suggestion = await learnFromFiles(ROOT, files.slice(0, 30), taste, config);
    }

    console.log(`  Reasoning: ${suggestion.reasoning}\n`);
    if (suggestion.additions.length > 0) {
      console.log("  + Additions:");
      suggestion.additions.forEach((a) => console.log(`    + ${a}`));
    }
    if (suggestion.modifications.length > 0) {
      console.log("  ~ Modifications:");
      suggestion.modifications.forEach((m) => console.log(`    ~ ${m}`));
    }
    if (suggestion.removals.length > 0) {
      console.log("  - Removals:");
      suggestion.removals.forEach((r) => console.log(`    - ${r}`));
    }

    if (apply) {
      await applyTasteSuggestion(taste.path, suggestion);
      printSuccess(`Updated taste profile at ${taste.path}`);
    } else {
      console.log("\n  Run with --apply to update .pref.md\n");
    }
  }
}

async function cmdHook(action?: string) {
  printHeader();
  switch (action) {
    case "install": {
      await installHook(ROOT);
      printSuccess("Pre-commit hook installed.");
      break;
    }
    case "remove": {
      await removeHook(ROOT);
      printSuccess("Pre-commit hook removed.");
      break;
    }
    default:
      console.log("  Usage: pref hook <install|remove>\n");
  }
}

async function cmdCache(action?: string) {
  printHeader();
  const config = await loadConfig(ROOT);
  const cacheDir = config.cache.dir ?? `${ROOT}/.pref/cache`;

  switch (action) {
    case "clear": {
      const count = await clearCache(cacheDir);
      printSuccess(`Cleared ${count} cached entries.`);
      break;
    }
    case "status": {
      const glob = new Bun.Glob("*.json");
      let count = 0;
      try {
        for await (const _ of glob.scan(cacheDir)) count++;
      } catch {}
      console.log(`  Cache: ${count} entries in ${cacheDir}\n`);
      break;
    }
    default:
      console.log("  Usage: pref cache <clear|status>\n");
  }
}

function cmdProviders() {
  printHeader();
  const providers = listProviders();
  console.log("  Available providers:\n");
  for (const p of providers) {
    console.log(`    ${p.padEnd(12)} default: ${DEFAULT_MODELS[p]}`);
  }
  console.log("\n  Set in .pref.config.json: { \"provider\": \"openai\", \"model\": \"gpt-4o\" }\n");
}

async function cmdTaste(action?: string) {
  printHeader();
  switch (action) {
    case "scan": {
      const files = await scanTasteFiles(ROOT);
      if (files.length === 0) {
        console.log("  No .pref.md files found.\n");
      } else {
        console.log("  Taste profiles found:\n");
        files.forEach((f) => console.log(`    ${f}`));
        console.log();
      }
      break;
    }
    case "show": {
      const taste = await loadTaste(ROOT);
      if (!taste) {
        printError("No .pref.md found.");
        process.exit(1);
      }
      console.log(taste.raw);
      break;
    }
    default:
      console.log("  Usage: pref taste <scan|show>\n");
  }
}

function cmdHelp() {
  printHeader();
  console.log(`  Usage: pref <command> [options]

  Commands:
    init              Create .pref.md taste profile
    check             Check staged files before commit
    watch             Watch files and analyze in real-time
    fix               Auto-fix taste violations
    learn             Learn taste from codebase patterns
    hook install      Install git pre-commit hook
    hook remove       Remove git pre-commit hook
    cache clear       Clear analysis cache
    cache status      Show cache statistics
    providers         List available AI providers
    taste scan        Find all .pref.md files (monorepo)
    taste show        Display current taste profile

  Options:
    --no-tui          Disable rich terminal UI
    --dry-run         Preview fixes without applying (fix)
    --git             Learn from git history (learn)
    --apply           Apply learned taste changes (learn)

  Config:
    .pref.md              Taste profile (what you like)
    .pref.config.json     Tool config (provider, thresholds)

  Providers:
    anthropic, openai, google, groq, mistral
`);
}

run().catch((err) => {
  printError(String(err));
  process.exit(1);
});
