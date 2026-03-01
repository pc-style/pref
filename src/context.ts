import type { FileChange } from "./types";

interface ContextBundle {
  change: FileChange;
  relatedFiles: Array<{ path: string; content: string; relation: string }>;
}

// Extract local import paths from TypeScript/JavaScript content
function extractImports(content: string): string[] {
  const imports: string[] = [];
  const patterns = [
    /import\s+.*?\s+from\s+["'](\.[^"']+)["']/g,
    /import\s*\(\s*["'](\.[^"']+)["']\s*\)/g,
    /require\s*\(\s*["'](\.[^"']+)["']\s*\)/g,
  ];

  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(content)) !== null) {
      imports.push(match[1]);
    }
  }

  return imports;
}

// Resolve an import path to an actual file
async function resolveImport(root: string, fromFile: string, importPath: string): Promise<string | null> {
  const dir = fromFile.split("/").slice(0, -1).join("/");
  const base = `${root}/${dir}/${importPath}`;

  const extensions = ["", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx", "/index.js"];

  for (const ext of extensions) {
    const fullPath = base + ext;
    const file = Bun.file(fullPath);
    if (await file.exists()) {
      return fullPath.replace(`${root}/`, "");
    }
  }

  return null;
}

// Find sibling test and type files
async function findSiblings(root: string, filePath: string): Promise<string[]> {
  const siblings: string[] = [];
  const dir = filePath.split("/").slice(0, -1).join("/");
  const name = filePath.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "";

  const candidates = [
    `${dir}/${name}.test.ts`,
    `${dir}/${name}.spec.ts`,
    `${dir}/${name}.test.tsx`,
    `${dir}/${name}.types.ts`,
    `${dir}/index.ts`,
  ];

  for (const candidate of candidates) {
    if (candidate === filePath) continue;
    const file = Bun.file(`${root}/${candidate}`);
    if (await file.exists()) {
      siblings.push(candidate);
    }
  }

  return siblings;
}

// Build context bundle with related files for a change
export async function buildContext(
  root: string,
  change: FileChange,
  maxRelatedFiles: number = 5,
  maxFileSize: number = 10000,
): Promise<ContextBundle> {
  const relatedFiles: ContextBundle["relatedFiles"] = [];
  const seen = new Set<string>([change.path]);

  // 1. Resolve imports
  const imports = extractImports(change.content);

  for (const imp of imports) {
    if (relatedFiles.length >= maxRelatedFiles) break;

    const resolved = await resolveImport(root, change.path, imp);
    if (!resolved || seen.has(resolved)) continue;

    seen.add(resolved);
    const file = Bun.file(`${root}/${resolved}`);
    const content = await file.text();

    if (content.length <= maxFileSize) {
      relatedFiles.push({ path: resolved, content, relation: "import" });
    }
  }

  // 2. Find siblings (tests, types, index)
  const siblings = await findSiblings(root, change.path);

  for (const sibling of siblings) {
    if (relatedFiles.length >= maxRelatedFiles) break;
    if (seen.has(sibling)) continue;

    seen.add(sibling);
    const file = Bun.file(`${root}/${sibling}`);
    const content = await file.text();

    if (content.length <= maxFileSize) {
      relatedFiles.push({ path: sibling, content, relation: "sibling" });
    }
  }

  return { change, relatedFiles };
}

// Format context bundle into a prompt section
export function formatContext(bundle: ContextBundle): string {
  if (bundle.relatedFiles.length === 0) return "";

  const sections = bundle.relatedFiles.map(
    (f) => `--- ${f.path} (${f.relation}) ---\n\`\`\`\n${f.content}\n\`\`\``
  );

  return `\nRELATED FILES (for context — check consistency):\n${sections.join("\n\n")}`;
}
