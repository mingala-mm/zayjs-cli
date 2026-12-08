import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import {
  getBooleanFlag,
  getStringFlag,
  type ParsedArgs,
  toCamel,
  toPascal,
  toSlug,
  toSnake,
} from "../lib/args.js";
import { renderModuleFiles } from "../lib/module-templates.js";
import {
  discoverLocalModuleDirs,
  findProjectRoot,
  listRegisteredConfigModules,
  registerModuleInZayConfig,
} from "../lib/project.js";

interface ModuleValidationIssue {
  level: "error" | "warn";
  message: string;
}

function validateModuleDirectory(modDir: string): {
  name: string;
  distribution: string;
  tablePrefix: string | null;
  issues: ModuleValidationIssue[];
} {
  const issues: ModuleValidationIssue[] = [];
  const indexTs = join(modDir, "src", "index.ts");
  const indexJs = join(modDir, "dist", "index.js");
  const pkgJsonPath = join(modDir, "package.json");

  let name = modDir.split("/").pop() ?? "unknown";
  let distribution = "private";
  let tablePrefix: string | null = null;

  if (!existsSync(indexTs) && !existsSync(indexJs)) {
    issues.push({
      level: "error",
      message: "Missing module entry point (expected src/index.ts or dist/index.js).",
    });
  }

  if (existsSync(indexTs)) {
    const src = readFileSync(indexTs, "utf8");
    if (!src.includes("defineModule")) {
      issues.push({
        level: "error",
        message: "src/index.ts does not call defineModule() from @zay/module-sdk.",
      });
    }
    if (src.includes("@zay/core/internal") || src.includes("@zay/db/internal")) {
      issues.push({
        level: "error",
        message: "Module imports forbidden framework internals (@zay/core/internal or @zay/db/internal).",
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
          message: `Invalid tablePrefix "${tablePrefix}" (must match ^[a-z][a-z0-9_]*_$).`,
        });
      }
    }
  }

  const routesTs = join(modDir, "src", "routes.ts");
  if (existsSync(routesTs)) {
    const routesSrc = readFileSync(routesTs, "utf8");
    if (routesSrc.includes("c.json(")) {
      issues.push({
        level: "warn",
        message: "src/routes.ts uses raw c.json(); prefer respond.ok()/respond.created()/respond.error() from @zay/module-sdk.",
      });
    }
  }

  if (distribution === "public") {
    if (!existsSync(pkgJsonPath)) {
      issues.push({
        level: "error",
        message: "Public module is missing package.json.",
      });
    } else {
      const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as {
        exports?: Record<string, unknown>;
      };
      if (!pkg.exports) {
        issues.push({
          level: "error",
          message: 'Public module package.json must declare an explicit "exports" map.',
        });
      }
    }
  }

  return { name, distribution, tablePrefix, issues };
}

export async function runModuleCommand(parsed: ParsedArgs): Promise<void> {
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
    const targetDir = customDir
      ? resolve(projectRoot, customDir)
      : distribution === "private"
        ? join(projectRoot, "src", "modules", slug)
        : join(projectRoot, "modules", slug);

    if (existsSync(targetDir)) {
      throw new Error(`Module directory already exists: ${targetDir}`);
    }

    const files = renderModuleFiles({
      packageName: rawName,
      slug,
      snake,
      pascalName,
      camelName,
      distribution,
    });

    for (const [relPath, content] of Object.entries(files)) {
      const abs = join(targetDir, relPath);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, content, "utf8");
    }

    const relFromRoot = `./${relative(projectRoot, targetDir).replace(/\\/g, "/")}`;
    const reg = registerModuleInZayConfig(projectRoot, relFromRoot);

    console.log(`Created ${distribution} ZayJS module "${rawName}" at ${targetDir}`);
    if (reg.updated && reg.configPath) {
      console.log(`Registered "${relFromRoot}" in ${relative(projectRoot, reg.configPath)}`);
    } else if (reg.configPath) {
      console.log(`Module "${relFromRoot}" already registered in ${relative(projectRoot, reg.configPath)}`);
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
          `  - ${info.name} (${info.distribution}) -> ./${relative(projectRoot, dir).replace(/\\/g, "/")}`,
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
      const info = validateModuleDirectory(dir);
      return info.name === target || dir.endsWith(`/${target}`);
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
      console.log(`[${badge}] ${info.name} (${info.distribution}) — ${relative(projectRoot, dir)}`);
      for (const issue of info.issues) {
        console.log(`   [${issue.level.toUpperCase()}] ${issue.message}`);
      }
    }

    if (errorCount > 0) {
      throw new Error(`Module validation failed with ${errorCount} error(s).`);
    }
    console.log(`\nValidated ${dirs.length} module(s) successfully.`);
    return;
  }

  throw new Error(`Unknown "zay module" subcommand "${subcommand}". Run "zay module --help".`);
}
