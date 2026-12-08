import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export interface RegisteredModuleEntry {
  resolve: string;
}

/**
 * Walks upward from `startDir` to locate the nearest ZayJS project root
 * containing `zay.config.ts` or `zay.config.js`.
 */
export function findProjectRoot(startDir = process.cwd()): string | null {
  let current = resolve(startDir);
  while (true) {
    if (
      existsSync(join(current, "zay.config.ts")) ||
      existsSync(join(current, "zay.config.js")) ||
      existsSync(join(current, "zay.config.mjs"))
    ) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export function getZayConfigPath(projectRoot: string): string | null {
  for (const name of ["zay.config.ts", "zay.config.js", "zay.config.mjs"]) {
    const full = join(projectRoot, name);
    if (existsSync(full)) return full;
  }
  return null;
}

/**
 * Parses `modules: [...]` entries declared via `{ resolve: "..." }` in `zay.config.ts`.
 */
export function listRegisteredConfigModules(projectRoot: string): RegisteredModuleEntry[] {
  const configPath = getZayConfigPath(projectRoot);
  if (!configPath) return [];
  const src = readFileSync(configPath, "utf8");
  const modulesSectionMatch = /modules\s*:\s*\[([\s\S]*?)\]/m.exec(src);
  if (!modulesSectionMatch?.[1]) return [];

  // Strip line comments so commented-out examples are not treated as active modules
  const uncommented = modulesSectionMatch[1].replace(/\/\/[^\n]*/g, "");
  const entries: RegisteredModuleEntry[] = [];
  for (const m of uncommented.matchAll(/resolve\s*:\s*["']([^"']+)["']/g)) {
    if (m[1]) entries.push({ resolve: m[1] });
  }
  return entries;
}

/**
 * Registers a module entry (`{ resolve: "<specifier>" }`) inside `zay.config.ts`
 * without disturbing existing plugins or custom modules.
 */
export function registerModuleInZayConfig(
  projectRoot: string,
  moduleResolve: string,
): { updated: boolean; configPath: string | null } {
  const configPath = getZayConfigPath(projectRoot);
  if (!configPath) return { updated: false, configPath: null };

  const src = readFileSync(configPath, "utf8");
  const existing = listRegisteredConfigModules(projectRoot);
  if (existing.some((entry) => entry.resolve === moduleResolve)) {
    return { updated: false, configPath };
  }

  const modulesBlockRegex = /(modules\s*:\s*\[)([\s\S]*?)(\n\s*\])/m;
  const match = modulesBlockRegex.exec(src);
  if (!match) {
    return { updated: false, configPath };
  }

  const entrySnippet = `\n    {\n      resolve: "${moduleResolve}",\n    },`;
  const updatedSrc =
    src.slice(0, match.index) +
    match[1] +
    match[2] +
    entrySnippet +
    match[3] +
    src.slice(match.index + match[0].length);

  writeFileSync(configPath, updatedSrc, "utf8");
  return { updated: true, configPath };
}

/**
 * Discovers local module directories under `src/modules/` and `modules/`.
 */
export function discoverLocalModuleDirs(projectRoot: string): string[] {
  const results: string[] = [];
  for (const base of ["src/modules", "modules"]) {
    const dir = join(projectRoot, base);
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        results.push(full);
      }
    }
  }
  return results;
}

/**
 * Reads a `.env` file into key-value pairs (for `doctor` / `db` commands).
 */
export function readDotEnv(projectRoot: string): Record<string, string> {
  const envPath = join(projectRoot, ".env");
  if (!existsSync(envPath)) return {};
  const out: Record<string, string> = {};
  for (const rawLine of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const value = line
      .slice(eq + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (key) out[key] = value;
  }
  return out;
}
