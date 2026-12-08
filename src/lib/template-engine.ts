import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Resolves the `templates/` directory whether running from `src/` (Vitest/dev)
 * or bundled `dist/cli.js` (installed via `npx github:mingala-mm/zayjs-cli`).
 */
export function resolveTemplatesRoot(): string {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(currentDir, "../templates"),
    resolve(currentDir, "../../templates"),
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  throw new Error(
    `[zay] Could not locate CLI templates directory (checked: ${candidates.join(", ")}).`,
  );
}

/**
 * Renders a `.tmpl` file by replacing `{{token}}` placeholders with exact values.
 */
export function renderTemplateFile(
  relTemplatePath: string,
  vars: Record<string, string>,
): string {
  const fullPath = join(resolveTemplatesRoot(), relTemplatePath);
  const raw = readFileSync(fullPath, "utf8");
  return raw.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (match, key: string) => {
    if (Object.prototype.hasOwnProperty.call(vars, key)) {
      return vars[key] ?? "";
    }
    return match;
  });
}
