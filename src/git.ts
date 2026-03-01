import type { FileChange } from "./types";

export async function getStagedFiles(root: string): Promise<FileChange[]> {
  const result = await Bun.$`git -C ${root} diff --cached --name-only --diff-filter=ACMR`.text();
  const files = result.trim().split("\n").filter(Boolean);

  const changes = await Promise.all(
    files.map(async (filePath) => {
      const fullPath = `${root}/${filePath}`;
      const file = Bun.file(fullPath);

      if (!(await file.exists())) return null;

      const content = await file.text();
      const diff = await Bun.$`git -C ${root} diff --cached -- ${filePath}`.text();

      return { path: filePath, content, diff } as FileChange;
    }),
  );

  return changes.filter((c): c is FileChange => c !== null);
}

export async function getChangedFiles(root: string): Promise<FileChange[]> {
  const result = await Bun.$`git -C ${root} diff --name-only --diff-filter=ACMR`.text();
  const files = result.trim().split("\n").filter(Boolean);

  const changes = await Promise.all(
    files.map(async (filePath) => {
      const fullPath = `${root}/${filePath}`;
      const file = Bun.file(fullPath);

      if (!(await file.exists())) return null;

      const content = await file.text();
      const diff = await Bun.$`git -C ${root} diff -- ${filePath}`.text();

      return { path: filePath, content, diff } as FileChange;
    }),
  );

  return changes.filter((c): c is FileChange => c !== null);
}

export async function installHook(root: string): Promise<void> {
  const hookPath = `${root}/.git/hooks/pre-commit`;
  const hookContent = `#!/bin/sh
# pref pre-commit hook — taste check before commit
bunx pref check
`;

  await Bun.write(hookPath, hookContent);
  await Bun.$`chmod +x ${hookPath}`;
}

export async function removeHook(root: string): Promise<void> {
  const hookPath = `${root}/.git/hooks/pre-commit`;
  const file = Bun.file(hookPath);

  if (!(await file.exists())) return;

  const content = await file.text();
  if (content.includes("pref")) {
    await Bun.$`rm ${hookPath}`;
  }
}
