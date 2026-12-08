import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type PackageManager = "pnpm" | "npm";

export function isCommandAvailable(cmd: string): boolean {
  try {
    execFileSync(cmd, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export function getCommandVersion(cmd: string): string | null {
  try {
    return execFileSync(cmd, ["--version"], { encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

/**
 * Detects the active package manager for an existing project directory.
 * Respects existing lockfiles and `package.json#packageManager` to avoid
 * generating multiple lockfiles.
 */
export function detectProjectPackageManager(projectDir: string): PackageManager {
  if (existsSync(join(projectDir, "pnpm-lock.yaml")) || existsSync(join(projectDir, "pnpm-workspace.yaml"))) {
    return "pnpm";
  }
  if (existsSync(join(projectDir, "package-lock.json"))) {
    return "npm";
  }
  const pkgPath = join(projectDir, "package.json");
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { packageManager?: string };
      if (pkg.packageManager?.startsWith("npm@")) return "npm";
      if (pkg.packageManager?.startsWith("pnpm@")) return "pnpm";
    } catch {
      // Ignore malformed package.json
    }
  }
  return isCommandAvailable("pnpm") ? "pnpm" : "npm";
}

/**
 * Resolves the requested package manager for `zay new`, defaulting to `pnpm`
 * when available and falling back with a clear error if explicitly requested
 * but missing.
 */
export function resolveNewProjectPackageManager(requested?: string): PackageManager {
  if (requested) {
    if (requested !== "pnpm" && requested !== "npm") {
      throw new Error(
        `Unsupported package manager "${requested}". Supported values: pnpm, npm.`,
      );
    }
    if (!isCommandAvailable(requested)) {
      throw new Error(
        `Package manager "${requested}" was requested, but "${requested}" is not installed on PATH.`,
      );
    }
    return requested;
  }
  if (isCommandAvailable("pnpm")) return "pnpm";
  if (isCommandAvailable("npm")) return "npm";
  throw new Error("Neither pnpm nor npm was found on PATH. Install Node.js 22+ and pnpm or npm.");
}

/**
 * Adapts an extracted ZayJS workspace for either `pnpm` or `npm` so only a
 * single package manager and lockfile are used.
 *
 * For `npm`, rewrites pnpm's `"workspace:*"` protocol to exact workspace versions
 * (`"0.1.0"`), adds `"workspaces"` to root `package.json`, and removes
 * `pnpm-workspace.yaml` / `pnpm-lock.yaml`.
 */
export function configureWorkspaceForPackageManager(
  projectDir: string,
  pm: PackageManager,
): void {
  const rootPkgPath = join(projectDir, "package.json");
  if (!existsSync(rootPkgPath)) return;

  if (pm === "pnpm") {
    const npmLock = join(projectDir, "package-lock.json");
    if (existsSync(npmLock)) rmSync(npmLock, { force: true });
    return;
  }

  // npm workspace adaptation:
  // 1. Remove pnpm-specific lockfile and workspace manifest to avoid dual lockfiles
  for (const pnpmFile of ["pnpm-lock.yaml", "pnpm-workspace.yaml"]) {
    const full = join(projectDir, pnpmFile);
    if (existsSync(full)) rmSync(full, { force: true });
  }

  // 2. Collect workspace package versions so "workspace:*" rewrites accurately
  const workspaceVersions = new Map<string, string>();
  const workspaceGroups = ["packages", "plugins", "apps"];
  const pkgJsonPaths: string[] = [rootPkgPath];

  for (const group of workspaceGroups) {
    const groupDir = join(projectDir, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir)) {
      const subPkg = join(groupDir, entry, "package.json");
      if (existsSync(subPkg) && statSync(subPkg).isFile()) {
        pkgJsonPaths.push(subPkg);
        const parsed = JSON.parse(readFileSync(subPkg, "utf8")) as {
          name?: string;
          version?: string;
        };
        if (parsed.name) {
          workspaceVersions.set(parsed.name, parsed.version ?? "0.1.0");
        }
      }
    }
  }

  // 3. Rewrite "workspace:*" -> "^<version>" (or exact version) across all workspace manifests
  for (const pkgPath of pkgJsonPaths) {
    const raw = JSON.parse(readFileSync(pkgPath, "utf8")) as Record<string, unknown>;
    for (const field of ["dependencies", "devDependencies", "peerDependencies"] as const) {
      const deps = raw[field] as Record<string, string> | undefined;
      if (!deps) continue;
      for (const [depName, range] of Object.entries(deps)) {
        if (typeof range === "string" && range.startsWith("workspace:")) {
          deps[depName] = workspaceVersions.get(depName) ?? "0.1.0";
        }
      }
    }

    if (pkgPath === rootPkgPath) {
      raw.workspaces = ["packages/*", "plugins/*", "apps/*"];
      delete raw.packageManager;
      // Rewrite root pnpm --filter scripts to npm -w equivalents
      const scripts = raw.scripts as Record<string, string> | undefined;
      if (scripts) {
        scripts["dev:server"] = "npm -w @zay/server run dev";
        scripts["dev:admin"] = "npm -w @zay/admin run dev";
        scripts["dev:storefront"] = "npm -w @zay/storefront run dev";
        scripts["db:generate"] = "npm -w @zay/db run db:generate";
        scripts["db:migrate"] = "npm -w @zay/db run db:migrate";
        scripts["db:seed"] = "npm -w @zay/db run db:seed";
        scripts.typecheck = "npm --workspaces --if-present run typecheck";
        scripts.build = [
          "@zay/config",
          "@zay/utils",
          "@zay/types",
          "@zay/module-sdk",
          "@zay/js-sdk",
          "@zay/db",
          "@zay/core",
          "@zay/queue-bullmq",
          "@zay/admin-sdk",
          "@zay/ui",
          "@zay/server",
          "@zay/admin",
          "@zay/storefront",
        ]
          .map((w) => `npm -w ${w} run build`)
          .join(" && ");
      }
    }

    writeFileSync(pkgPath, `${JSON.stringify(raw, null, 2)}\n`, "utf8");
  }
}

export function runInteractiveCommand(
  cmd: string,
  args: string[],
  cwd: string,
  env?: Record<string, string | undefined>,
): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: "inherit",
      env: { ...process.env, ...env },
    });
    child.on("error", reject);
    child.on("close", (code) => resolvePromise(code ?? 1));
  });
}

export function runPackageScript(
  pm: PackageManager,
  script: string,
  cwd: string,
  extraArgs: string[] = [],
): Promise<number> {
  if (pm === "pnpm") {
    return runInteractiveCommand("pnpm", ["run", script, ...extraArgs], cwd);
  }
  const npmArgs = ["run", script, ...(extraArgs.length > 0 ? ["--", ...extraArgs] : [])];
  return runInteractiveCommand("npm", npmArgs, cwd);
}

export function runWorkspaceScript(
  pm: PackageManager,
  workspaceName: string,
  script: string,
  cwd: string,
): Promise<number> {
  if (pm === "pnpm") {
    return runInteractiveCommand("pnpm", ["--filter", workspaceName, "run", script], cwd);
  }
  return runInteractiveCommand("npm", ["-w", workspaceName, "run", script], cwd);
}
