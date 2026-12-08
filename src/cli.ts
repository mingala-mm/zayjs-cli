import { runDbCommand } from "./commands/db.js";
import { runGenerateCommand } from "./commands/generate.js";
import { runModuleCommand } from "./commands/module.js";
import { runNewCommand } from "./commands/new.js";
import {
  CLI_VERSION,
  runBuildCommand,
  runDevCommand,
  runDoctorCommand,
  runInfoCommand,
  runStartCommand,
} from "./commands/runtime.js";
import { getBooleanFlag, parseCliArgs } from "./lib/args.js";

function assertNodeCompatibility(): void {
  const major = Number(process.versions.node.split(".")[0]);
  if (!Number.isFinite(major) || major < 22) {
    console.error(
      `[zay] Node.js >=22.0.0 is required (current: ${process.version}).\n` +
        "Upgrade Node.js before running the ZayJS CLI.",
    );
    process.exit(1);
  }
}

function printMainHelp(): void {
  console.log(`zay v${CLI_VERSION} — Official ZayJS Commerce CLI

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

async function main(): Promise<void> {
  assertNodeCompatibility();

  const rawArgs = process.argv.slice(2);
  const parsed = parseCliArgs(rawArgs);
  const [command, ...restPositionals] = parsed.positionals;

  if (command === "version" || (getBooleanFlag(parsed.flags, "version") && !command)) {
    console.log(`zay v${CLI_VERSION}`);
    return;
  }

  if (!command || command === "help" || (getBooleanFlag(parsed.flags, "help") && !command)) {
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
      console.error(`[zay] Unknown command "${command}".\n`);
      printMainHelp();
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(`\n[zay] Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
