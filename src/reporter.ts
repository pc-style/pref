import pc from "picocolors";
import type { Analysis, Violation } from "./types";

const SEVERITY_ICON: Record<Violation["severity"], string> = {
  error: pc.red("✖"),
  warn: pc.yellow("⚠"),
  info: pc.blue("ℹ"),
};

const SEVERITY_COLOR: Record<Violation["severity"], (s: string) => string> = {
  error: pc.red,
  warn: pc.yellow,
  info: pc.blue,
};

function scoreColor(score: number): (s: string) => string {
  if (score >= 90) return pc.green;
  if (score >= 70) return pc.yellow;
  return pc.red;
}

export function printHeader() {
  console.log(
    pc.bold(pc.magenta("\n  ⚡ pref")) +
      pc.dim(" — coding taste enforcer\n"),
  );
}

export function printFileAnalysis(filePath: string, analysis: Analysis) {
  const color = scoreColor(analysis.score);
  const scoreStr = color(pc.bold(`${analysis.score}/100`));

  console.log(
    `  ${pc.bold(pc.white(filePath))} ${pc.dim("→")} ${scoreStr}`,
  );

  if (analysis.violations.length === 0) {
    console.log(`    ${pc.green("✓")} ${pc.dim("Clean — matches your taste")}\n`);
    return;
  }

  for (const v of analysis.violations) {
    const icon = SEVERITY_ICON[v.severity];
    const colorFn = SEVERITY_COLOR[v.severity];
    const line = pc.dim(`L${v.line}`);
    const rule = pc.dim(`[${v.rule}]`);

    console.log(`    ${icon} ${line} ${colorFn(v.message)} ${rule}`);

    if (v.suggestion) {
      console.log(`      ${pc.dim("→")} ${pc.cyan(v.suggestion)}`);
    }
  }
  console.log();
}

export function printSummary(results: Map<string, Analysis>) {
  const files = results.size;
  let totalViolations = 0;
  let errors = 0;
  let warnings = 0;
  let infos = 0;

  for (const analysis of results.values()) {
    for (const v of analysis.violations) {
      totalViolations++;
      if (v.severity === "error") errors++;
      if (v.severity === "warn") warnings++;
      if (v.severity === "info") infos++;
    }
  }

  const scores = [...results.values()].map((a) => a.score);
  const avgScore = Math.round(
    scores.reduce((a, b) => a + b, 0) / scores.length,
  );

  console.log(pc.dim("  ─".repeat(20)));
  console.log(
    `  ${pc.bold("Files:")} ${files}  ${pc.bold("Score:")} ${scoreColor(avgScore)(String(avgScore))}  ${pc.bold("Violations:")} ${totalViolations}`,
  );

  if (totalViolations > 0) {
    const parts: string[] = [];
    if (errors) parts.push(pc.red(`${errors} errors`));
    if (warnings) parts.push(pc.yellow(`${warnings} warnings`));
    if (infos) parts.push(pc.blue(`${infos} info`));
    console.log(`  ${parts.join(pc.dim(" · "))}`);
  }

  console.log();

  return errors > 0;
}

export function printWatching(patterns: string[]) {
  console.log(
    `  ${pc.green("◉")} ${pc.bold("Watching")} ${pc.dim(patterns.join(", "))}\n`,
  );
  console.log(pc.dim("  Waiting for changes...\n"));
}

export function printFileChanged(filePath: string) {
  console.log(
    `\n  ${pc.yellow("◌")} ${pc.bold("Changed")} ${pc.white(filePath)}`,
  );
  console.log(pc.dim("  Analyzing taste...\n"));
}

export function printError(message: string) {
  console.error(`\n  ${pc.red("✖")} ${pc.bold(pc.red("Error:"))} ${message}\n`);
}

export function printSuccess(message: string) {
  console.log(`\n  ${pc.green("✓")} ${message}\n`);
}
