import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { getBooleanFlag, getStringFlag, type ParsedArgs, toSlug } from "../lib/args.js";
import {
  DEFAULT_FRAMEWORK_REF,
  DEFAULT_FRAMEWORK_REPO,
  fetchFrameworkStarter,
} from "../lib/github.js";
import {
  configureWorkspaceForPackageManager,
  resolveNewProjectPackageManager,
  runInteractiveCommand,
} from "../lib/pm.js";

export async function runNewCommand(parsed: ParsedArgs): Promise<void> {
  const projectArg = parsed.positionals[0];
  if (!projectArg || getBooleanFlag(parsed.flags, "help")) {
    console.log(`Usage: zay new <project-name> [options]

Options:
  --package-manager, --pm <pnpm|npm>  Package manager to configure (default: pnpm)
  --ref, --version <tag|sha>          Pinned ZayJS GitHub release tag or commit SHA (default: ${DEFAULT_FRAMEWORK_REF})
  --repo <owner/name>                 Framework GitHub repository (default: ${DEFAULT_FRAMEWORK_REPO})
  --from-local <path>                 Copy framework starter from a local directory (offline/CI)
  --skip-install                      Skip installing dependencies after scaffolding

Examples:
  zay new my-store
  zay new my-store --package-manager npm
  zay new my-store --ref v0.1.0-beta.1
`);
    process.exit(projectArg ? 0 : 1);
  }

  const targetDir = resolve(process.cwd(), projectArg);
  const projectName = toSlug(basename(targetDir)) || "zay-store";
  const pm = resolveNewProjectPackageManager(
    getStringFlag(parsed.flags, "package-manager", "pm"),
  );
  const ref = getStringFlag(parsed.flags, "ref", "version") ?? DEFAULT_FRAMEWORK_REF;
  const repo = getStringFlag(parsed.flags, "repo") ?? DEFAULT_FRAMEWORK_REPO;
  const fromLocal = getStringFlag(parsed.flags, "from-local");
  const skipInstall = getBooleanFlag(parsed.flags, "skip-install");

  console.log(`\nCreating ZayJS project "${projectName}" in ${targetDir}`);
  console.log(`  Framework:       ${fromLocal ? `local (${fromLocal})` : `github:${repo}@${ref}`}`);
  console.log(`  Package manager: ${pm}\n`);

  const fetched = await fetchFrameworkStarter({
    targetDir,
    repo,
    ref,
    fromLocal,
  });

  // Update root package.json metadata for the merchant project
  const rootPkgPath = join(targetDir, "package.json");
  if (existsSync(rootPkgPath)) {
    const pkg = JSON.parse(readFileSync(rootPkgPath, "utf8")) as Record<string, unknown>;
    pkg.name = projectName;
    pkg.private = true;
    // Remove docs/create-module/create-plugin from project build script
    const scripts = (pkg.scripts ?? {}) as Record<string, string>;
    delete scripts["dev:docs"];
    if (typeof scripts.build === "string") {
      scripts.build = scripts.build
        .split(" && ")
        .filter(
          (step) =>
            !step.includes("@zay/docs") &&
            !step.includes("create-zay-module") &&
            !step.includes("create-zay-plugin"),
        )
        .join(" && ");
    }
    pkg.scripts = scripts;
    writeFileSync(rootPkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");
  }

  // Ensure src/modules directory exists for private custom business modules
  mkdirSync(join(targetDir, "src", "modules"), { recursive: true });

  // Copy .env.example -> .env if .env does not already exist
  const envExamplePath = join(targetDir, ".env.example");
  const envPath = join(targetDir, ".env");
  if (existsSync(envExamplePath) && !existsSync(envPath)) {
    copyFileSync(envExamplePath, envPath);
  }

  // Record ZayJS project metadata for `zay info` and `zay doctor`
  writeFileSync(
    join(targetDir, "zay.project.json"),
    `${JSON.stringify(
      {
        name: projectName,
        frameworkSource: fetched.source,
        frameworkRef: fetched.ref,
        packageManager: pm,
        createdAt: new Date().toISOString(),
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  // Configure workspace for pnpm or npm (avoids multiple lockfiles)
  configureWorkspaceForPackageManager(targetDir, pm);

  if (!skipInstall) {
    console.log(`Installing dependencies with ${pm}...`);
    const installArgs = pm === "pnpm" ? ["install", "--no-frozen-lockfile"] : ["install"];
    const code = await runInteractiveCommand(pm, installArgs, targetDir);
    if (code !== 0) {
      throw new Error(
        `Dependency installation failed (${pm} exited with code ${code}).\n` +
          `Inspect the error above and re-run "${pm} install" inside ${projectArg}.`,
      );
    }
  } else {
    console.log("Skipped dependency installation (--skip-install).");
  }

  console.log(`\nZayJS project "${projectName}" is ready!\n`);
  console.log("Next steps:");
  console.log(`  cd ${projectArg}`);
  if (skipInstall) {
    console.log(`  ${pm} install`);
  }
  console.log("  # Configure DATABASE_URL in .env, then run:");
  console.log("  zay db migrate");
  console.log("  zay module create loyalty --private");
  console.log("  zay dev\n");
}
