import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseCliArgs, toCamel, toPascal, toSlug, toSnake } from "../src/lib/args.js";
import { renderModuleFiles } from "../src/lib/module-templates.js";
import { configureWorkspaceForPackageManager, detectProjectPackageManager } from "../src/lib/pm.js";
import { listRegisteredConfigModules, registerModuleInZayConfig } from "../src/lib/project.js";

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("zayjs-cli core utilities", () => {
  it("parses positional commands, value flags, and boolean flags", () => {
    const parsed = parseCliArgs([
      "new",
      "my-store",
      "--package-manager",
      "npm",
      "--ref=v0.1.0",
      "--skip-install",
    ]);
    expect(parsed.positionals).toEqual(["new", "my-store"]);
    expect(parsed.flags["package-manager"]).toBe("npm");
    expect(parsed.flags.ref).toBe("v0.1.0");
    expect(parsed.flags["skip-install"]).toBe(true);
  });

  it("normalizes module names into slug, snake, pascal, and camel forms", () => {
    const slug = toSlug("@acme/zay-module-loyalty-points");
    expect(slug).toBe("loyalty-points");
    expect(toSnake(slug)).toBe("loyalty_points");
    expect(toPascal(slug)).toBe("LoyaltyPoints");
    expect(toCamel(slug)).toBe("loyaltyPoints");
  });

  it("renders valid private and public ZayModule scaffolds using @zay/module-sdk and respond", () => {
    const priv = renderModuleFiles({
      packageName: "loyalty",
      slug: "loyalty",
      snake: "loyalty",
      pascalName: "Loyalty",
      camelName: "loyalty",
      distribution: "private",
    });
    expect(Object.keys(priv)).toContain("src/index.ts");
    expect(Object.keys(priv)).toContain("src/routes.ts");
    expect(Object.keys(priv)).toContain("src/service.ts");
    expect(Object.keys(priv)).toContain("src/migrations/0001_init.ts");
    expect(priv["package.json"]).toBeUndefined();
    expect(priv["src/routes.ts"]).toContain("respond.ok");
    expect(priv["src/routes.ts"]).not.toContain("c.json(");

    const pub = renderModuleFiles({
      packageName: "@acme/zay-module-rewards",
      slug: "rewards",
      snake: "rewards",
      pascalName: "Rewards",
      camelName: "rewards",
      distribution: "public",
    });
    expect(pub["package.json"]).toBeDefined();
    const pkg = JSON.parse(pub["package.json"]!) as { exports: Record<string, unknown> };
    expect(pkg.exports["."]).toBeDefined();
  });

  it("registers custom modules in zay.config.ts without duplicating entries", () => {
    const dir = createTempDir("zay-cli-cfg-");
    writeFileSync(
      join(dir, "zay.config.ts"),
      `export default {
  modules: [
    // { resolve: "./src/modules/example" },
  ],
};\n`,
    );

    expect(listRegisteredConfigModules(dir)).toEqual([]);
    const first = registerModuleInZayConfig(dir, "./src/modules/loyalty");
    expect(first.updated).toBe(true);
    expect(listRegisteredConfigModules(dir)).toEqual([{ resolve: "./src/modules/loyalty" }]);

    const second = registerModuleInZayConfig(dir, "./src/modules/loyalty");
    expect(second.updated).toBe(false);
    expect(listRegisteredConfigModules(dir)).toHaveLength(1);
  });

  it("adapts workspace manifests cleanly for npm and removes pnpm lockfiles", () => {
    const dir = createTempDir("zay-cli-npm-");
    mkdirSync(join(dir, "packages", "core"), { recursive: true });
    writeFileSync(join(dir, "pnpm-lock.yaml"), "lockfileVersion: '6.0'\n");
    writeFileSync(join(dir, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n");
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "my-store",
        packageManager: "pnpm@8.15.9",
        scripts: { "dev:server": "pnpm --filter @zay/server dev" },
        devDependencies: { "@zay/core": "workspace:*" },
      }),
    );
    writeFileSync(
      join(dir, "packages", "core", "package.json"),
      JSON.stringify({
        name: "@zay/core",
        version: "0.1.0",
        dependencies: { "@zay/types": "workspace:*" },
      }),
    );

    configureWorkspaceForPackageManager(dir, "npm");

    expect(existsSync(join(dir, "pnpm-lock.yaml"))).toBe(false);
    expect(existsSync(join(dir, "pnpm-workspace.yaml"))).toBe(false);

    const rootPkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
      workspaces: string[];
      devDependencies: Record<string, string>;
      scripts: Record<string, string>;
    };
    expect(rootPkg.workspaces).toEqual(["packages/*", "plugins/*", "apps/*"]);
    expect(rootPkg.devDependencies["@zay/core"]).toBe("0.1.0");
    expect(rootPkg.scripts["dev:server"]).toBe("npm -w @zay/server run dev");

    writeFileSync(join(dir, "package-lock.json"), "{}\n");
    expect(detectProjectPackageManager(dir)).toBe("npm");
  });
});
