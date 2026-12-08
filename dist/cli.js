#!/usr/bin/env node

// src/commands/db.ts
import { existsSync as existsSync3, readdirSync as readdirSync3 } from "fs";
import { join as join3 } from "path";

// src/lib/args.ts
var VALUE_FLAGS = /* @__PURE__ */ new Set([
  "package-manager",
  "pm",
  "ref",
  "version",
  "repo",
  "from-local",
  "dir",
  "module",
  "target"
]);
function parseCliArgs(argv) {
  const positionals = [];
  const flags = {};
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
        if (VALUE_FLAGS.has(key) && next !== void 0 && !next.startsWith("-")) {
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
function getStringFlag(flags, ...names) {
  for (const name of names) {
    const val = flags[name];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return void 0;
}
function getBooleanFlag(flags, ...names) {
  return names.some((name) => flags[name] === true);
}
function toSlug(name) {
  const unscoped = name.includes("/") ? name.split("/")[1] ?? name : name;
  return unscoped.replace(/^zay-module-/, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
}
function toSnake(slug) {
  return slug.replace(/-/g, "_");
}
function toPascal(slug) {
  return slug.split("-").filter(Boolean).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");
}
function toCamel(slug) {
  const pascal = toPascal(slug);
  return pascal ? pascal.charAt(0).toLowerCase() + pascal.slice(1) : "";
}

// src/lib/pm.ts
import { execFileSync, spawn } from "child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "fs";
import { join } from "path";
function isCommandAvailable(cmd) {
  try {
    execFileSync(cmd, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
function getCommandVersion(cmd) {
  try {
    return execFileSync(cmd, ["--version"], { encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}
function detectProjectPackageManager(projectDir) {
  if (existsSync(join(projectDir, "pnpm-lock.yaml")) || existsSync(join(projectDir, "pnpm-workspace.yaml"))) {
    return "pnpm";
  }
  if (existsSync(join(projectDir, "package-lock.json"))) {
    return "npm";
  }
  const pkgPath = join(projectDir, "package.json");
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      if (pkg.packageManager?.startsWith("npm@")) return "npm";
      if (pkg.packageManager?.startsWith("pnpm@")) return "pnpm";
    } catch {
    }
  }
  return isCommandAvailable("pnpm") ? "pnpm" : "npm";
}
function resolveNewProjectPackageManager(requested) {
  if (requested) {
    if (requested !== "pnpm" && requested !== "npm") {
      throw new Error(
        `Unsupported package manager "${requested}". Supported values: pnpm, npm.`
      );
    }
    if (!isCommandAvailable(requested)) {
      throw new Error(
        `Package manager "${requested}" was requested, but "${requested}" is not installed on PATH.`
      );
    }
    return requested;
  }
  if (isCommandAvailable("pnpm")) return "pnpm";
  if (isCommandAvailable("npm")) return "npm";
  throw new Error("Neither pnpm nor npm was found on PATH. Install Node.js 22+ and pnpm or npm.");
}
function configureWorkspaceForPackageManager(projectDir, pm) {
  const rootPkgPath = join(projectDir, "package.json");
  if (!existsSync(rootPkgPath)) return;
  if (pm === "pnpm") {
    const npmLock = join(projectDir, "package-lock.json");
    if (existsSync(npmLock)) rmSync(npmLock, { force: true });
    return;
  }
  for (const pnpmFile of ["pnpm-lock.yaml", "pnpm-workspace.yaml"]) {
    const full = join(projectDir, pnpmFile);
    if (existsSync(full)) rmSync(full, { force: true });
  }
  const workspaceVersions = /* @__PURE__ */ new Map();
  const workspaceGroups = ["packages", "plugins", "apps"];
  const pkgJsonPaths = [rootPkgPath];
  for (const group of workspaceGroups) {
    const groupDir = join(projectDir, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir)) {
      const subPkg = join(groupDir, entry, "package.json");
      if (existsSync(subPkg) && statSync(subPkg).isFile()) {
        pkgJsonPaths.push(subPkg);
        const parsed = JSON.parse(readFileSync(subPkg, "utf8"));
        if (parsed.name) {
          workspaceVersions.set(parsed.name, parsed.version ?? "0.1.0");
        }
      }
    }
  }
  for (const pkgPath of pkgJsonPaths) {
    const raw = JSON.parse(readFileSync(pkgPath, "utf8"));
    for (const field of ["dependencies", "devDependencies", "peerDependencies"]) {
      const deps = raw[field];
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
      const scripts = raw.scripts;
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
          "@zay/storefront"
        ].map((w) => `npm -w ${w} run build`).join(" && ");
      }
    }
    writeFileSync(pkgPath, `${JSON.stringify(raw, null, 2)}
`, "utf8");
  }
}
function runInteractiveCommand(cmd, args, cwd, env) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: "inherit",
      env: { ...process.env, ...env }
    });
    child.on("error", reject);
    child.on("close", (code) => resolvePromise(code ?? 1));
  });
}
function runPackageScript(pm, script, cwd, extraArgs = []) {
  if (pm === "pnpm") {
    return runInteractiveCommand("pnpm", ["run", script, ...extraArgs], cwd);
  }
  const npmArgs = ["run", script, ...extraArgs.length > 0 ? ["--", ...extraArgs] : []];
  return runInteractiveCommand("npm", npmArgs, cwd);
}
function runWorkspaceScript(pm, workspaceName, script, cwd) {
  if (pm === "pnpm") {
    return runInteractiveCommand("pnpm", ["--filter", workspaceName, "run", script], cwd);
  }
  return runInteractiveCommand("npm", ["-w", workspaceName, "run", script], cwd);
}

// src/lib/project.ts
import { existsSync as existsSync2, readdirSync as readdirSync2, readFileSync as readFileSync2, statSync as statSync2, writeFileSync as writeFileSync2 } from "fs";
import { dirname, join as join2, resolve } from "path";
function findProjectRoot(startDir = process.cwd()) {
  let current = resolve(startDir);
  while (true) {
    if (existsSync2(join2(current, "zay.config.ts")) || existsSync2(join2(current, "zay.config.js")) || existsSync2(join2(current, "zay.config.mjs"))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}
function getZayConfigPath(projectRoot) {
  for (const name of ["zay.config.ts", "zay.config.js", "zay.config.mjs"]) {
    const full = join2(projectRoot, name);
    if (existsSync2(full)) return full;
  }
  return null;
}
function listRegisteredConfigModules(projectRoot) {
  const configPath = getZayConfigPath(projectRoot);
  if (!configPath) return [];
  const src = readFileSync2(configPath, "utf8");
  const modulesSectionMatch = /modules\s*:\s*\[([\s\S]*?)\]/m.exec(src);
  if (!modulesSectionMatch?.[1]) return [];
  const uncommented = modulesSectionMatch[1].replace(/\/\/[^\n]*/g, "");
  const entries = [];
  for (const m of uncommented.matchAll(/resolve\s*:\s*["']([^"']+)["']/g)) {
    if (m[1]) entries.push({ resolve: m[1] });
  }
  return entries;
}
function registerModuleInZayConfig(projectRoot, moduleResolve) {
  const configPath = getZayConfigPath(projectRoot);
  if (!configPath) return { updated: false, configPath: null };
  const src = readFileSync2(configPath, "utf8");
  const existing = listRegisteredConfigModules(projectRoot);
  if (existing.some((entry) => entry.resolve === moduleResolve)) {
    return { updated: false, configPath };
  }
  const modulesBlockRegex = /(modules\s*:\s*\[)([\s\S]*?)(\n\s*\])/m;
  const match = modulesBlockRegex.exec(src);
  if (!match) {
    return { updated: false, configPath };
  }
  const entrySnippet = `
    {
      resolve: "${moduleResolve}",
    },`;
  const updatedSrc = src.slice(0, match.index) + match[1] + match[2] + entrySnippet + match[3] + src.slice(match.index + match[0].length);
  writeFileSync2(configPath, updatedSrc, "utf8");
  return { updated: true, configPath };
}
function discoverLocalModuleDirs(projectRoot) {
  const results = [];
  for (const base of ["src/modules", "modules"]) {
    const dir = join2(projectRoot, base);
    if (!existsSync2(dir)) continue;
    for (const entry of readdirSync2(dir)) {
      const full = join2(dir, entry);
      if (statSync2(full).isDirectory()) {
        results.push(full);
      }
    }
  }
  return results;
}
function readDotEnv(projectRoot) {
  const envPath = join2(projectRoot, ".env");
  if (!existsSync2(envPath)) return {};
  const out = {};
  for (const rawLine of readFileSync2(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (key) out[key] = value;
  }
  return out;
}

// src/commands/db.ts
async function runDbCommand(parsed) {
  const subcommand = parsed.positionals[0];
  if (!subcommand || getBooleanFlag(parsed.flags, "help")) {
    console.log(`Usage: zay db <subcommand>

Subcommands:
  migrate   Run pending PostgreSQL Drizzle migrations (@zay/db)
  status    Inspect DATABASE_URL and local SQL migration files
  seed      Run the ZayJS database seed script (@zay/db)
`);
    process.exit(subcommand ? 0 : 1);
  }
  const projectRoot = findProjectRoot();
  if (!projectRoot) {
    throw new Error("Not inside a ZayJS project (could not find zay.config.ts).");
  }
  const pm = detectProjectPackageManager(projectRoot);
  const dotEnv = readDotEnv(projectRoot);
  const databaseUrl = process.env.DATABASE_URL ?? dotEnv.DATABASE_URL;
  if (subcommand === "status") {
    const migrationsDir = join3(projectRoot, "packages", "db", "drizzle");
    const sqlFiles = existsSync3(migrationsDir) ? readdirSync3(migrationsDir).filter((f) => f.endsWith(".sql")).sort() : [];
    console.log(`Project root:     ${projectRoot}`);
    console.log(`Package manager:  ${pm}`);
    console.log(`DATABASE_URL:     ${databaseUrl ? "configured" : "NOT SET (set in .env)"}`);
    console.log(`Core migrations:  ${sqlFiles.length} SQL file(s) in packages/db/drizzle`);
    for (const file of sqlFiles) {
      console.log(`  - ${file}`);
    }
    return;
  }
  if (subcommand === "migrate") {
    if (!databaseUrl) {
      throw new Error(
        "DATABASE_URL is not set. Configure DATABASE_URL in .env before running `zay db migrate`."
      );
    }
    console.log(`Running ZayJS database migrations via ${pm}...`);
    const code = await runPackageScript(pm, "db:migrate", projectRoot);
    if (code !== 0) {
      throw new Error(`Database migration failed (exit code ${code}).`);
    }
    return;
  }
  if (subcommand === "seed") {
    if (!databaseUrl) {
      throw new Error(
        "DATABASE_URL is not set. Configure DATABASE_URL in .env before running `zay db seed`."
      );
    }
    console.log(`Running ZayJS database seed via ${pm}...`);
    const code = await runPackageScript(pm, "db:seed", projectRoot);
    if (code !== 0) {
      throw new Error(`Database seed failed (exit code ${code}).`);
    }
    return;
  }
  throw new Error(`Unknown "zay db" subcommand "${subcommand}". Run "zay db --help".`);
}

// src/commands/generate.ts
import { existsSync as existsSync5, mkdirSync, writeFileSync as writeFileSync3 } from "fs";
import { dirname as dirname3, join as join5, relative } from "path";

// src/lib/template-engine.ts
import { existsSync as existsSync4, readFileSync as readFileSync3 } from "fs";
import { dirname as dirname2, join as join4, resolve as resolve2 } from "path";
import { fileURLToPath } from "url";
function resolveTemplatesRoot() {
  const currentDir = dirname2(fileURLToPath(import.meta.url));
  const candidates = [
    resolve2(currentDir, "../templates"),
    resolve2(currentDir, "../../templates")
  ];
  for (const dir of candidates) {
    if (existsSync4(dir)) return dir;
  }
  throw new Error(
    `[zay] Could not locate CLI templates directory (checked: ${candidates.join(", ")}).`
  );
}
function renderTemplateFile(relTemplatePath, vars) {
  const fullPath = join4(resolveTemplatesRoot(), relTemplatePath);
  const raw = readFileSync3(fullPath, "utf8");
  return raw.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (match, key) => {
    if (Object.prototype.hasOwnProperty.call(vars, key)) {
      return vars[key] ?? "";
    }
    return match;
  });
}

// src/commands/generate.ts
var GENERATOR_SPECS = {
  service: {
    template: "generate/service.ts.tmpl",
    outputPath: (slug) => `services/${slug}.service.ts`
  },
  workflow: {
    template: "generate/workflow.ts.tmpl",
    outputPath: (slug) => `workflows/${slug}.workflow.ts`
  },
  subscriber: {
    template: "generate/subscriber.ts.tmpl",
    outputPath: (slug) => `subscribers/${slug}.subscriber.ts`
  },
  api: {
    template: "generate/api.ts.tmpl",
    outputPath: (slug) => `routes/${slug}.routes.ts`
  },
  "admin-page": {
    template: "generate/admin-page.tsx.tmpl",
    outputPath: (slug) => `admin/${slug}.page.tsx`
  }
};
async function runGenerateCommand(parsed) {
  const kind = parsed.positionals[0];
  const name = parsed.positionals[1];
  const validKinds = ["service", "workflow", "subscriber", "api", "admin-page"];
  if (!kind || !name || !validKinds.includes(kind) || getBooleanFlag(parsed.flags, "help")) {
    console.log(`Usage: zay generate <type> <name> [--module <module-slug>]

Types:
  service      Generate a ModuleDatabaseAccess-backed service class
  workflow     Generate a Saga workflow definition with compensation stub
  subscriber   Generate an EventBusLike event subscriber
  api          Generate a Hono router using respond.* and RBAC permission guard
  admin-page   Generate an @zay/admin-sdk admin route extension

Examples:
  zay generate service loyalty
  zay generate workflow create-order --module orders
  zay generate subscriber order-created
  zay generate api loyalty
  zay generate admin-page loyalty
`);
    process.exit(kind && name ? 0 : 1);
  }
  const projectRoot = findProjectRoot() ?? process.cwd();
  const moduleFlag = getStringFlag(parsed.flags, "module");
  const baseDir = moduleFlag ? join5(projectRoot, "src", "modules", toSlug(moduleFlag), "src") : join5(projectRoot, "src", "generated");
  const slug = toSlug(name);
  const vars = {
    slug,
    snake: toSnake(slug),
    pascal: toPascal(slug),
    camel: toCamel(slug),
    eventName: slug.replace(/-/g, ".")
  };
  const spec = GENERATOR_SPECS[kind];
  const absPath = join5(baseDir, spec.outputPath(slug));
  if (existsSync5(absPath)) {
    throw new Error(`Target file already exists: ${absPath}`);
  }
  mkdirSync(dirname3(absPath), { recursive: true });
  writeFileSync3(absPath, renderTemplateFile(spec.template, vars), "utf8");
  console.log(`Generated ${kind}: ${relative(projectRoot, absPath)}`);
}

// src/commands/module.ts
import { existsSync as existsSync6, mkdirSync as mkdirSync2, readFileSync as readFileSync4, writeFileSync as writeFileSync4 } from "fs";
import { dirname as dirname4, join as join6, relative as relative2, resolve as resolve3 } from "path";

// src/lib/module-templates.ts
function renderModuleFiles(opts) {
  const tablePrefix = `mod_${opts.snake}_`;
  const tableName = `${tablePrefix}records`;
  const vars = {
    packageName: opts.packageName,
    slug: opts.slug,
    snake: opts.snake,
    pascalName: opts.pascalName,
    camelName: opts.camelName,
    distribution: opts.distribution,
    tablePrefix,
    tableName
  };
  const files = {
    "src/migrations/0001_init.ts": renderTemplateFile("module/src/migrations/0001_init.ts.tmpl", vars),
    "src/service.ts": renderTemplateFile("module/src/service.ts.tmpl", vars),
    "src/routes.ts": renderTemplateFile("module/src/routes.ts.tmpl", vars),
    "src/index.ts": renderTemplateFile("module/src/index.ts.tmpl", vars)
  };
  if (opts.distribution === "public") {
    files["package.json"] = renderTemplateFile("module/package.json.tmpl", vars);
    files["tsconfig.json"] = renderTemplateFile("module/tsconfig.json.tmpl", vars);
    files["tsup.config.ts"] = renderTemplateFile("module/tsup.config.ts.tmpl", vars);
  }
  return files;
}

// src/commands/module.ts
function validateModuleDirectory(modDir) {
  const issues = [];
  const indexTs = join6(modDir, "src", "index.ts");
  const indexJs = join6(modDir, "dist", "index.js");
  const pkgJsonPath = join6(modDir, "package.json");
  let name = modDir.split("/").pop() ?? "unknown";
  let distribution = "private";
  let tablePrefix = null;
  if (!existsSync6(indexTs) && !existsSync6(indexJs)) {
    issues.push({
      level: "error",
      message: "Missing module entry point (expected src/index.ts or dist/index.js)."
    });
  }
  if (existsSync6(indexTs)) {
    const src = readFileSync4(indexTs, "utf8");
    if (!src.includes("defineModule")) {
      issues.push({
        level: "error",
        message: "src/index.ts does not call defineModule() from @zay/module-sdk."
      });
    }
    if (src.includes("@zay/core/internal") || src.includes("@zay/db/internal")) {
      issues.push({
        level: "error",
        message: "Module imports forbidden framework internals (@zay/core/internal or @zay/db/internal)."
      });
    }
    const nameMatch = /name\s*:\s*["']([^"']+)["']/.exec(src);
    if (nameMatch?.[1]) name = nameMatch[1];
    const distMatch = /distribution\s*:\s*["'](private|public)["']/.exec(src);
    if (distMatch?.[1]) distribution = distMatch[1];
    const prefixMatch = /tablePrefix\s*:\s*["']([^"']+)["']/.exec(src);
    if (prefixMatch?.[1]) {
      tablePrefix = prefixMatch[1];
      if (!/^[a-z][a-z0-9_]*_$/.test(tablePrefix)) {
        issues.push({
          level: "error",
          message: `Invalid tablePrefix "${tablePrefix}" (must match ^[a-z][a-z0-9_]*_$).`
        });
      }
    }
  }
  const routesTs = join6(modDir, "src", "routes.ts");
  if (existsSync6(routesTs)) {
    const routesSrc = readFileSync4(routesTs, "utf8");
    if (routesSrc.includes("c.json(")) {
      issues.push({
        level: "warn",
        message: "src/routes.ts uses raw c.json(); prefer respond.ok()/respond.created()/respond.error() from @zay/module-sdk."
      });
    }
  }
  if (distribution === "public") {
    if (!existsSync6(pkgJsonPath)) {
      issues.push({
        level: "error",
        message: "Public module is missing package.json."
      });
    } else {
      const pkg = JSON.parse(readFileSync4(pkgJsonPath, "utf8"));
      if (!pkg.exports) {
        issues.push({
          level: "error",
          message: 'Public module package.json must declare an explicit "exports" map.'
        });
      }
    }
  }
  return { name, distribution, tablePrefix, issues };
}
async function runModuleCommand(parsed) {
  const subcommand = parsed.positionals[0];
  if (!subcommand || getBooleanFlag(parsed.flags, "help")) {
    console.log(`Usage: zay module <subcommand> [options]

Subcommands:
  create <name> [--private|--public] [--dir <path>]  Scaffold a ZayJS business module
  list                                               List registered & local modules
  inspect <name>                                     Inspect a module's manifest & files
  validate [name]                                    Validate module contract & boundaries
`);
    process.exit(subcommand ? 0 : 1);
  }
  const projectRoot = findProjectRoot() ?? process.cwd();
  if (subcommand === "create") {
    const rawName = parsed.positionals[1];
    if (!rawName) {
      throw new Error("Usage: zay module create <name> [--private|--public]");
    }
    const isPublic = getBooleanFlag(parsed.flags, "public");
    const distribution = isPublic ? "public" : "private";
    const slug = toSlug(rawName);
    if (!slug) {
      throw new Error(`Invalid module name "${rawName}".`);
    }
    const snake = toSnake(slug);
    const pascalName = toPascal(slug);
    const camelName = toCamel(slug);
    const customDir = getStringFlag(parsed.flags, "dir", "target");
    const targetDir = customDir ? resolve3(projectRoot, customDir) : distribution === "private" ? join6(projectRoot, "src", "modules", slug) : join6(projectRoot, "modules", slug);
    if (existsSync6(targetDir)) {
      throw new Error(`Module directory already exists: ${targetDir}`);
    }
    const files = renderModuleFiles({
      packageName: rawName,
      slug,
      snake,
      pascalName,
      camelName,
      distribution
    });
    for (const [relPath, content] of Object.entries(files)) {
      const abs = join6(targetDir, relPath);
      mkdirSync2(dirname4(abs), { recursive: true });
      writeFileSync4(abs, content, "utf8");
    }
    const relFromRoot = `./${relative2(projectRoot, targetDir).replace(/\\/g, "/")}`;
    const reg = registerModuleInZayConfig(projectRoot, relFromRoot);
    console.log(`Created ${distribution} ZayJS module "${rawName}" at ${targetDir}`);
    if (reg.updated && reg.configPath) {
      console.log(`Registered "${relFromRoot}" in ${relative2(projectRoot, reg.configPath)}`);
    } else if (reg.configPath) {
      console.log(`Module "${relFromRoot}" already registered in ${relative2(projectRoot, reg.configPath)}`);
    } else {
      console.log(`Note: No zay.config.ts found in ${projectRoot}; register "${relFromRoot}" manually.`);
    }
    return;
  }
  if (subcommand === "list") {
    const registered = listRegisteredConfigModules(projectRoot);
    const localDirs = discoverLocalModuleDirs(projectRoot);
    console.log("Registered modules (zay.config.ts):");
    if (registered.length === 0) {
      console.log("  (none)");
    } else {
      for (const entry of registered) {
        console.log(`  - ${entry.resolve}`);
      }
    }
    console.log("\nLocal module directories:");
    if (localDirs.length === 0) {
      console.log("  (none)");
    } else {
      for (const dir of localDirs) {
        const info = validateModuleDirectory(dir);
        console.log(
          `  - ${info.name} (${info.distribution}) -> ./${relative2(projectRoot, dir).replace(/\\/g, "/")}`
        );
      }
    }
    return;
  }
  if (subcommand === "inspect") {
    const target = parsed.positionals[1];
    if (!target) {
      throw new Error("Usage: zay module inspect <name>");
    }
    const localDirs = discoverLocalModuleDirs(projectRoot);
    const match = localDirs.find((dir) => {
      const info2 = validateModuleDirectory(dir);
      return info2.name === target || dir.endsWith(`/${target}`);
    });
    if (!match) {
      throw new Error(`Module "${target}" not found in src/modules/ or modules/.`);
    }
    const info = validateModuleDirectory(match);
    console.log(`Module:       ${info.name}`);
    console.log(`Path:         ${match}`);
    console.log(`Distribution: ${info.distribution}`);
    console.log(`Table prefix: ${info.tablePrefix ?? "(default)"}`);
    console.log(`Status:       ${info.issues.filter((i) => i.level === "error").length === 0 ? "valid" : "invalid"}`);
    for (const issue of info.issues) {
      console.log(`  [${issue.level.toUpperCase()}] ${issue.message}`);
    }
    return;
  }
  if (subcommand === "validate") {
    const targetName = parsed.positionals[1];
    let dirs = discoverLocalModuleDirs(projectRoot);
    if (targetName) {
      dirs = dirs.filter((dir) => {
        const info = validateModuleDirectory(dir);
        return info.name === targetName || dir.endsWith(`/${targetName}`);
      });
      if (dirs.length === 0) {
        throw new Error(`Module "${targetName}" not found.`);
      }
    }
    if (dirs.length === 0) {
      console.log("No local modules found under src/modules/ or modules/.");
      return;
    }
    let errorCount = 0;
    for (const dir of dirs) {
      const info = validateModuleDirectory(dir);
      const errs = info.issues.filter((i) => i.level === "error");
      errorCount += errs.length;
      const badge = errs.length === 0 ? "OK" : "FAIL";
      console.log(`[${badge}] ${info.name} (${info.distribution}) \u2014 ${relative2(projectRoot, dir)}`);
      for (const issue of info.issues) {
        console.log(`   [${issue.level.toUpperCase()}] ${issue.message}`);
      }
    }
    if (errorCount > 0) {
      throw new Error(`Module validation failed with ${errorCount} error(s).`);
    }
    console.log(`
Validated ${dirs.length} module(s) successfully.`);
    return;
  }
  throw new Error(`Unknown "zay module" subcommand "${subcommand}". Run "zay module --help".`);
}

// src/commands/new.ts
import { copyFileSync, existsSync as existsSync8, mkdirSync as mkdirSync4, readFileSync as readFileSync5, writeFileSync as writeFileSync6 } from "fs";
import { basename, join as join8, resolve as resolve5 } from "path";

// src/lib/github.ts
import { execFileSync as execFileSync2 } from "child_process";
import { cpSync, existsSync as existsSync7, mkdirSync as mkdirSync3, rmSync as rmSync2, writeFileSync as writeFileSync5 } from "fs";
import { tmpdir } from "os";
import { join as join7, resolve as resolve4 } from "path";
var DEFAULT_FRAMEWORK_REPO = "Mingala-IT/zayjs";
var DEFAULT_FRAMEWORK_REF = "v0.1.0-beta.1";
var STRIPPED_PATHS = [
  ".git",
  ".github",
  "apps/docs",
  "node_modules",
  ".turbo",
  "packages/create-module",
  "packages/create-plugin"
];
function validateFrameworkRef(ref) {
  const cleaned = ref.trim();
  if (!cleaned) {
    throw new Error("Framework ref cannot be empty. Pass a release tag (e.g. v0.1.0) or commit SHA.");
  }
  if (!/^[a-zA-Z0-9._/-]+$/.test(cleaned)) {
    throw new Error(`Invalid GitHub ref "${cleaned}".`);
  }
  return cleaned;
}
async function fetchFrameworkStarter(opts) {
  const repo = opts.repo ?? DEFAULT_FRAMEWORK_REPO;
  const ref = validateFrameworkRef(opts.ref ?? DEFAULT_FRAMEWORK_REF);
  const absTarget = resolve4(opts.targetDir);
  if (existsSync7(absTarget)) {
    throw new Error(`Target directory already exists: ${absTarget}`);
  }
  mkdirSync3(absTarget, { recursive: true });
  if (opts.fromLocal) {
    const absLocal = resolve4(opts.fromLocal);
    if (!existsSync7(absLocal)) {
      throw new Error(`Local framework source does not exist: ${absLocal}`);
    }
    cpSync(absLocal, absTarget, {
      recursive: true,
      filter: (src) => {
        const rel = src.slice(absLocal.length).replace(/^[/\\]+/, "");
        if (!rel) return true;
        return !STRIPPED_PATHS.some(
          (skip) => rel === skip || rel.startsWith(`${skip}/`) || rel.includes("/node_modules/") || rel.endsWith("/node_modules") || rel.includes("/.next/") || rel.endsWith("/.next") || rel.includes("/dist/") || rel.endsWith("/dist")
        );
      }
    });
    return { source: `local:${absLocal}`, ref };
  }
  const tarballUrl = `https://codeload.github.com/${repo}/tar.gz/${encodeURIComponent(ref)}`;
  const res = await fetch(tarballUrl, {
    headers: { "User-Agent": "zayjs-cli/0.1.0" }
  });
  if (!res.ok) {
    throw new Error(
      `Failed to download ZayJS starter (${repo}@${ref}): HTTP ${res.status} ${res.statusText}.
URL: ${tarballUrl}
Tip: Verify that release tag/commit "${ref}" exists on https://github.com/${repo}, or pass --ref <tag|sha>.`
    );
  }
  const archivePath = join7(tmpdir(), `zayjs-starter-${Date.now()}.tar.gz`);
  try {
    const buffer = Buffer.from(await res.arrayBuffer());
    writeFileSync5(archivePath, buffer);
    execFileSync2("tar", ["-xzf", archivePath, "-C", absTarget, "--strip-components=1"], {
      stdio: "pipe"
    });
  } finally {
    if (existsSync7(archivePath)) rmSync2(archivePath, { force: true });
  }
  for (const rel of STRIPPED_PATHS) {
    const full = join7(absTarget, rel);
    if (existsSync7(full)) {
      rmSync2(full, { recursive: true, force: true });
    }
  }
  return { source: `github:${repo}@${ref}`, ref };
}

// src/commands/new.ts
async function runNewCommand(parsed) {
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
  const targetDir = resolve5(process.cwd(), projectArg);
  const projectName = toSlug(basename(targetDir)) || "zay-store";
  const pm = resolveNewProjectPackageManager(
    getStringFlag(parsed.flags, "package-manager", "pm")
  );
  const ref = getStringFlag(parsed.flags, "ref", "version") ?? DEFAULT_FRAMEWORK_REF;
  const repo = getStringFlag(parsed.flags, "repo") ?? DEFAULT_FRAMEWORK_REPO;
  const fromLocal = getStringFlag(parsed.flags, "from-local");
  const skipInstall = getBooleanFlag(parsed.flags, "skip-install");
  console.log(`
Creating ZayJS project "${projectName}" in ${targetDir}`);
  console.log(`  Framework:       ${fromLocal ? `local (${fromLocal})` : `github:${repo}@${ref}`}`);
  console.log(`  Package manager: ${pm}
`);
  const fetched = await fetchFrameworkStarter({
    targetDir,
    repo,
    ref,
    fromLocal
  });
  const rootPkgPath = join8(targetDir, "package.json");
  if (existsSync8(rootPkgPath)) {
    const pkg = JSON.parse(readFileSync5(rootPkgPath, "utf8"));
    pkg.name = projectName;
    pkg.private = true;
    const scripts = pkg.scripts ?? {};
    delete scripts["dev:docs"];
    if (typeof scripts.build === "string") {
      scripts.build = scripts.build.split(" && ").filter(
        (step) => !step.includes("@zay/docs") && !step.includes("create-zay-module") && !step.includes("create-zay-plugin")
      ).join(" && ");
    }
    pkg.scripts = scripts;
    writeFileSync6(rootPkgPath, `${JSON.stringify(pkg, null, 2)}
`, "utf8");
  }
  mkdirSync4(join8(targetDir, "src", "modules"), { recursive: true });
  const envExamplePath = join8(targetDir, ".env.example");
  const envPath = join8(targetDir, ".env");
  if (existsSync8(envExamplePath) && !existsSync8(envPath)) {
    copyFileSync(envExamplePath, envPath);
  }
  writeFileSync6(
    join8(targetDir, "zay.project.json"),
    `${JSON.stringify(
      {
        name: projectName,
        frameworkSource: fetched.source,
        frameworkRef: fetched.ref,
        packageManager: pm,
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      },
      null,
      2
    )}
`,
    "utf8"
  );
  configureWorkspaceForPackageManager(targetDir, pm);
  if (!skipInstall) {
    console.log(`Installing dependencies with ${pm}...`);
    const installArgs = pm === "pnpm" ? ["install", "--no-frozen-lockfile"] : ["install"];
    const code = await runInteractiveCommand(pm, installArgs, targetDir);
    if (code !== 0) {
      throw new Error(
        `Dependency installation failed (${pm} exited with code ${code}).
Inspect the error above and re-run "${pm} install" inside ${projectArg}.`
      );
    }
  } else {
    console.log("Skipped dependency installation (--skip-install).");
  }
  console.log(`
ZayJS project "${projectName}" is ready!
`);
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

// src/commands/runtime.ts
import { existsSync as existsSync9, readFileSync as readFileSync6 } from "fs";
import { join as join9 } from "path";
var CLI_VERSION = "0.1.0";
async function runDevCommand() {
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
async function runBuildCommand() {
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
async function runStartCommand() {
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
async function runInfoCommand() {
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
  const metaPath = join9(projectRoot, "zay.project.json");
  if (existsSync9(metaPath)) {
    try {
      const meta = JSON.parse(readFileSync6(metaPath, "utf8"));
      if (meta.frameworkSource) {
        console.log(`Framework source: ${meta.frameworkSource}`);
      }
    } catch {
    }
  }
}
async function runDoctorCommand(parsed) {
  if (getBooleanFlag(parsed.flags, "help")) {
    console.log("Usage: zay doctor \u2014 Verify Node.js, package manager, config, and database setup");
    return;
  }
  let failures = 0;
  const check = (ok, label, detail) => {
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
    `pnpm=${pnpmVer ?? "none"}, npm=${npmVer ?? "none"}`
  );
  const projectRoot = findProjectRoot();
  check(Boolean(projectRoot), "ZayJS project", projectRoot ?? "zay.config.ts not found in cwd");
  if (projectRoot) {
    const hasPnpmLock = existsSync9(join9(projectRoot, "pnpm-lock.yaml"));
    const hasNpmLock = existsSync9(join9(projectRoot, "package-lock.json"));
    check(
      !(hasPnpmLock && hasNpmLock),
      "Lockfile hygiene",
      hasPnpmLock && hasNpmLock ? "Both pnpm-lock.yaml and package-lock.json exist; remove one" : hasPnpmLock ? "pnpm-lock.yaml" : hasNpmLock ? "package-lock.json" : "no lockfile yet (run install)"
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

// src/cli.ts
function assertNodeCompatibility() {
  const major = Number(process.versions.node.split(".")[0]);
  if (!Number.isFinite(major) || major < 22) {
    console.error(
      `[zay] Node.js >=22.0.0 is required (current: ${process.version}).
Upgrade Node.js before running the ZayJS CLI.`
    );
    process.exit(1);
  }
}
function printMainHelp() {
  console.log(`zay v${CLI_VERSION} \u2014 Official ZayJS Commerce CLI

Usage:
  zay <command> [options]

Project Commands:
  new <name>          Create a new ZayJS store from a pinned GitHub release
  dev                 Start the ZayJS development server
  build               Build workspace packages and applications
  start               Start the built production server
  doctor              Verify Node.js, package manager, config, and database setup
  info                Print CLI, environment, and project diagnostics

Module Commands:
  module create <name> [--private|--public]   Scaffold & register a ZayJS module
  module list                                 List registered and local modules
  module inspect <name>                       Inspect module manifest & files
  module validate [name]                      Validate module contract & boundaries

Database Commands:
  db migrate          Run pending Drizzle PostgreSQL migrations
  db status           Show DATABASE_URL and core migration files
  db seed             Run the database seed script

Generators:
  generate <service|workflow|subscriber|api|admin-page> <name>

Global Options:
  -h, --help          Show help
  -v, --version       Show CLI version

Install & Run from GitHub (no npm publish required):
  npx github:Mingala-IT/zayjs-cli --help
  npm install -g https://github.com/Mingala-IT/zayjs-cli/archive/refs/heads/main.tar.gz
`);
}
async function main() {
  assertNodeCompatibility();
  const rawArgs = process.argv.slice(2);
  const parsed = parseCliArgs(rawArgs);
  const [command, ...restPositionals] = parsed.positionals;
  if (command === "version" || getBooleanFlag(parsed.flags, "version") && !command) {
    console.log(`zay v${CLI_VERSION}`);
    return;
  }
  if (!command || command === "help" || getBooleanFlag(parsed.flags, "help") && !command) {
    printMainHelp();
    return;
  }
  const subParsed = { positionals: restPositionals, flags: parsed.flags };
  switch (command) {
    case "new":
      await runNewCommand(subParsed);
      return;
    case "module":
      await runModuleCommand(subParsed);
      return;
    case "db":
      await runDbCommand(subParsed);
      return;
    case "generate":
    case "g":
      await runGenerateCommand(subParsed);
      return;
    case "dev":
      await runDevCommand();
      return;
    case "build":
      await runBuildCommand();
      return;
    case "start":
      await runStartCommand();
      return;
    case "doctor":
      await runDoctorCommand(subParsed);
      return;
    case "info":
      await runInfoCommand();
      return;
    default:
      console.error(`[zay] Unknown command "${command}".
`);
      printMainHelp();
      process.exit(1);
  }
}
main().catch((err) => {
  console.error(`
[zay] Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
