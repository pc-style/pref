import type { Analysis } from "./types";

// Hash a string using Bun's built-in crypto
function hashContent(content: string): string {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(content);
  return hasher.digest("hex");
}

// Build a cache key from file content + taste + provider + model
export function buildCacheKey(
  fileContent: string,
  tasteRaw: string,
  provider: string,
  model: string,
): string {
  return hashContent(`${provider}:${model}:${tasteRaw}:${fileContent}`);
}

// Get cached analysis result
export async function getCached(
  cacheDir: string,
  key: string,
): Promise<Analysis | null> {
  const path = `${cacheDir}/${key}.json`;
  const file = Bun.file(path);
  if (!(await file.exists())) return null;

  try {
    const entry = await file.json();
    // Cache entries expire after 24 hours
    if (Date.now() - entry.timestamp > 86400000) return null;
    return entry.analysis;
  } catch {
    return null;
  }
}

// Store analysis result in cache
export async function setCache(
  cacheDir: string,
  key: string,
  analysis: Analysis,
  provider: string,
  model: string,
): Promise<void> {
  // Ensure cache directory exists
  await Bun.$`mkdir -p ${cacheDir}`.quiet();

  const entry = {
    hash: key,
    analysis,
    provider,
    model,
    timestamp: Date.now(),
  };

  await Bun.write(`${cacheDir}/${key}.json`, JSON.stringify(entry, null, 2));
}

// Clear the entire cache
export async function clearCache(cacheDir: string): Promise<number> {
  const glob = new Bun.Glob("*.json");
  let count = 0;

  for await (const file of glob.scan(cacheDir)) {
    await Bun.$`rm ${cacheDir}/${file}`.quiet();
    count++;
  }

  return count;
}
