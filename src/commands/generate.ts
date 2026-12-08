import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import {
  getBooleanFlag,
  getStringFlag,
  type ParsedArgs,
  toCamel,
  toPascal,
  toSlug,
  toSnake,
} from "../lib/args.js";
import { findProjectRoot } from "../lib/project.js";
import { renderTemplateFile } from "../lib/template-engine.js";

type GeneratorKind = "service" | "workflow" | "subscriber" | "api" | "admin-page";

const GENERATOR_SPECS: Record<
  GeneratorKind,
  { template: string; outputPath: (slug: string) => string }
> = {
  service: {
    template: "generate/service.ts.tmpl",
    outputPath: (slug) => `services/${slug}.service.ts`,
  },
  workflow: {
    template: "generate/workflow.ts.tmpl",
    outputPath: (slug) => `workflows/${slug}.workflow.ts`,
  },
  subscriber: {
    template: "generate/subscriber.ts.tmpl",
    outputPath: (slug) => `subscribers/${slug}.subscriber.ts`,
  },
  api: {
    template: "generate/api.ts.tmpl",
    outputPath: (slug) => `routes/${slug}.routes.ts`,
  },
  "admin-page": {
    template: "generate/admin-page.tsx.tmpl",
    outputPath: (slug) => `admin/${slug}.page.tsx`,
  },
};

export async function runGenerateCommand(parsed: ParsedArgs): Promise<void> {
  const kind = parsed.positionals[0] as GeneratorKind | undefined;
  const name = parsed.positionals[1];

  const validKinds: GeneratorKind[] = ["service", "workflow", "subscriber", "api", "admin-page"];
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
  const baseDir = moduleFlag
    ? join(projectRoot, "src", "modules", toSlug(moduleFlag), "src")
    : join(projectRoot, "src", "generated");

  const slug = toSlug(name);
  const vars = {
    slug,
    snake: toSnake(slug),
    pascal: toPascal(slug),
    camel: toCamel(slug),
    eventName: slug.replace(/-/g, "."),
  };

  const spec = GENERATOR_SPECS[kind];
  const absPath = join(baseDir, spec.outputPath(slug));
  if (existsSync(absPath)) {
    throw new Error(`Target file already exists: ${absPath}`);
  }

  mkdirSync(dirname(absPath), { recursive: true });
  writeFileSync(absPath, renderTemplateFile(spec.template, vars), "utf8");
  console.log(`Generated ${kind}: ${relative(projectRoot, absPath)}`);
}
