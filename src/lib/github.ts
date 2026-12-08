import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const DEFAULT_FRAMEWORK_REPO = "mingala-mm/zayjs";
export const DEFAULT_FRAMEWORK_REF = "v0.1.0-beta.1";

const STRIPPED_PATHS = [
  ".git",
  ".github",
  "apps/docs",
  "node_modules",
  ".turbo",
  "packages/create-module",
  "packages/create-plugin",
];

export interface FetchStarterOptions {
  targetDir: string;
  repo?: string;
  ref?: string;
  fromLocal?: string;
}

/**
 * Validates that a GitHub ref is explicitly pinned (tag like `v0.1.0` or commit SHA)
 * unless the user explicitly passed `--ref`.
 */
export function validateFrameworkRef(ref: string): string {
  const cleaned = ref.trim();
  if (!cleaned) {
    throw new Error("Framework ref cannot be empty. Pass a release tag (e.g. v0.1.0) or commit SHA.");
  }
  if (!/^[a-zA-Z0-9._/-]+$/.test(cleaned)) {
    throw new Error(`Invalid GitHub ref "${cleaned}".`);
  }
  return cleaned;
}

/**
 * Downloads a versioned GitHub archive from `mingala-mm/zayjs` (or copies from
 * `--from-local` for offline/CI testing) into `targetDir` and strips monorepo-only
 * files so the resulting project is a clean standalone ZayJS store workspace.
 */
export async function fetchFrameworkStarter(opts: FetchStarterOptions): Promise<{
  source: string;
  ref: string;
}> {
  const repo = opts.repo ?? DEFAULT_FRAMEWORK_REPO;
  const ref = validateFrameworkRef(opts.ref ?? DEFAULT_FRAMEWORK_REF);
  const absTarget = resolve(opts.targetDir);

  if (existsSync(absTarget)) {
    throw new Error(`Target directory already exists: ${absTarget}`);
  }
  mkdirSync(absTarget, { recursive: true });

  if (opts.fromLocal) {
    const absLocal = resolve(opts.fromLocal);
    if (!existsSync(absLocal)) {
      throw new Error(`Local framework source does not exist: ${absLocal}`);
    }
    cpSync(absLocal, absTarget, {
      recursive: true,
      filter: (src) => {
        const rel = src.slice(absLocal.length).replace(/^[/\\]+/, "");
        if (!rel) return true;
        return !STRIPPED_PATHS.some(
          (skip) =>
            rel === skip ||
            rel.startsWith(`${skip}/`) ||
            rel.includes("/node_modules/") ||
            rel.endsWith("/node_modules") ||
            rel.includes("/.next/") ||
            rel.endsWith("/.next") ||
            rel.includes("/dist/") ||
            rel.endsWith("/dist"),
        );
      },
    });
    return { source: `local:${absLocal}`, ref };
  }

  const tarballUrl = `https://codeload.github.com/${repo}/tar.gz/${encodeURIComponent(ref)}`;
  const res = await fetch(tarballUrl, {
    headers: { "User-Agent": "zayjs-cli/0.1.0" },
  });

  if (!res.ok) {
    throw new Error(
      `Failed to download ZayJS starter (${repo}@${ref}): HTTP ${res.status} ${res.statusText}.\n` +
        `URL: ${tarballUrl}\n` +
        `Tip: Verify that release tag/commit "${ref}" exists on https://github.com/${repo}, or pass --ref <tag|sha>.`,
    );
  }

  const archivePath = join(tmpdir(), `zayjs-starter-${Date.now()}.tar.gz`);
  try {
    const buffer = Buffer.from(await res.arrayBuffer());
    writeFileSync(archivePath, buffer);
    execFileSync("tar", ["-xzf", archivePath, "-C", absTarget, "--strip-components=1"], {
      stdio: "pipe",
    });
  } finally {
    if (existsSync(archivePath)) rmSync(archivePath, { force: true });
  }

  for (const rel of STRIPPED_PATHS) {
    const full = join(absTarget, rel);
    if (existsSync(full)) {
      rmSync(full, { recursive: true, force: true });
    }
  }

  return { source: `github:${repo}@${ref}`, ref };
}
