export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

const VALUE_FLAGS = new Set([
  "package-manager",
  "pm",
  "ref",
  "version",
  "repo",
  "from-local",
  "dir",
  "module",
  "target",
]);

/**
 * Lightweight, zero-dependency CLI argument parser supporting:
 * - `--flag` (boolean)
 * - `--key=value` and `--key value`
 * - `-h`, `-v`, `-p` short flags
 */
export function parseCliArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i] ?? "";
    if (token === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }

    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        const value = token.slice(eqIdx + 1);
        flags[key] = value;
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (VALUE_FLAGS.has(key) && next !== undefined && !next.startsWith("-")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
      continue;
    }

    if (token === "-h") {
      flags.help = true;
      continue;
    }
    if (token === "-v") {
      flags.version = true;
      continue;
    }

    positionals.push(token);
  }

  return { positionals, flags };
}

export function getStringFlag(
  flags: Record<string, string | boolean>,
  ...names: string[]
): string | undefined {
  for (const name of names) {
    const val = flags[name];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

export function getBooleanFlag(
  flags: Record<string, string | boolean>,
  ...names: string[]
): boolean {
  return names.some((name) => flags[name] === true);
}

export function toSlug(name: string): string {
  const unscoped = name.includes("/") ? (name.split("/")[1] ?? name) : name;
  return unscoped
    .replace(/^zay-module-/, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export function toSnake(slug: string): string {
  return slug.replace(/-/g, "_");
}

export function toPascal(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

export function toCamel(slug: string): string {
  const pascal = toPascal(slug);
  return pascal ? pascal.charAt(0).toLowerCase() + pascal.slice(1) : "";
}
