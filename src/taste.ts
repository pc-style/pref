import { join, dirname, relative } from "node:path";
import { PrefConfigSchema, type TasteProfile, type PrefConfig } from "./types";

const DEFAULT_CONFIG: PrefConfig = PrefConfigSchema.parse({});

const tasteCache = new Map<string, TasteProfile | null>();
const configCache = new Map<string, PrefConfig>();

export async function loadConfig(root: string): Promise<PrefConfig> {
  const configPath = `${root}/.pref.config.json`;
  const file = Bun.file(configPath);

  if (!(await file.exists())) return DEFAULT_CONFIG;

  const raw = await file.json();
  const result = PrefConfigSchema.safeParse(raw);
  return result.success ? result.data : { ...DEFAULT_CONFIG, ...raw };
}

export async function loadTaste(root: string): Promise<TasteProfile | null> {
  const config = await loadConfig(root);
  const tastePath = `${root}/${config.tasteFile}`;
  const file = Bun.file(tastePath);

  if (!(await file.exists())) return null;

  return {
    raw: await file.text(),
    path: tastePath,
  };
}

export async function scaffoldTaste(root: string): Promise<string> {
  const tastePath = `${root}/.pref.md`;
  const template = `# Coding Taste Profile

> This file defines your coding style preferences. pref uses it to analyze your code in real-time.

## Naming
- Use camelCase for variables and functions
- Use PascalCase for types, interfaces, and classes
- Prefer descriptive names over abbreviations

## Patterns
- Early returns over nested else blocks
- Functional array methods (map, filter, reduce) over for loops
- Const by default, let only when reassignment is needed
- Destructure objects and arrays at the call site

## Structure
- One component/module per file
- Colocate tests next to source files
- Group imports: external, internal, relative

## TypeScript
- Explicit return types on exported functions
- Use \`type\` imports for type-only imports
- Prefer interfaces over type aliases for object shapes
- No \`any\` — use \`unknown\` with type guards

## Style
- No semicolons (or: always semicolons — pick one)
- Single quotes for strings
- Trailing commas in multiline
- Max line length: 100 characters

## Comments
- No obvious comments ("// increment i")
- Document the WHY, not the WHAT
- JSDoc on exported APIs

## Git
- Conventional Commits (feat:, fix:, chore:, etc.)
- Atomic commits — one logical change per commit

---

> Edit this file to match YOUR taste. The more specific you are, the better pref works.
`;

  await Bun.write(tastePath, template);
  return tastePath;
}

function dirsUpTo(root: string, filePath: string): string[] {
  const dirs: string[] = [];
  let dir = dirname(filePath);
  const rel = relative(root, dir);
  if (rel.startsWith("..")) return [];

  while (true) {
    dirs.push(dir);
    if (dir === root) break;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return dirs;
}

export async function resolveTaste(
  root: string,
  filePath: string,
): Promise<TasteProfile | null> {
  const dirs = dirsUpTo(root, filePath);

  for (const dir of dirs) {
    if (tasteCache.has(dir)) return tasteCache.get(dir)!;

    const tastePath = join(dir, ".pref.md");
    const file = Bun.file(tastePath);

    if (await file.exists()) {
      const profile: TasteProfile = {
        raw: await file.text(),
        path: tastePath,
      };
      tasteCache.set(dir, profile);
      return profile;
    }
  }

  const fallback = await loadTaste(root);
  tasteCache.set(root, fallback);
  return fallback;
}

export async function resolveConfig(
  root: string,
  filePath: string,
): Promise<PrefConfig> {
  const rootConfig = await loadConfig(root);
  const dirs = dirsUpTo(root, filePath);

  for (const dir of dirs) {
    if (dir === root) break;

    if (configCache.has(dir)) return configCache.get(dir)!;

    const configPath = join(dir, ".pref.config.json");
    const file = Bun.file(configPath);

    if (await file.exists()) {
      const raw = await file.json();
      const result = PrefConfigSchema.safeParse(raw);
      const subConfig = result.success ? result.data : { ...DEFAULT_CONFIG, ...raw };
      const merged = { ...rootConfig, ...subConfig };
      configCache.set(dir, merged);
      return merged;
    }
  }

  return rootConfig;
}

export async function scanTasteFiles(root: string): Promise<string[]> {
  const glob = new Bun.Glob("**/.pref.md");
  const paths: string[] = [];

  for await (const match of glob.scan({
    cwd: root,
    absolute: true,
    onlyFiles: true,
  })) {
    if (
      !match.includes("/node_modules/") &&
      !match.includes("/.git/") &&
      !match.includes("/dist/")
    ) {
      paths.push(match);
    }
  }

  return paths.sort();
}
