import { renderTemplateFile } from "./template-engine.js";

export interface ModuleTemplateOptions {
  packageName: string;
  slug: string;
  snake: string;
  pascalName: string;
  camelName: string;
  distribution: "private" | "public";
}

/**
 * Renders a complete ZayJS custom business module from `templates/module/*.tmpl`
 * aligned with `@zay/module-sdk` (`defineModule`, `respond`, `requireModulePermission`,
 * `ModuleDatabaseAccess`, auditable SQL migrations, and `@zay/admin-sdk`).
 */
export function renderModuleFiles(opts: ModuleTemplateOptions): Record<string, string> {
  const tablePrefix = `mod_${opts.snake}_`;
  const tableName = `${tablePrefix}records`;

  const vars: Record<string, string> = {
    packageName: opts.packageName,
    slug: opts.slug,
    snake: opts.snake,
    pascalName: opts.pascalName,
    camelName: opts.camelName,
    distribution: opts.distribution,
    tablePrefix,
    tableName,
  };

  const files: Record<string, string> = {
    "src/migrations/0001_init.ts": renderTemplateFile("module/src/migrations/0001_init.ts.tmpl", vars),
    "src/service.ts": renderTemplateFile("module/src/service.ts.tmpl", vars),
    "src/routes.ts": renderTemplateFile("module/src/routes.ts.tmpl", vars),
    "src/index.ts": renderTemplateFile("module/src/index.ts.tmpl", vars),
  };

  if (opts.distribution === "public") {
    files["package.json"] = renderTemplateFile("module/package.json.tmpl", vars);
    files["tsconfig.json"] = renderTemplateFile("module/tsconfig.json.tmpl", vars);
    files["tsup.config.ts"] = renderTemplateFile("module/tsup.config.ts.tmpl", vars);
  }

  return files;
}
