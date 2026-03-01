import React, { useState, useEffect } from "react";
import { render, Box, Text } from "ink";
import Spinner from "ink-spinner";
import Gradient from "ink-gradient";
import type { Analysis, Violation } from "./types";

// ── Score bar component ─────────────────────────────────────────
function ScoreBar({ score, width = 20 }: { score: number; width?: number }) {
  const filled = Math.round((score / 100) * width);
  const color = score >= 90 ? "green" : score >= 70 ? "yellow" : "red";
  return (
    <Box gap={1}>
      <Text color={color}>{"█".repeat(filled)}</Text>
      <Text dimColor>{"░".repeat(width - filled)}</Text>
      <Text color={color} bold>
        {score}
      </Text>
    </Box>
  );
}

// ── Violation row ───────────────────────────────────────────────
function ViolationRow({ violation }: { violation: Violation }) {
  const icons: Record<string, string> = { error: "✖", warn: "⚠", info: "ℹ" };
  const colors: Record<string, string> = {
    error: "red",
    warn: "yellow",
    info: "blue",
  };
  const icon = icons[violation.severity] ?? "?";
  const color = colors[violation.severity] ?? "white";

  return (
    <Box flexDirection="column" marginLeft={2}>
      <Box gap={1}>
        <Text color={color}>{icon}</Text>
        <Text dimColor>L{violation.line}</Text>
        <Text color={color}>{violation.message}</Text>
        <Text dimColor>[{violation.rule}]</Text>
      </Box>
      {violation.suggestion && (
        <Box marginLeft={3}>
          <Text dimColor>→ </Text>
          <Text color="cyan">{violation.suggestion}</Text>
        </Box>
      )}
    </Box>
  );
}

// ── File result panel ───────────────────────────────────────────
function FileResult({ path, analysis }: { path: string; analysis: Analysis }) {
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Box gap={1}>
        <Text bold color="white">
          {path}
        </Text>
        <Text dimColor>→</Text>
        <ScoreBar score={analysis.score} />
      </Box>
      {analysis.violations.length === 0 ? (
        <Box marginLeft={2}>
          <Text color="green">✓</Text>
          <Text dimColor> Clean — matches your taste</Text>
        </Box>
      ) : (
        analysis.violations.map((v, i) => <ViolationRow key={i} violation={v} />)
      )}
    </Box>
  );
}

// ── Summary bar ─────────────────────────────────────────────────
function Summary({ results }: { results: Map<string, Analysis> }) {
  let errors = 0,
    warnings = 0,
    infos = 0;
  const scores: number[] = [];

  for (const analysis of results.values()) {
    scores.push(analysis.score);
    for (const v of analysis.violations) {
      if (v.severity === "error") errors++;
      else if (v.severity === "warn") warnings++;
      else infos++;
    }
  }

  const avg = scores.length
    ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
    : 100;
  const total = errors + warnings + infos;
  const scoreColor = avg >= 90 ? "green" : avg >= 70 ? "yellow" : "red";

  return (
    <Box flexDirection="column" marginTop={1}>
      <Box>
        <Text dimColor>{"─".repeat(40)}</Text>
      </Box>
      <Box gap={2}>
        <Text bold>
          Files: <Text color="white">{results.size}</Text>
        </Text>
        <Text bold>
          Score: <Text color={scoreColor}>{avg}</Text>
        </Text>
        <Text bold>
          Violations: <Text color="white">{total}</Text>
        </Text>
      </Box>
      {total > 0 && (
        <Box gap={1}>
          {errors > 0 && <Text color="red">{errors} errors</Text>}
          {errors > 0 && (warnings > 0 || infos > 0) && (
            <Text dimColor>·</Text>
          )}
          {warnings > 0 && <Text color="yellow">{warnings} warnings</Text>}
          {warnings > 0 && infos > 0 && <Text dimColor>·</Text>}
          {infos > 0 && <Text color="blue">{infos} info</Text>}
        </Box>
      )}
    </Box>
  );
}

// ── Watch mode dashboard ────────────────────────────────────────
interface WatchState {
  analyzing: string | null;
  results: Map<string, Analysis>;
  queue: string[];
  patterns: string[];
}

function WatchDashboard({ state }: { state: WatchState }) {
  const completedEntries = [...state.results.entries()];

  return (
    <Box flexDirection="column" padding={1}>
      {/* Header */}
      <Box marginBottom={1}>
        <Gradient name="vice">
          <Text bold> ⚡ pref </Text>
        </Gradient>
        <Text dimColor> — watching for changes</Text>
      </Box>

      {/* Status */}
      <Box gap={1} marginBottom={1}>
        <Text color="green">◉</Text>
        <Text bold>Watching</Text>
        <Text dimColor>{state.patterns.join(", ")}</Text>
      </Box>

      {/* Analysis queue */}
      {state.analyzing && (
        <Box gap={1} marginBottom={1}>
          <Text color="yellow">
            <Spinner type="dots" />
          </Text>
          <Text>Analyzing </Text>
          <Text bold color="white">
            {state.analyzing}
          </Text>
        </Box>
      )}

      {state.queue.length > 0 && (
        <Box marginBottom={1}>
          <Text dimColor>Queue: {state.queue.join(", ")}</Text>
        </Box>
      )}

      {/* Recent results */}
      {completedEntries.length > 0 && (
        <Box flexDirection="column">
          <Box marginBottom={1}>
            <Text bold dimColor>
              Recent Results
            </Text>
          </Box>
          {completedEntries.slice(-5).map(([path, analysis]) => (
            <FileResult key={path} path={path} analysis={analysis} />
          ))}
          <Summary results={state.results} />
        </Box>
      )}

      {completedEntries.length === 0 && !state.analyzing && (
        <Box>
          <Text dimColor>Waiting for changes...</Text>
        </Box>
      )}
    </Box>
  );
}

// ── Check results view ──────────────────────────────────────────
interface CheckState {
  status: "analyzing" | "done";
  total: number;
  completed: number;
  current: string | null;
  results: Map<string, Analysis>;
}

function CheckView({ state }: { state: CheckState }) {
  return (
    <Box flexDirection="column" padding={1}>
      {/* Header */}
      <Box marginBottom={1}>
        <Gradient name="vice">
          <Text bold> ⚡ pref </Text>
        </Gradient>
        <Text dimColor> — taste check</Text>
      </Box>

      {/* Progress */}
      {state.status === "analyzing" && (
        <Box flexDirection="column" marginBottom={1}>
          <Box gap={1}>
            <Text color="yellow">
              <Spinner type="dots" />
            </Text>
            <Text>
              Checking {state.completed}/{state.total} files
            </Text>
          </Box>
          {state.current && (
            <Box marginLeft={3}>
              <Text dimColor>→ {state.current}</Text>
            </Box>
          )}
          <Box marginTop={1}>
            <ScoreBar
              score={Math.round((state.completed / state.total) * 100)}
              width={30}
            />
          </Box>
        </Box>
      )}

      {/* Results */}
      {[...state.results.entries()].map(([path, analysis]) => (
        <FileResult key={path} path={path} analysis={analysis} />
      ))}

      {/* Summary */}
      {state.status === "done" && state.results.size > 0 && (
        <Summary results={state.results} />
      )}
    </Box>
  );
}

// ── Fix preview view ────────────────────────────────────────────
function FixPreview({
  preview,
  applying,
}: {
  preview: string;
  applying: boolean;
}) {
  return (
    <Box flexDirection="column" padding={1}>
      <Box marginBottom={1}>
        <Gradient name="vice">
          <Text bold> ⚡ pref </Text>
        </Gradient>
        <Text dimColor> — auto-fix</Text>
      </Box>

      {applying ? (
        <Box gap={1}>
          <Text color="yellow">
            <Spinner type="dots" />
          </Text>
          <Text>Applying fixes...</Text>
        </Box>
      ) : (
        <Box flexDirection="column">
          <Text>{preview}</Text>
        </Box>
      )}
    </Box>
  );
}

// ── Learn view ──────────────────────────────────────────────────
interface LearnState {
  status: "scanning" | "analyzing" | "done";
  suggestion: {
    additions: string[];
    modifications: string[];
    removals: string[];
    reasoning: string;
  } | null;
}

function LearnView({ state }: { state: LearnState }) {
  return (
    <Box flexDirection="column" padding={1}>
      <Box marginBottom={1}>
        <Gradient name="vice">
          <Text bold> ⚡ pref </Text>
        </Gradient>
        <Text dimColor> — taste learning</Text>
      </Box>

      {(state.status === "scanning" || state.status === "analyzing") && (
        <Box gap={1}>
          <Text color="yellow">
            <Spinner type="dots" />
          </Text>
          <Text>
            {state.status === "scanning"
              ? "Scanning files..."
              : "Analyzing patterns..."}
          </Text>
        </Box>
      )}

      {state.suggestion && (
        <Box flexDirection="column" marginTop={1}>
          <Text bold color="green">
            Suggested Changes:
          </Text>

          {state.suggestion.additions.length > 0 && (
            <Box flexDirection="column" marginTop={1}>
              <Text bold color="cyan">
                + Additions:
              </Text>
              {state.suggestion.additions.map((a, i) => (
                <Box key={i} marginLeft={2}>
                  <Text color="green">+ {a}</Text>
                </Box>
              ))}
            </Box>
          )}

          {state.suggestion.modifications.length > 0 && (
            <Box flexDirection="column" marginTop={1}>
              <Text bold color="yellow">
                ~ Modifications:
              </Text>
              {state.suggestion.modifications.map((m, i) => (
                <Box key={i} marginLeft={2}>
                  <Text color="yellow">~ {m}</Text>
                </Box>
              ))}
            </Box>
          )}

          {state.suggestion.removals.length > 0 && (
            <Box flexDirection="column" marginTop={1}>
              <Text bold color="red">
                - Removals:
              </Text>
              {state.suggestion.removals.map((r, i) => (
                <Box key={i} marginLeft={2}>
                  <Text color="red">- {r}</Text>
                </Box>
              ))}
            </Box>
          )}

          <Box flexDirection="column" marginTop={1}>
            <Text bold dimColor>
              Reasoning:
            </Text>
            <Box marginLeft={2}>
              <Text dimColor>{state.suggestion.reasoning}</Text>
            </Box>
          </Box>
        </Box>
      )}
    </Box>
  );
}

// ── Public render functions ─────────────────────────────────────

export function renderWatch(initialState: WatchState) {
  let updateFn: ((state: WatchState) => void) | null = null;

  function WatchApp() {
    const [state, setState] = useState(initialState);
    useEffect(() => {
      updateFn = setState;
      return () => {
        updateFn = null;
      };
    }, []);
    return <WatchDashboard state={state} />;
  }

  const instance = render(<WatchApp />);

  return {
    update: (state: WatchState) => updateFn?.(state),
    unmount: () => instance.unmount(),
    waitUntilExit: () => instance.waitUntilExit(),
  };
}

export function renderCheck(initialState: CheckState) {
  let updateFn: ((state: CheckState) => void) | null = null;

  function CheckApp() {
    const [state, setState] = useState(initialState);
    useEffect(() => {
      updateFn = setState;
      return () => {
        updateFn = null;
      };
    }, []);
    return <CheckView state={state} />;
  }

  const instance = render(<CheckApp />);

  return {
    update: (state: CheckState) => updateFn?.(state),
    unmount: () => instance.unmount(),
    waitUntilExit: () => instance.waitUntilExit(),
  };
}

export function renderFix(preview: string) {
  let updateFn: ((props: { preview: string; applying: boolean }) => void) | null = null;

  function FixApp() {
    const [state, setState] = useState({ preview, applying: false });
    useEffect(() => {
      updateFn = setState;
      return () => {
        updateFn = null;
      };
    }, []);
    return <FixPreview preview={state.preview} applying={state.applying} />;
  }

  const instance = render(<FixApp />);

  return {
    update: (props: { preview: string; applying: boolean }) => updateFn?.(props),
    unmount: () => instance.unmount(),
    waitUntilExit: () => instance.waitUntilExit(),
  };
}

export function renderLearn(initialState: LearnState) {
  let updateFn: ((state: LearnState) => void) | null = null;

  function LearnApp() {
    const [state, setState] = useState(initialState);
    useEffect(() => {
      updateFn = setState;
      return () => {
        updateFn = null;
      };
    }, []);
    return <LearnView state={state} />;
  }

  const instance = render(<LearnApp />);

  return {
    update: (state: LearnState) => updateFn?.(state),
    unmount: () => instance.unmount(),
    waitUntilExit: () => instance.waitUntilExit(),
  };
}
