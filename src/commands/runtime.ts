import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getBooleanFlag, type ParsedArgs } from "../lib/args.js";
import {
  detectProjectPackageManager,
  getCommandVersion,
  runPackageScript,
  runWorkspaceScript,
} from "../lib/pm.js";
import {
  discoverLocalModuleDirs,
  findProjectRoot,
  getZayConfigPath,
  listRegisteredConfigModules,
  readDotEnv,
} from "../lib/project.js";

export const CLI_VERSION = "0.1.0";

export async function runDevCommand(): Promise<void> {
  const projectRoot = findProjectRoot();
  if (!projectRoot) {
    throw new Error("Not inside a ZayJS project (could not find zay.config.ts).");
  }
  const pm = detectProjectPackageManager(projectRoot);
  console.log(`Starting ZayJS development server via ${pm}...`);
  const code = await runPackageScript(pm, "dev:server", projectRoot);
  if (code !== 0) {
    process.exit(code);
  }
}

export async function runBuildCommand(): Promise<void> {
  const projectRoot = findProjectRoot();
  if (!projectRoot) {
    throw new Error("Not inside a ZayJS project (could not find zay.config.ts).");
  }
  const pm = detectProjectPackageManager(projectRoot);
  console.log(`Building ZayJS workspace via ${pm}...`);
  const code = await runPackageScript(pm, "build", projectRoot);
  if (code !== 0) {
    throw new Error(`Build failed (exit code ${code}).`);
  }
}

export async function runStartCommand(): Promise<void> {
  const projectRoot = findProjectRoot();
  if (!projectRoot) {
    throw new Error("Not inside a ZayJS project (could not find zay.config.ts).");
  }
  const pm = detectProjectPackageManager(projectRoot);
  console.log(`Starting ZayJS production server via ${pm}...`);
  const code = await runWorkspaceScript(pm, "@zay/server", "start", projectRoot);
  if (code !== 0) {
    process.exit(code);
  }
}

export async function runInfoCommand(): Promise<void> {
  const projectRoot = findProjectRoot();
  const nodeVersion = process.version;
  const pnpmVersion = getCommandVersion("pnpm");
  const npmVersion = getCommandVersion("npm");

  console.log(`ZayJS CLI:        v${CLI_VERSION}`);
  console.log(`Node.js:          ${nodeVersion}`);
  console.log(`pnpm:             ${pnpmVersion ?? "not installed"}`);
  console.log(`npm:              ${npmVersion ?? "not installed"}`);

  if (!projectRoot) {
    console.log("Project:          (not inside a ZayJS project)");
    return;
  }

  const pm = detectProjectPackageManager(projectRoot);
  const configPath = getZayConfigPath(projectRoot);
  const registered = listRegisteredConfigModules(projectRoot);
  const localDirs = discoverLocalModuleDirs(projectRoot);

  console.log(`Project root:     ${projectRoot}`);
  console.log(`Package manager:  ${pm}`);
  console.log(`Config file:      ${configPath ?? "missing"}`);
  console.log(`Modules:          ${registered.length} registered, ${localDirs.length} local`);

  const metaPath = join(projectRoot, "zay.project.json");
  if (existsSync(metaPath)) {
    try {
      const meta = JSON.parse(readFileSync(metaPath, "utf8")) as {
        frameworkSource?: string;
        frameworkRef?: string;
      };
      if (meta.frameworkSource) {
        console.log(`Framework source: ${meta.frameworkSource}`);
      }
    } catch {
      // Ignore malformed metadata
    }
  }
}

export async function runDoctorCommand(parsed: ParsedArgs): Promise<void> {
  if (getBooleanFlag(parsed.flags, "help")) {
    console.log("Usage: zay doctor — Verify Node.js, package manager, config, and database setup");
    return;
  }

  let failures = 0;
  const check = (ok: boolean, label: string, detail: string) => {
    console.log(`  [${ok ? "OK" : "FAIL"}] ${label}: ${detail}`);
    if (!ok) failures++;
  };

  console.log("ZayJS Doctor\n");

  const major = Number(process.versions.node.split(".")[0]);
  check(major >= 22, "Node.js", `${process.version} (requires >=22.0.0)`);

  const pnpmVer = getCommandVersion("pnpm");
  const npmVer = getCommandVersion("npm");
  check(
    Boolean(pnpmVer || npmVer),
    "Package manager",
    `pnpm=${pnpmVer ?? "none"}, npm=${npmVer ?? "none"}`,
  );

  const projectRoot = findProjectRoot();
  check(Boolean(projectRoot), "ZayJS project", projectRoot ?? "zay.config.ts not found in cwd");

  if (projectRoot) {
    const hasPnpmLock = existsSync(join(projectRoot, "pnpm-lock.yaml"));
    const hasNpmLock = existsSync(join(projectRoot, "package-lock.json"));
    check(
      !(hasPnpmLock && hasNpmLock),
      "Lockfile hygiene",
      hasPnpmLock && hasNpmLock
        ? "Both pnpm-lock.yaml and package-lock.json exist; remove one"
        : hasPnpmLock
          ? "pnpm-lock.yaml"
          : hasNpmLock
            ? "package-lock.json"
            : "no lockfile yet (run install)",
    );

    const env = readDotEnv(projectRoot);
    const dbUrl = process.env.DATABASE_URL ?? env.DATABASE_URL;
    check(Boolean(dbUrl), "DATABASE_URL", dbUrl ? "configured" : "missing in .env or environment");
  }

  if (failures > 0) {
    throw new Error(`Doctor found ${failures} issue(s).`);
  }
  console.log("\nAll checks passed.");
}
