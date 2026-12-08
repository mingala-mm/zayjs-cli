import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { getBooleanFlag, type ParsedArgs } from "../lib/args.js";
import { detectProjectPackageManager, runPackageScript } from "../lib/pm.js";
import { findProjectRoot, readDotEnv } from "../lib/project.js";

export async function runDbCommand(parsed: ParsedArgs): Promise<void> {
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
    const migrationsDir = join(projectRoot, "packages", "db", "drizzle");
    const sqlFiles = existsSync(migrationsDir)
      ? readdirSync(migrationsDir)
          .filter((f) => f.endsWith(".sql"))
          .sort()
      : [];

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
        "DATABASE_URL is not set. Configure DATABASE_URL in .env before running `zay db migrate`.",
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
        "DATABASE_URL is not set. Configure DATABASE_URL in .env before running `zay db seed`.",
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
